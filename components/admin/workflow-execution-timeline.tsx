"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
  buildMaintenanceTimelineBuckets,
  getTimelineBucketSize,
  getTimelineRangeForPreset,
  parseTimelineRange,
  type MaintenanceTimelineData,
  type TimelineBucket,
  type TimelineOutcomeCounts,
  type TimelinePreset,
  type TimelineRange,
} from "@/lib/maintenance-timeline";

const SUCCESS_COLOR = "oklch(0.58 0.16 150)";
const FAILURE_COLOR = "var(--destructive)";
const PRESETS: Array<{ value: TimelinePreset; label: string }> = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "12m", label: "Last 12 months" },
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
    color: SUCCESS_COLOR,
  },
  backupFailed: {
    label: "Backups · failed runs",
    color: FAILURE_COLOR,
  },
  cleanupSuccessful: {
    label: "Cleanups · successful runs",
    color: SUCCESS_COLOR,
  },
  cleanupFailed: {
    label: "Cleanups · failed runs",
    color: FAILURE_COLOR,
  },
} satisfies ChartConfig;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTimelineResponse(value: unknown): value is MaintenanceTimelineData {
  if (!isRecord(value)) return false;
  const isWorkflowHistory = (history: unknown) =>
    isRecord(history) &&
    typeof history.available === "boolean" &&
    typeof history.complete === "boolean" &&
    Array.isArray(history.runs);

  return (
    typeof value.from === "string" &&
    typeof value.to === "string" &&
    ["daily", "weekly", "monthly"].includes(String(value.bucketSize)) &&
    isWorkflowHistory(value.backup) &&
    isWorkflowHistory(value.cleanup)
  );
}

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
  if (!counts) return [`${workflow} · coverage incomplete`];
  return [
    `${workflow} · ${formatCount(counts.successful, "successful run")}`,
    `${workflow} · ${formatCount(counts.failed, "failed run")}`,
    `${workflow} · ${formatCount(counts.skipped, "skipped run")}`,
    `${workflow} · ${formatCount(counts.cancelled, "cancelled run")} (included in failed)`,
    `${workflow} · ${formatCount(counts.inProgress, "in-progress run")}`,
    `${workflow} · ${formatCount(counts.other, "other outcome")}`,
  ];
}

function isChartRow(value: unknown): value is ChartRow {
  return (
    isRecord(value) &&
    typeof value.key === "string" &&
    typeof value.label === "string" &&
    (value.backup === null || isRecord(value.backup)) &&
    (value.cleanup === null || isRecord(value.cleanup))
  );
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

function RaisedBar(
  props: BarShapeProps & { onSelect: (payload: unknown) => void },
) {
  const { x, y, width, height, fill } = props;
  if (width <= 0 || height <= 0 || !fill) return null;

  const depth = Math.min(2, width / 4);
  const right = x + width;
  const bottom = y + height;
  return (
    <g onClick={() => props.onSelect(props.payload)}>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={fill}
        stroke="var(--background)"
        strokeWidth={0.75}
      />
      <path
        d={`M ${right} ${y} L ${right + depth} ${y - depth} L ${right + depth} ${bottom - depth} L ${right} ${bottom} Z`}
        fill={fill}
        fillOpacity={0.72}
      />
      <path
        d={`M ${x} ${y} L ${x + depth} ${y - depth} L ${right + depth} ${y - depth} L ${right} ${y} Z`}
        fill="var(--foreground)"
        fillOpacity={0.12}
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

function hasRuns(data: MaintenanceTimelineData): boolean {
  return data.backup.runs.length > 0 || data.cleanup.runs.length > 0;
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
}: {
  initialRange: TimelineRange;
}) {
  const [range, setRange] = useState(initialRange);
  const [fromValue, setFromValue] = useState(initialRange.from);
  const [toValue, setToValue] = useState(initialRange.to);
  const [selectedPreset, setSelectedPreset] = useState<TimelinePreset | "custom">(
    "7d",
  );
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<MaintenanceTimelineData | null>(null);
  const [tappedBucketIndex, setTappedBucketIndex] = useState<number | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [compact, setCompact] = useState(false);
  const requestController = useRef<AbortController | null>(null);

  const loadRange = useCallback(async (nextRange: TimelineRange) => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setRange(nextRange);
    setData(null);
    setTappedBucketIndex(null);
    setLoadError(null);
    setIsLoading(true);

    try {
      const query = new URLSearchParams(nextRange);
      const response = await fetch(
        `/api/admin/maintenance-timeline?${query.toString()}`,
        { signal: controller.signal, cache: "no-store" },
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.error === "string"
            ? body.error
            : "Workflow history could not be loaded.";
        throw new Error(message);
      }
      if (!isTimelineResponse(body)) {
        throw new Error("Workflow history returned an invalid response.");
      }
      setData(body);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setLoadError(
        error instanceof Error
          ? error.message
          : "Workflow history could not be loaded.",
      );
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRange(initialRange);
    return () => requestController.current?.abort();
  }, [initialRange, loadRange]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 639px)");
    const updateCompact = () => setCompact(mediaQuery.matches);
    updateCompact();
    mediaQuery.addEventListener("change", updateCompact);
    return () => mediaQuery.removeEventListener("change", updateCompact);
  }, []);

  const rows = useMemo(() => (data ? getChartRows(data) : []), [data]);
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
  const hasAvailableRuns = data ? hasRuns(data) : false;
  const knownCompleteEmpty =
    data?.backup.available === true &&
    data.backup.complete &&
    data.cleanup.available &&
    data.cleanup.complete &&
    !hasAvailableRuns;

  const applyPreset = (preset: TimelinePreset) => {
    const nextRange = getTimelineRangeForPreset(preset);
    setSelectedPreset(preset);
    setFromValue(nextRange.from);
    setToValue(nextRange.to);
    setRangeError(null);
    void loadRange(nextRange);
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
    void loadRange(parsed.range);
  };

  const visibleTickInterval = (() => {
    if (data?.bucketSize === "monthly") return 0;
    if (data?.bucketSize === "weekly") return compact ? 3 : 1;
    return compact ? 4 : 2;
  })();
  const selectTappedBucket = (payload: unknown) => {
    if (!isChartRow(payload)) return;
    const index = rows.findIndex((row) => row.key === payload.key);
    if (index >= 0) setTappedBucketIndex(index);
  };
  const renderRaisedBar = (props: BarShapeProps) => (
    <RaisedBar {...props} onSelect={selectTappedBucket} />
  );

  return (
    <Card className="min-w-0 overflow-visible">
      <CardHeader className="gap-4">
        <div>
          <CardTitle>Workflow execution timeline</CardTitle>
          <CardDescription className="mt-2">
            {formatSelectedRange(range)} ·{" "}
            {data?.bucketSize ?? getTimelineBucketSize(range)} buckets
          </CardDescription>
        </div>
        <div className="space-y-3">
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label="Timeline date presets"
          >
            {PRESETS.map((preset) => (
              <Button
                key={preset.value}
                type="button"
                size="sm"
                variant={selectedPreset === preset.value ? "default" : "outline"}
                aria-pressed={selectedPreset === preset.value}
                disabled={isLoading}
                onClick={() => applyPreset(preset.value)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <form
            className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={applyCustomRange}
            aria-label="Custom timeline date range"
          >
            <p className="text-sm font-medium sm:col-span-3">Custom range</p>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              From
              <input
                type="date"
                value={fromValue}
                onChange={(event) => {
                  setFromValue(event.target.value);
                  setSelectedPreset("custom");
                  setRangeError(null);
                }}
                className="h-9 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              To
              <input
                type="date"
                value={toValue}
                onChange={(event) => {
                  setToValue(event.target.value);
                  setSelectedPreset("custom");
                  setRangeError(null);
                }}
                className="h-9 min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <Button type="submit" variant="outline" disabled={isLoading}>
              Apply
            </Button>
          </form>
          {rangeError ? (
            <p role="alert" className="text-sm text-destructive">
              {rangeError}
            </p>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        {isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading workflow runs for {formatSelectedRange(range)}…
          </p>
        ) : null}
        {loadError ? (
          <p role="alert" className="text-sm text-destructive">
            {loadError}
          </p>
        ) : null}
        {data
          ? (["backup", "cleanup"] as const).map((key) => {
              const workflow = data[key];
              return workflow.complete ? null : (
                <p
                  key={key}
                  role="status"
                  className="text-sm text-amber-700 dark:text-amber-300"
                >
                  {key === "backup" ? "Backups" : "Cleanups"}:{" "}
                  {workflow.message ??
                    "History is incomplete for this selected period."}{" "}
                  ({formatSelectedRange(data)})
                </p>
              );
            })
          : null}
        {data && hasAvailableRuns ? (
          <>
            <ChartContainer
              config={chartConfig}
              className="min-w-0 w-full"
              style={{ height: 320 }}
            >
              <BarChart
                accessibilityLayer
                data={rows}
                margin={{ top: 14, right: 12, bottom: 8, left: 0 }}
                barCategoryGap="18%"
                barGap={1}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 4" />
                <XAxis
                  dataKey="shortLabel"
                  interval={visibleTickInterval}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={compact ? 12 : 20}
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
                  label={{
                    value: "Runs",
                    angle: -90,
                    position: "insideLeft",
                    style: { fill: "var(--muted-foreground)", textAnchor: "middle" },
                  }}
                />
                <ReferenceLine
                  y={0}
                  stroke="var(--foreground)"
                  strokeWidth={1.5}
                />
                <Tooltip
                  content={TimelineTooltip}
                  allowEscapeViewBox={{ x: false, y: false }}
                  cursor={{ fill: "var(--muted)", fillOpacity: 0.5 }}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="backupSuccessful"
                  stackId="backups"
                  fill="var(--color-backupSuccessful)"
                  name="Backups · successful runs"
                  shape={renderRaisedBar}
                  maxBarSize={18}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="backupFailed"
                  stackId="backups"
                  fill="var(--color-backupFailed)"
                  name="Backups · failed runs"
                  shape={renderRaisedBar}
                  maxBarSize={18}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="cleanupSuccessful"
                  stackId="cleanups"
                  fill="var(--color-cleanupSuccessful)"
                  name="Cleanups · successful runs"
                  shape={renderRaisedBar}
                  maxBarSize={18}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="cleanupFailed"
                  stackId="cleanups"
                  fill="var(--color-cleanupFailed)"
                  name="Cleanups · failed runs"
                  shape={renderRaisedBar}
                  maxBarSize={18}
                  isAnimationActive={false}
                />
              </BarChart>
            </ChartContainer>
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
            <div
              aria-label="Workflow and outcome legend"
              className="flex flex-wrap gap-x-5 gap-y-2 text-xs"
            >
              <span className="font-medium">Backups · left group</span>
              <span className="font-medium">Cleanups · right group</span>
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-3 rounded-sm"
                  style={{ backgroundColor: SUCCESS_COLOR }}
                />
                Successful · above zero
              </span>
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="size-3 rounded-sm bg-destructive"
                />
                Failed · below zero
              </span>
            </div>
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
                              Incomplete coverage; no zero assumed
                            </td>
                          )}
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ) : null}
        {data && !hasAvailableRuns && knownCompleteEmpty ? (
          <p role="status" className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            No workflow runs were found in this date range.
          </p>
        ) : null}
        {data && !hasAvailableRuns && !knownCompleteEmpty ? (
          <p role="status" className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            No complete workflow history is available for this date range.
          </p>
        ) : null}
        {data &&
        hasAvailableRuns &&
        (!data.backup.complete || !data.cleanup.complete) ? (
          <p className="text-xs text-muted-foreground">
            Incomplete results show observed runs only; missing buckets are not
            treated as zero.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
