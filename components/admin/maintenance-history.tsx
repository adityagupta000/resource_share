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

const RUNBOOK_ROLLBACK_URL =
  "https://github.com/adityagupta000/resource_share/blob/main/docs/DISASTER_RECOVERY.md#one-time-automatic-backup-test--2026-12-02";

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
    <Card>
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
      <header>
        <h1 className="text-3xl font-bold md:text-4xl">Maintenance History</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Recent hosted backup and cleanup workflow runs, plus recorded
          scheduler rollbacks.
        </p>
      </header>

      <section aria-labelledby="workflow-history-heading" className="space-y-4">
        <h2 id="workflow-history-heading" className="text-xl font-semibold">
          GitHub Actions
        </h2>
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
