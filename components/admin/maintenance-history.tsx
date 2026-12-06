import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  MaintenanceHistoryData,
  MaintenanceWorkflowRun,
  WorkflowHistory,
} from "@/lib/maintenance-history";
import { DashboardPageHeader } from "@/components/dashboard/page-header";

const RUNBOOK_ROLLBACK_URL =
  "https://github.com/adityagupta000/resource_share/blob/main/docs/DISASTER_RECOVERY.md#one-time-automatic-backup-test--2026-12-02";

const RUN_OUTCOMES = [
  {
    key: "success",
    label: "Successful",
    stroke: "stroke-green-500",
    dot: "bg-green-500",
  },
  {
    key: "skipped",
    label: "Skipped",
    stroke: "stroke-muted-foreground",
    dot: "bg-muted-foreground",
  },
  {
    key: "failed",
    label: "Failed",
    stroke: "stroke-red-500",
    dot: "bg-red-500",
  },
  {
    key: "active",
    label: "In progress",
    stroke: "stroke-blue-500",
    dot: "bg-blue-500",
  },
  {
    key: "other",
    label: "Other",
    stroke: "stroke-amber-500",
    dot: "bg-amber-500",
  },
] as const;

type RunOutcomeKey = (typeof RUN_OUTCOMES)[number]["key"];

type DailyRunCount = {
  date: string;
  backups: number;
  cleanups: number;
};

function getISTDateKey(run: MaintenanceWorkflowRun): string {
  const date = new Date(run.run_started_at ?? run.created_at);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getDailyRunCounts(
  backup: WorkflowHistory,
  cleanup: WorkflowHistory,
): DailyRunCount[] {
  const countsByDate = new Map<string, DailyRunCount>();
  const addRuns = (history: WorkflowHistory, workflow: "backups" | "cleanups") => {
    if (!history.available) return;
    for (const run of history.runs) {
      const date = getISTDateKey(run);
      const counts = countsByDate.get(date) ?? { date, backups: 0, cleanups: 0 };
      counts[workflow] += 1;
      countsByDate.set(date, counts);
    }
  };

  addRuns(backup, "backups");
  addRuns(cleanup, "cleanups");

  const runDates = [...countsByDate.keys()].sort();
  if (runDates.length === 0) return [];

  const start = Date.parse(`${runDates[0]}T00:00:00Z`);
  const end = Date.parse(`${runDates[runDates.length - 1]}T00:00:00Z`);
  const dailyCounts: DailyRunCount[] = [];
  for (let timestamp = start; timestamp <= end; timestamp += 86_400_000) {
    const date = new Date(timestamp).toISOString().slice(0, 10);
    dailyCounts.push(
      countsByDate.get(date) ?? { date, backups: 0, cleanups: 0 },
    );
  }
  return dailyCounts;
}

function DailyRunTrend({
  backup,
  cleanup,
}: MaintenanceHistoryData) {
  const data = getDailyRunCounts(backup, cleanup);
  if (data.length === 0) return null;

  const left = 72;
  const right = 724;
  const top = 24;
  const bottom = 214;
  const maxRuns = Math.max(
    2,
    ...data.map(({ backups, cleanups }) => Math.max(backups, cleanups)),
  );
  const yTicks = [...new Set([0, Math.ceil(maxRuns / 2), maxRuns])];
  const x = (index: number) =>
    data.length === 1
      ? (left + right) / 2
      : left + (index / (data.length - 1)) * (right - left);
  const y = (count: number) =>
    bottom - (count / maxRuns) * (bottom - top);
  const formatDate = (date: string) =>
    new Intl.DateTimeFormat("en-IN", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00Z`));
  const firstDate = formatDate(data[0].date);
  const lastDate = formatDate(data[data.length - 1].date);
  const describeHistory = (history: WorkflowHistory) =>
    history.available
      ? `${history.runs.length} ${history.runs.length === 1 ? "run" : "runs"}`
      : "unavailable";
  const chartDescription = `Daily workflow run counts from ${firstDate} to ${lastDate}. Backups: ${describeHistory(backup)}; Cleanups: ${describeHistory(cleanup)}.`;
  const tickCount = Math.min(6, data.length);
  const visibleDateIndices =
    tickCount === 1
      ? new Set([0])
      : new Set(
          Array.from({ length: tickCount }, (_, index) =>
            Math.round((index * (data.length - 1)) / (tickCount - 1)),
          ),
        );
  const series = [
    { key: "backups", label: "Backups", color: "stroke-primary", dot: "bg-primary" },
    { key: "cleanups", label: "Cleanups", color: "stroke-blue-500", dot: "bg-blue-500" },
  ] as const;

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>Workflow run activity</CardTitle>
        <CardDescription>
          Daily run volume · {firstDate}–{lastDate} (IST)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <svg
          role="img"
          aria-label={chartDescription}
          viewBox="0 0 760 280"
          className="mx-auto h-auto w-full max-w-5xl"
        >
          <text
            x="18"
            y={(top + bottom) / 2}
            textAnchor="middle"
            transform={`rotate(-90 18 ${(top + bottom) / 2})`}
            className="fill-muted-foreground text-[22px] sm:text-[11px]"
          >
            Runs per day
          </text>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line
                x1={left}
                x2={right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border"
                strokeDasharray="3 5"
              />
              <text
                x={left - 12}
                y={y(tick) + 4}
                textAnchor="end"
                className="fill-muted-foreground text-[22px] sm:text-[11px]"
              >
                {tick}
              </text>
            </g>
          ))}
          <line
            x1={left}
            x2={right}
            y1={bottom}
            y2={bottom}
            className="stroke-border"
          />
          {series.map(({ key, color, label }) => {
            if (
              (key === "backups" && !backup.available) ||
              (key === "cleanups" && !cleanup.available)
            ) {
              return null;
            }
            const points = data
              .map((item, index) => `${x(index)},${y(item[key])}`)
              .join(" ");
            return (
              <g key={key}>
                <polyline
                  points={points}
                  fill="none"
                  className={color}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                {data.map((item, index) => (
                  <g key={item.date}>
                    <circle
                      cx={x(index)}
                      cy={y(item[key])}
                      r="4"
                      className={`fill-background ${color}`}
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                      role="img"
                      aria-label={`${label} · ${formatDate(item.date)}: ${item[key]} ${item[key] === 1 ? "run" : "runs"}`}
                    />
                  </g>
                ))}
              </g>
            );
          })}
          {data.map((item, index) =>
            visibleDateIndices.has(index) ? (
              <text
                key={item.date}
                x={x(index)}
                y={bottom + 24}
                textAnchor="middle"
                className="fill-muted-foreground text-[22px] sm:text-[11px]"
              >
                {formatDate(item.date)}
              </text>
            ) : null,
          )}
          <text
            x={(left + right) / 2}
            y="272"
            textAnchor="middle"
            className="fill-muted-foreground text-[22px] sm:text-[11px]"
          >
            Date (IST)
          </text>
        </svg>
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
          {series.map(({ key, label, dot }) => {
            if (
              (key === "backups" && !backup.available) ||
              (key === "cleanups" && !cleanup.available)
            ) {
              return null;
            }
            return (
              <span key={key} className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 rounded-full ${dot}`}
                />
                {label}
              </span>
            );
          })}
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Source: latest available GitHub Actions runs on main.
        </p>
      </CardContent>
    </Card>
  );
}

function getRunOutcome(run: MaintenanceWorkflowRun): RunOutcomeKey {
  const status = run.conclusion ?? run.status;
  if (status === "success") return "success";
  if (status === "skipped") return "skipped";
  if (["failure", "cancelled", "timed_out", "action_required"].includes(status)) {
    return "failed";
  }
  if (["queued", "in_progress", "waiting", "requested"].includes(status)) {
    return "active";
  }
  return "other";
}

function RunOutcomeChart({
  title,
  history,
}: {
  title: string;
  history: WorkflowHistory;
}) {
  if (!history.available || history.runs.length === 0) {
    return null;
  }

  const counts = new Map<RunOutcomeKey, number>(
    RUN_OUTCOMES.map(({ key }) => [key, 0]),
  );
  for (const run of history.runs) {
    const outcome = getRunOutcome(run);
    counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  }

  const total = history.runs.length;
  const runLabel = total === 1 ? "run" : "runs";
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const chartDescription = RUN_OUTCOMES
    .filter(({ key }) => counts.get(key))
    .map(({ key, label }) => `${counts.get(key)} ${label.toLowerCase()}`)
    .join(", ");

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>
          Outcome mix · latest {total} {runLabel}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-4 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-6">
          <div
            role="img"
            aria-label={`${title} run outcomes: ${chartDescription}, across ${total} ${runLabel}`}
            className="relative aspect-square w-full"
          >
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r={radius}
                className="fill-none stroke-muted"
                strokeWidth="13"
              />
              {RUN_OUTCOMES.map(({ key, stroke }) => {
                const count = counts.get(key) ?? 0;
                if (count === 0) return null;
                const segmentLength = (count / total) * circumference;
                const segmentOffset = offset;
                offset += segmentLength;

                return (
                  <circle
                    key={key}
                    cx="60"
                    cy="60"
                    r={radius}
                    className={`fill-none ${stroke}`}
                    strokeWidth="13"
                    strokeDasharray={`${segmentLength} ${circumference - segmentLength}`}
                    strokeDashoffset={-segmentOffset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold tabular-nums">{total}</span>
              <span className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">
                {runLabel}
              </span>
            </div>
          </div>
          <ul className="min-w-0 space-y-2">
            {RUN_OUTCOMES.map(({ key, label, dot }) => {
              const count = counts.get(key) ?? 0;
              if (count === 0) return null;
              return (
                <li
                  key={key}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`}
                    />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

function getStatusLabel(run: MaintenanceWorkflowRun): string {
  const status = run.conclusion ?? run.status;
  const labels: Record<string, string> = {
    action_required: "Action required",
    in_progress: "In progress",
    timed_out: "Timed out",
    workflow_dispatch: "Workflow dispatch",
  };

  return (
    labels[status] ??
    status
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ")
  );
}

function getEventLabel(event: string): string {
  return event === "workflow_dispatch"
    ? "Workflow dispatch"
    : event
        .split("_")
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
}

function formatRunTime(run: MaintenanceWorkflowRun): string {
  const date = new Date(run.run_started_at ?? run.created_at);
  return `${new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date)} IST`;
}

function statusClassName(run: MaintenanceWorkflowRun): string {
  const status = run.conclusion ?? run.status;
  if (status === "success") {
    return "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200";
  }
  if (["failure", "cancelled", "timed_out"].includes(status)) {
    return "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200";
  }
  if (["queued", "in_progress", "waiting", "requested"].includes(status)) {
    return "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200";
  }
  return "bg-muted text-muted-foreground";
}

function WorkflowRuns({
  title,
  history,
}: {
  title: string;
  history: WorkflowHistory;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Latest 10 runs from the main branch.</CardDescription>
      </CardHeader>
      <CardContent>
        {!history.available ? (
          <p role="status" className="text-sm text-muted-foreground">
            GitHub Actions history is unavailable right now. Other maintenance
            history remains available; try again later.
          </p>
        ) : history.runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No runs are available for this workflow.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[42rem] text-left text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">
                    Run
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Time (IST)
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    GitHub event
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Link
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.runs.map((run) => (
                  <tr key={run.id} className="border-b last:border-0">
                    <td className="px-3 py-3 font-medium">
                      #{run.run_number}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {formatRunTime(run)}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${statusClassName(run)}`}
                      >
                        {getStatusLabel(run)}
                      </span>
                    </td>
                    <td className="px-3 py-3">{getEventLabel(run.event)}</td>
                    <td className="px-3 py-3">
                      <a
                        className="font-medium text-primary underline-offset-4 hover:underline"
                        href={run.html_url}
                        rel="noreferrer"
                        target="_blank"
                      >
                        View run
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function MaintenanceHistory({
  backup,
  cleanup,
}: MaintenanceHistoryData) {
  return (
    <div className="space-y-8">
      <DashboardPageHeader
        title="Maintenance History"
        description="Recent hosted backup and cleanup workflow runs, plus recorded scheduler rollbacks."
        titleClassName="text-3xl font-bold md:text-4xl"
        descriptionClassName="mt-1 text-sm text-muted-foreground"
      />

      <section aria-labelledby="workflow-history-heading" className="space-y-4">
        <h2 id="workflow-history-heading" className="text-xl font-semibold">
          GitHub Actions
        </h2>
        <DailyRunTrend backup={backup} cleanup={cleanup} />
        {(backup.available && backup.runs.length > 0) ||
        (cleanup.available && cleanup.runs.length > 0) ? (
          <section aria-labelledby="run-outcomes-heading" className="space-y-3">
            <div>
              <h3 id="run-outcomes-heading" className="font-semibold">
                Run outcomes
              </h3>
              <p className="text-sm text-muted-foreground">
                A visual breakdown of the latest available workflow runs.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <RunOutcomeChart title="Backups" history={backup} />
              <RunOutcomeChart title="Cleanups" history={cleanup} />
            </div>
          </section>
        ) : null}
        <div className="grid gap-6 xl:grid-cols-2">
          <WorkflowRuns title="Backups" history={backup} />
          <WorkflowRuns title="Cleanups" history={cleanup} />
        </div>
      </section>

      <section aria-labelledby="recorded-rollbacks-heading" className="space-y-4">
        <h2 id="recorded-rollbacks-heading" className="text-xl font-semibold">
          Recorded Rollbacks
        </h2>
        <Card>
          <CardHeader>
            <CardTitle>Cloudflare scheduler rollback</CardTitle>
            <CardDescription>December 2, 2026</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">
              Restored the Worker to version{" "}
              <code>4c8db920-3f3c-4cbc-95c2-86e410e3f3b9</code>, mode{" "}
              <code>probe</code>, and cron{" "}
              <code>3,13,23,33,43,53 * * * *</code>. Unset{" "}
              <code>HOSTED_SCHEDULER_MODE</code> and preserved{" "}
              <code>ENABLE_HOSTED_SCHEDULES=true</code>.
            </p>
            <a
              className="inline-flex font-medium text-primary underline-offset-4 hover:underline"
              href={RUNBOOK_ROLLBACK_URL}
              rel="noreferrer"
              target="_blank"
            >
              Open runbook record
            </a>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
