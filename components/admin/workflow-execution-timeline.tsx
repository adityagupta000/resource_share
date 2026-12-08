"use client";

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type TooltipContentProps,
} from "recharts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  type MaintenanceHistoryData,
  type MaintenanceWorkflowRun,
} from "@/lib/maintenance-history";
import {
  buildMaintenanceTimelineBuckets,
  getMaintenanceRunDate,
  getTimelineBucketSize,
  getTimelineRangeForPreset,
  parseTimelineRange,
  type MaintenanceTimelineData,
  type TimelineBucket,
  type TimelineOutcomeCounts,
  type TimelinePreset,
  type TimelineRange,
} from "@/lib/maintenance-timeline";

const BACKUP_SUCCESS_COLOR = "oklch(0.62 0.16 154)";
const CLEANUP_SUCCESS_COLOR = "oklch(0.61 0.15 235)";
const FAILURE_COLOR = "var(--destructive)";
const IN_PROGRESS_COLOR = "var(--primary)";
const RANGE_OPTIONS: Array<{
  value: TimelinePreset | "custom";
  label: string;
}> = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "12m", label: "Last 12 months" },
  { value: "custom", label: "Custom" },
];

type ChartRow = TimelineBucket & {
  backupSuccessful: number | null;
  backupFailed: number | null;
  cleanupSuccessful: number | null;
  cleanupFailed: number | null;
};

const chartConfig = {
  backupSuccessful: {
    label: "Backups · successful runs",
    color: BACKUP_SUCCESS_COLOR,
  },
  backupFailed: {
    label: "Backups · failed runs",
    color: FAILURE_COLOR,
  },
  cleanupSuccessful: {
    label: "Cleanups · successful runs",
    color: CLEANUP_SUCCESS_COLOR,
  },
  cleanupFailed: {
    label: "Cleanups · failed runs",
    color: FAILURE_COLOR,
  },
} satisfies ChartConfig;

function formatSelectedRange(range: TimelineRange): string {
  const format = (date: string) =>
    new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00.000Z`));
  return `${format(range.from)} – ${format(range.to)} (IST)`;
}

function formatCount(value: number, label: string): string {
  return `${value} ${label}${value === 1 ? "" : "s"}`;
}

function countDetails(
  workflow: string,
  counts: TimelineOutcomeCounts | null,
): string[] {
  if (!counts) return [`${workflow} · history coverage unknown`];
  return [
    `${workflow} · ${formatCount(counts.successful, "successful run")}`,
    `${workflow} · ${formatCount(counts.failed, "failed run")}`,
    `${workflow} · ${formatCount(counts.skipped, "skipped run")}`,
    `${workflow} · ${formatCount(counts.cancelled, "cancelled run")}`,
    `${workflow} · ${formatCount(counts.inProgress, "in-progress run")}`,
    `${workflow} · ${formatCount(counts.other, "other outcome")}`,
  ];
}

function isChartRow(value: unknown): value is ChartRow {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<ChartRow>;
  const isCounts = (
    counts: unknown,
  ): counts is TimelineOutcomeCounts | null => {
    if (counts === null) return true;
    if (typeof counts !== "object" || counts === null) return false;
    return [
      "successful",
      "failed",
      "skipped",
      "cancelled",
      "inProgress",
      "other",
    ].every(
      (key) =>
        typeof (counts as Record<string, unknown>)[key] === "number",
    );
  };
  return (
    typeof record.key === "string" &&
    typeof record.label === "string" &&
    isCounts(record.backup) &&
    isCounts(record.cleanup)
  );
}

function getRunDate(run: MaintenanceWorkflowRun): string {
  return getMaintenanceRunDate(run);
}

function formatCalendarDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00.000Z`));
}

function getAvailableHistoryLabel({
  backup,
  cleanup,
}: MaintenanceHistoryData): string {
  const historyLabel = (
    name: string,
    history: MaintenanceHistoryData["backup"],
  ) => {
    if (!history.available) return `${name}: unavailable`;
    const dates = history.runs.map(getRunDate).sort();
    if (history.complete) {
      if (dates.length === 0) return `${name}: complete history; no runs`;
      return `${name}: complete history (${dates.length} runs, ${formatCalendarDate(dates[0])}–${formatCalendarDate(dates[dates.length - 1])})`;
    }
    if (!history.coverageStart) {
      return `${name}: ${dates.length} loaded; coverage unknown`;
    }
    return `${name}: ${dates.length} latest runs loaded; dates on or before ${formatCalendarDate(history.coverageStart)} are unknown`;
  };
  return `${historyLabel("Backups", backup)} · ${historyLabel("Cleanups", cleanup)}. Showing the latest 10 loaded runs per workflow.`;
}

function getRangeSummary(rows: ChartRow[]): {
  counts: TimelineOutcomeCounts;
  total: number;
} {
  const counts: TimelineOutcomeCounts = {
    successful: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
    inProgress: 0,
    other: 0,
  };
  for (const row of rows) {
    for (const workflowCounts of [row.backup, row.cleanup]) {
      if (!workflowCounts) continue;
      for (const key of Object.keys(counts) as Array<keyof TimelineOutcomeCounts>) {
        counts[key] += workflowCounts[key];
      }
    }
  }
  return {
    counts,
    total:
      counts.successful +
      counts.failed +
      counts.skipped +
      counts.cancelled +
      counts.inProgress +
      counts.other,
  };
}

function TimelineTooltip({
  active,
  payload,
}: TooltipContentProps) {
  const row = payload?.find((item) => isChartRow(item.payload))?.payload;
  if (!active || !isChartRow(row)) return null;

  return (
    <div className="max-w-[min(20rem,calc(100vw-2rem))] rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-md">
      <p className="mb-2 font-semibold">{row.label}</p>
      <ul className="space-y-1 text-xs">
        {[...countDetails("Backups", row.backup), ...countDetails("Cleanups", row.cleanup)].map(
          (line) => (
            <li key={line}>{line}</li>
          ),
        )}
      </ul>
    </div>
  );
}

function FlatBar(
  props: BarShapeProps & {
    series: string;
    onSelect: (payload: unknown) => void;
  },
) {
  const { x, y, width, height, fill, series } = props;
  const barHeight = Math.abs(height);
  const barY = height < 0 ? y + height : y;
  if (width <= 0 || barHeight <= 0 || !fill) return null;

  const radius = Math.min(5, width / 2, barHeight / 2);
  return (
    <g
      data-bar-series={series}
      onClick={() => props.onSelect(props.payload)}
      style={{ cursor: "pointer" }}
    >
      <rect
        x={x}
        y={barY}
        width={width}
        height={barHeight}
        rx={radius}
        fill={fill}
      />
    </g>
  );
}

function getChartRows(data: MaintenanceTimelineData): ChartRow[] {
  return buildMaintenanceTimelineBuckets(data).map((bucket) => ({
    ...bucket,
    backupSuccessful: bucket.backup?.successful ?? null,
    backupFailed: bucket.backup ? -bucket.backup.failed : null,
    cleanupSuccessful: bucket.cleanup?.successful ?? null,
    cleanupFailed: bucket.cleanup ? -bucket.cleanup.failed : null,
  }));
}

function formatAxisValue(value: number): string {
  if (value === 0) return "0";
  return value > 0 ? `+${value}` : `−${Math.abs(value)}`;
}

function getAxisTicks(maximum: number): number[] {
  const half = Math.ceil(maximum / 2);
  return [...new Set([-maximum, -half, 0, half, maximum])].sort(
    (left, right) => left - right,
  );
}

export function WorkflowExecutionTimeline({
  initialRange,
  backup,
  cleanup,
}: {
  initialRange: TimelineRange;
  backup: MaintenanceHistoryData["backup"];
  cleanup: MaintenanceHistoryData["cleanup"];
}) {
  const [range, setRange] = useState(initialRange);
  const [fromValue, setFromValue] = useState(initialRange.from);
  const [toValue, setToValue] = useState(initialRange.to);
  const [selectedPreset, setSelectedPreset] = useState<TimelinePreset | "custom">(
    "30d",
  );
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [tappedBucketIndex, setTappedBucketIndex] = useState<number | null>(
    null,
  );
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 639px)");
    const updateCompact = () => setCompact(mediaQuery.matches);
    updateCompact();
    mediaQuery.addEventListener("change", updateCompact);
    return () => mediaQuery.removeEventListener("change", updateCompact);
  }, []);

  const data = useMemo<MaintenanceTimelineData>(
    () => ({
      ...range,
      bucketSize: getTimelineBucketSize(range),
      backup,
      cleanup,
    }),
    [backup, cleanup, range],
  );
  const rows = useMemo(() => getChartRows(data), [data]);
  const maxValue = useMemo(
    () =>
      Math.max(
        1,
        ...rows.flatMap((row) => [
          row.backupSuccessful ?? 0,
          Math.abs(row.backupFailed ?? 0),
          row.cleanupSuccessful ?? 0,
          Math.abs(row.cleanupFailed ?? 0),
        ]),
      ),
    [rows],
  );
  const axisTicks = useMemo(() => getAxisTicks(maxValue), [maxValue]);
  const { counts: rangeCounts, total: rangeRunCount } = useMemo(
    () => getRangeSummary(rows),
    [rows],
  );
  const hasRunsInRange = rangeRunCount > 0;
  const hasPlottedRuns = rangeCounts.successful > 0 || rangeCounts.failed > 0;
  const hasUnknownCoverage = rows.some(
    (row) => row.backup === null || row.cleanup === null,
  );
  const anyHistoryAvailable = backup.available || cleanup.available;
  const availableHistoryLabel = getAvailableHistoryLabel({ backup, cleanup });

  const applyPreset = (preset: TimelinePreset) => {
    const nextRange = getTimelineRangeForPreset(preset);
    setSelectedPreset(preset);
    setFromValue(nextRange.from);
    setToValue(nextRange.to);
    setRangeError(null);
    setRange(nextRange);
    setTappedBucketIndex(null);
  };

  const applyCustomRange = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseTimelineRange(fromValue, toValue);
    if (!parsed.range) {
      setRangeError(parsed.error ?? "Enter a valid date range.");
      return;
    }
    setSelectedPreset("custom");
    setRangeError(null);
    setRange(parsed.range);
    setTappedBucketIndex(null);
  };

  const visibleTickInterval = (() => {
    if (data.bucketSize === "monthly") return 0;
    if (data.bucketSize === "weekly") return compact ? 3 : 1;
    return compact ? 4 : 2;
  })();
  const selectTappedBucket = (payload: unknown) => {
    if (!isChartRow(payload)) return;
    const index = rows.findIndex((row) => row.key === payload.key);
    if (index >= 0) setTappedBucketIndex(index);
  };
  const renderFlatBar =
    (series: string) =>
    (props: BarShapeProps) => (
      <FlatBar {...props} series={series} onSelect={selectTappedBucket} />
    );

  return (
    <Card className="min-w-0 overflow-visible">
      <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1">
          <CardTitle>Workflow execution timeline</CardTitle>
          <CardDescription>
            {formatSelectedRange(range)} · {data.bucketSize} buckets
          </CardDescription>
          <p className="break-words text-xs text-muted-foreground">
            {availableHistoryLabel}
          </p>
        </div>
        <div className="w-full min-w-0 space-y-3 md:w-auto md:max-w-full">
          <label className="grid gap-1 text-sm font-medium md:min-w-48">
            Range
            <select
              aria-label="Workflow timeline range"
              value={selectedPreset}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "custom") {
                  setSelectedPreset("custom");
                  setRangeError(null);
                } else if (value === "7d" || value === "30d" || value === "12m") {
                  applyPreset(value);
                }
              }}
              className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {selectedPreset === "custom" ? (
            <form
              className="grid min-w-0 grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:w-[24rem] lg:max-w-full"
              onSubmit={applyCustomRange}
              aria-label="Custom timeline date range"
            >
              <label className="grid min-w-0 gap-1 text-sm font-medium">
                From
                <input
                  type="date"
                  value={fromValue}
                  onChange={(event) => {
                    setFromValue(event.target.value);
                    setRangeError(null);
                  }}
                  className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <label className="grid min-w-0 gap-1 text-sm font-medium">
                To
                <input
                  type="date"
                  value={toValue}
                  onChange={(event) => {
                    setToValue(event.target.value);
                    setRangeError(null);
                  }}
                  className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
              <Button type="submit" variant="outline">
                Apply
              </Button>
            </form>
          ) : null}
          {rangeError ? (
            <p role="alert" className="text-sm text-destructive">
              {rangeError}
            </p>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        {anyHistoryAvailable ? (
          hasRunsInRange ? (
            <div
              aria-label={`Run outcome summary, ${rangeRunCount} runs with known outcomes in this range`}
              className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5"
            >
              {[
                {
                  label: "Successful",
                  value: rangeCounts.successful,
                  color: BACKUP_SUCCESS_COLOR,
                },
                {
                  label: "Failed",
                  value: rangeCounts.failed,
                  color: FAILURE_COLOR,
                },
                {
                  label: "Cancelled",
                  value: rangeCounts.cancelled,
                  color: "var(--chart-5)",
                },
                {
                  label: "Skipped",
                  value: rangeCounts.skipped,
                  color: "var(--muted-foreground)",
                },
                {
                  label: "In progress",
                  value: rangeCounts.inProgress,
                  color: IN_PROGRESS_COLOR,
                },
              ].map(({ label, value, color }) => (
                <div
                  key={label}
                  className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2"
                >
                  <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="font-mono text-lg font-semibold tabular-nums">
                    {value}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {hasUnknownCoverage
                ? "History coverage is unknown for some or all of this range; no zero is assumed."
                : "No workflow runs were recorded in this range."}{" "}
              {availableHistoryLabel}
            </p>
          )
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            GitHub Actions history is unavailable right now. Other maintenance
            history remains available; try again later.
          </p>
        )}
        {hasRunsInRange ? (
          <>
            {hasPlottedRuns ? (
              <>
                <div className="min-w-0 rounded-xl border border-border/70 bg-muted/20 p-2 sm:p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Runs per {data.bucketSize} bucket
                    </span>
                    <span className="rounded-full border border-border/70 bg-background/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                      IST
                    </span>
                  </div>
                  <ChartContainer
                    config={chartConfig}
                    className="min-w-0 w-full"
                    style={{ height: 300 }}
                  >
                    <BarChart
                      accessibilityLayer
                      data={rows}
                      stackOffset="sign"
                      margin={{ top: 14, right: 12, bottom: 8, left: 0 }}
                      barCategoryGap="28%"
                      barGap={5}
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="var(--border)"
                        strokeDasharray="2 6"
                        strokeOpacity={0.55}
                      />
                      <XAxis
                        dataKey="shortLabel"
                        interval={visibleTickInterval}
                        tickLine={false}
                        axisLine={false}
                        tickMargin={10}
                        minTickGap={compact ? 12 : 20}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      />
                      <YAxis
                        type="number"
                        domain={[-maxValue, maxValue]}
                        ticks={axisTicks}
                        tickFormatter={formatAxisValue}
                        tickLine={false}
                        axisLine={false}
                        width={compact ? 42 : 50}
                        allowDecimals={false}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        label={{
                          value: "Runs",
                          angle: -90,
                          position: "insideLeft",
                          style: {
                            fill: "var(--muted-foreground)",
                            textAnchor: "middle",
                          },
                        }}
                      />
                      <ReferenceLine
                        y={0}
                        stroke="var(--foreground)"
                        strokeOpacity={0.65}
                        strokeWidth={1.5}
                      />
                      <Tooltip
                        content={TimelineTooltip}
                        allowEscapeViewBox={{ x: false, y: false }}
                        cursor={{ fill: "var(--muted)", fillOpacity: 0.45 }}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="backupSuccessful"
                        stackId="backups"
                        fill="var(--color-backupSuccessful)"
                        name="Backups · successful runs"
                        shape={renderFlatBar("backupSuccessful")}
                        maxBarSize={24}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="backupFailed"
                        stackId="backups"
                        fill="var(--color-backupFailed)"
                        name="Backups · failed runs"
                        shape={renderFlatBar("backupFailed")}
                        maxBarSize={24}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="cleanupSuccessful"
                        stackId="cleanups"
                        fill="var(--color-cleanupSuccessful)"
                        name="Cleanups · successful runs"
                        shape={renderFlatBar("cleanupSuccessful")}
                        maxBarSize={24}
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="cleanupFailed"
                        stackId="cleanups"
                        fill="var(--color-cleanupFailed)"
                        name="Cleanups · failed runs"
                        shape={renderFlatBar("cleanupFailed")}
                        maxBarSize={24}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ChartContainer>
                </div>
            {tappedBucketIndex !== null && rows[tappedBucketIndex] ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-md border border-border bg-muted/40 p-3 text-sm"
              >
                <p className="mb-2 font-semibold">
                  {rows[tappedBucketIndex].label}
                </p>
                <ul className="space-y-1 text-xs">
                  {[
                    ...countDetails(
                      "Backups",
                      rows[tappedBucketIndex].backup,
                    ),
                    ...countDetails(
                      "Cleanups",
                      rows[tappedBucketIndex].cleanup,
                    ),
                  ].map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
              </>
            ) : (
              <p
                role="status"
                className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
              >
                No successful or failed runs to plot in this range.{" "}
                {formatCount(rangeCounts.skipped, "skipped run")},{" "}
                {formatCount(rangeCounts.cancelled, "cancelled run")},{" "}
                {formatCount(rangeCounts.inProgress, "in-progress run")},{" "}
                {formatCount(rangeCounts.other, "other outcome")}.
              </p>
            )}
            {hasPlottedRuns ? (
              <div
                aria-label="Workflow and outcome legend"
                className="flex flex-wrap gap-2 text-xs"
              >
                <span className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-muted/20 px-3 py-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: BACKUP_SUCCESS_COLOR }}
                  />
                  Backups · left group
                </span>
                <span className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-muted/20 px-3 py-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: CLEANUP_SUCCESS_COLOR }}
                  />
                  Cleanups · right group
                </span>
                <span className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-muted/20 px-3 py-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full bg-destructive"
                  />
                  Failed · below zero; success · above zero
                </span>
              </div>
            ) : null}
          </>
        ) : null}
        {hasRunsInRange || hasUnknownCoverage ? (
          <details className="rounded-md border border-border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              View accessible data table
            </summary>
            <div className="overflow-x-auto p-3 pt-0">
              <table className="w-full min-w-[46rem] text-left text-xs">
                <caption className="sr-only">
                  Workflow run outcomes by {data.bucketSize} bucket, in IST
                </caption>
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th scope="col" className="px-2 py-2">Bucket (IST)</th>
                    <th scope="col" className="px-2 py-2">Workflow</th>
                    <th scope="col" className="px-2 py-2">Successful</th>
                    <th scope="col" className="px-2 py-2">Failed</th>
                    <th scope="col" className="px-2 py-2">Skipped</th>
                    <th scope="col" className="px-2 py-2">Cancelled</th>
                    <th scope="col" className="px-2 py-2">In progress</th>
                    <th scope="col" className="px-2 py-2">Other</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.flatMap((row) =>
                    ([
                      ["Backups", row.backup],
                      ["Cleanups", row.cleanup],
                    ] as const).map(([workflow, counts]) => (
                      <tr
                        key={`${row.key}-${workflow}`}
                        className="border-b last:border-0"
                      >
                        <th scope="row" className="whitespace-nowrap px-2 py-2 font-medium">
                          {row.label}
                        </th>
                        <td className="px-2 py-2">{workflow}</td>
                        {counts ? (
                          <>
                            <td className="px-2 py-2 tabular-nums">{counts.successful}</td>
                            <td className="px-2 py-2 tabular-nums">{counts.failed}</td>
                            <td className="px-2 py-2 tabular-nums">{counts.skipped}</td>
                            <td className="px-2 py-2 tabular-nums">{counts.cancelled}</td>
                            <td className="px-2 py-2 tabular-nums">{counts.inProgress}</td>
                            <td className="px-2 py-2 tabular-nums">{counts.other}</td>
                          </>
                        ) : (
                          <td
                            className="px-2 py-2 text-amber-700 dark:text-amber-300"
                            colSpan={6}
                          >
                            History coverage unknown; no zero assumed
                          </td>
                        )}
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
