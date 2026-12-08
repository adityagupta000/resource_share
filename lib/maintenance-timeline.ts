import type { MaintenanceWorkflowRun } from "@/lib/maintenance-history";

export type TimelineRange = {
  from: string;
  to: string;
};

export type TimelinePreset = "7d" | "30d" | "12m";
export type TimelineBucketSize = "daily" | "weekly" | "monthly";

export type TimelineWorkflowHistory = {
  available: boolean;
  complete: boolean;
  coverageStart: string | null;
  runs: MaintenanceWorkflowRun[];
  message?: string;
};

export type MaintenanceTimelineData = TimelineRange & {
  bucketSize: TimelineBucketSize;
  backup: TimelineWorkflowHistory;
  cleanup: TimelineWorkflowHistory;
};

export type TimelineOutcomeCounts = {
  successful: number;
  failed: number;
  skipped: number;
  cancelled: number;
  inProgress: number;
  other: number;
};

export type TimelineBucket = {
  key: string;
  start: string;
  end: string;
  label: string;
  shortLabel: string;
  backup: TimelineOutcomeCounts | null;
  cleanup: TimelineOutcomeCounts | null;
};

export type MaintenanceRunOutcome =
  | "success"
  | "skipped"
  | "failed"
  | "cancelled"
  | "active"
  | "other";

const IST_TIME_ZONE = "Asia/Kolkata";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isCalendarDate(value: string | null): value is string {
  if (!value || !DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString().slice(0, 10) === value;
}

export function parseTimelineRange(
  from: string | null,
  to: string | null,
): { range?: TimelineRange; error?: string } {
  if (!isCalendarDate(from) || !isCalendarDate(to)) {
    return { error: "Enter valid From and To dates." };
  }
  if (from > to) {
    return { error: "The From date must be on or before the To date." };
  }
  return { range: { from, to } };
}

function getISTDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function getTimelineRangeForPreset(
  preset: TimelinePreset,
  now = new Date(),
): TimelineRange {
  const to = getISTDate(now);
  if (preset === "7d") return { from: addDays(to, -6), to };
  if (preset === "30d") return { from: addDays(to, -29), to };

  const currentMonth = new Date(`${to.slice(0, 7)}-01T00:00:00.000Z`);
  currentMonth.setUTCMonth(currentMonth.getUTCMonth() - 11);
  const from = currentMonth.toISOString().slice(0, 7) + "-01";
  return { from, to };
}

function getInclusiveDayCount(range: TimelineRange): number {
  const from = Date.parse(`${range.from}T00:00:00.000Z`);
  const to = Date.parse(`${range.to}T00:00:00.000Z`);
  return Math.floor((to - from) / DAY_MS) + 1;
}

export function getTimelineBucketSize(
  range: TimelineRange,
): TimelineBucketSize {
  const days = getInclusiveDayCount(range);
  if (days <= 30) return "daily";
  if (days <= 180) return "weekly";
  return "monthly";
}

export function getISTQueryBounds(range: TimelineRange): {
  from: string;
  to: string;
} {
  return {
    from: new Date(`${range.from}T00:00:00+05:30`).toISOString(),
    to: new Date(`${range.to}T23:59:59.999+05:30`).toISOString(),
  };
}

function addMonths(date: string, months: number): string {
  const value = new Date(`${date.slice(0, 7)}-01T00:00:00.000Z`);
  value.setUTCMonth(value.getUTCMonth() + months);
  return value.toISOString().slice(0, 7) + "-01";
}

function getWeekStart(date: string): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  const daysSinceMonday = (value.getUTCDay() + 6) % 7;
  return addDays(date, -daysSinceMonday);
}

function getBucketRanges(
  range: TimelineRange,
  bucketSize: TimelineBucketSize,
): Array<{ key: string; start: string; end: string }> {
  const buckets: Array<{ key: string; start: string; end: string }> = [];
  if (bucketSize === "daily") {
    for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
      buckets.push({ key: `day-${date}`, start: date, end: date });
    }
    return buckets;
  }

  if (bucketSize === "weekly") {
    for (
      let cursor = getWeekStart(range.from);
      cursor <= range.to;
      cursor = addDays(cursor, 7)
    ) {
      const weekEnd = addDays(cursor, 6);
      const start = cursor < range.from ? range.from : cursor;
      const end = weekEnd > range.to ? range.to : weekEnd;
      buckets.push({ key: `week-${cursor}`, start, end });
    }
    return buckets;
  }

  for (
    let cursor = `${range.from.slice(0, 7)}-01`;
    cursor <= range.to;
    cursor = addMonths(cursor, 1)
  ) {
    const monthEnd = addDays(addMonths(cursor, 1), -1);
    const start = cursor < range.from ? range.from : cursor;
    const end = monthEnd > range.to ? range.to : monthEnd;
    buckets.push({ key: `month-${cursor.slice(0, 7)}`, start, end });
  }
  return buckets;
}

export function getMaintenanceRunDate(
  run: Pick<MaintenanceWorkflowRun, "run_started_at" | "created_at">,
): string {
  const timestamp = run.run_started_at ?? run.created_at;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function emptyCounts(): TimelineOutcomeCounts {
  return {
    successful: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
    inProgress: 0,
    other: 0,
  };
}

export function classifyMaintenanceRunOutcome(
  run: Pick<MaintenanceWorkflowRun, "status" | "conclusion">,
): MaintenanceRunOutcome {
  const status = run.conclusion ?? run.status;
  if (status === "success") return "success";
  if (status === "skipped") return "skipped";
  if (status === "cancelled") return "cancelled";
  if (["failure", "timed_out", "action_required"].includes(status)) {
    return "failed";
  }
  if (["queued", "in_progress", "waiting", "requested", "pending"].includes(status)) {
    return "active";
  }
  return "other";
}

function countRun(
  counts: TimelineOutcomeCounts,
  run: MaintenanceWorkflowRun,
): void {
  switch (classifyMaintenanceRunOutcome(run)) {
    case "success":
      counts.successful += 1;
      break;
    case "failed":
      counts.failed += 1;
      break;
    case "cancelled":
      counts.cancelled += 1;
      break;
    case "skipped":
      counts.skipped += 1;
      break;
    case "active":
      counts.inProgress += 1;
      break;
    case "other":
      counts.other += 1;
      break;
  }
}

function formatBucketLabel(start: string, end: string): string {
  const format = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-IN", {
      ...options,
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00.000Z`));
  if (start === end) return `${format(start, { dateStyle: "medium" })} (IST)`;
  return `${format(start, { month: "short", day: "numeric" })} – ${format(end, {
    month: "short",
    day: "numeric",
    year: start.slice(0, 4) === end.slice(0, 4) ? undefined : "numeric",
  })} (IST)`;
}

function formatShortBucketLabel(
  start: string,
  end: string,
  bucketSize: TimelineBucketSize,
): string {
  const options: Intl.DateTimeFormatOptions =
    bucketSize === "monthly"
      ? { month: "short", year: "2-digit" }
      : { month: "short", day: "numeric" };
  const format = (date: string) =>
    new Intl.DateTimeFormat("en-IN", {
      ...options,
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00.000Z`));
  return start === end || bucketSize === "monthly"
    ? format(start)
    : `${format(start)}–${format(end)}`;
}

function getWorkflowCounts(
  bucket: { start: string; end: string },
  workflow: TimelineWorkflowHistory,
): TimelineOutcomeCounts | null {
  if (!workflow.available) return null;
  if (!workflow.complete && (!workflow.coverageStart || bucket.start <= workflow.coverageStart)) {
    return null;
  }

  const matchingRuns = workflow.runs.filter((run) => {
    const date = getMaintenanceRunDate(run);
    return date >= bucket.start && date <= bucket.end;
  });

  const counts = emptyCounts();
  for (const run of matchingRuns) countRun(counts, run);
  return counts;
}

export function buildMaintenanceTimelineBuckets(
  data: MaintenanceTimelineData,
): TimelineBucket[] {
  const range = { from: data.from, to: data.to };
  const bucketSize = getTimelineBucketSize(range);
  return getBucketRanges(range, bucketSize).map((bucket) => ({
    ...bucket,
    label: formatBucketLabel(bucket.start, bucket.end),
    shortLabel: formatShortBucketLabel(
      bucket.start,
      bucket.end,
      bucketSize,
    ),
    backup: getWorkflowCounts(bucket, data.backup),
    cleanup: getWorkflowCounts(bucket, data.cleanup),
  }));
}

function makePreviewRun(
  id: number,
  runNumber: number,
  workflowDate: string,
  status: string,
  conclusion: string | null,
): MaintenanceWorkflowRun {
  const timestamp = new Date(`${workflowDate}T11:00:00+05:30`).toISOString();
  return {
    id,
    run_number: runNumber,
    event: "schedule",
    status,
    conclusion,
    html_url: null,
    created_at: timestamp,
    run_started_at: timestamp,
    head_branch: "main",
  };
}

export function getPreviewMaintenanceTimeline(
  now = new Date(),
): Pick<MaintenanceTimelineData, "backup" | "cleanup"> {
  const today = getISTDate(now);
  const backupRuns = [
    makePreviewRun(7000000001, 21, addDays(today, -1), "completed", "success"),
    makePreviewRun(7000000002, 20, addDays(today, -1), "completed", "failure"),
    makePreviewRun(7000000003, 19, addDays(today, -1), "completed", "cancelled"),
    makePreviewRun(7000000004, 18, addDays(today, -3), "completed", "success"),
    makePreviewRun(7000000005, 17, addDays(today, -5), "completed", "skipped"),
    makePreviewRun(7000000006, 16, addDays(today, -35), "completed", "failure"),
    makePreviewRun(7000000007, 15, addDays(today, -120), "in_progress", null),
    makePreviewRun(7000000008, 14, addDays(today, -280), "completed", "neutral"),
  ];
  const cleanupRuns = [
    makePreviewRun(7000000011, 42, addDays(today, -2), "completed", "success"),
    makePreviewRun(7000000012, 41, addDays(today, -2), "completed", "failure"),
    makePreviewRun(7000000013, 40, addDays(today, -2), "completed", "skipped"),
    makePreviewRun(7000000014, 39, addDays(today, -2), "completed", "cancelled"),
    makePreviewRun(7000000015, 38, addDays(today, -8), "completed", "skipped"),
    makePreviewRun(7000000016, 37, addDays(today, -45), "completed", "cancelled"),
    makePreviewRun(7000000017, 36, addDays(today, -180), "completed", "success"),
    makePreviewRun(7000000018, 35, addDays(today, -270), "completed", "timed_out"),
  ];
  return {
    backup: {
      available: true,
      complete: true,
      coverageStart: null,
      runs: backupRuns,
    },
    cleanup: {
      available: true,
      complete: true,
      coverageStart: null,
      runs: cleanupRuns,
    },
  };
}
