import {
  buildMaintenanceTimelineBuckets,
  getPreviewMaintenanceTimeline,
  getISTQueryBounds,
  getTimelineBucketSize,
  getTimelineRangeForPreset,
  parseTimelineRange,
  type MaintenanceTimelineData,
} from "@/lib/maintenance-timeline";
import type { MaintenanceWorkflowRun } from "@/lib/maintenance-history";

function run(
  id: number,
  createdAt: string,
  conclusion: string | null,
  overrides: Partial<MaintenanceWorkflowRun> = {},
): MaintenanceWorkflowRun {
  return {
    id,
    run_number: id,
    event: "schedule",
    status: conclusion ? "completed" : "in_progress",
    conclusion,
    html_url: null,
    created_at: createdAt,
    run_started_at: createdAt,
    head_branch: "main",
    ...overrides,
  };
}

function timelineData(
  range: Pick<MaintenanceTimelineData, "from" | "to">,
  backupRuns: MaintenanceWorkflowRun[] = [],
  cleanupRuns: MaintenanceWorkflowRun[] = [],
  backupState: Pick<
    MaintenanceTimelineData["backup"],
    "available" | "complete"
  > & { coverageStart?: string | null } = {
    available: true,
    complete: true,
    coverageStart: null,
  },
  cleanupState: Pick<
    MaintenanceTimelineData["cleanup"],
    "available" | "complete"
  > & { coverageStart?: string | null } = {
    available: true,
    complete: true,
    coverageStart: null,
  },
): MaintenanceTimelineData {
  return {
    ...range,
    bucketSize: getTimelineBucketSize(range),
    backup: {
      ...backupState,
      coverageStart: backupState.coverageStart ?? null,
      runs: backupRuns,
    },
    cleanup: {
      ...cleanupState,
      coverageStart: cleanupState.coverageStart ?? null,
      runs: cleanupRuns,
    },
  };
}

describe("maintenance timeline ranges and aggregation", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("uses the frozen IST calendar date for presets and includes twelve month buckets", () => {
    const now = new Date("2026-12-07T19:00:00.000Z");
    jest.useFakeTimers().setSystemTime(now);

    expect(getTimelineRangeForPreset("7d")).toEqual({
      from: "2026-12-02",
      to: "2026-12-08",
    });
    expect(getTimelineRangeForPreset("30d")).toEqual({
      from: "2026-11-09",
      to: "2026-12-08",
    });
    expect(getTimelineRangeForPreset("12m")).toEqual({
      from: "2026-01-01",
      to: "2026-12-08",
    });
  });

  it("validates real calendar dates and rejects missing or reversed ranges", () => {
    expect(parseTimelineRange("2026-02-30", "2026-03-01").error).toBe(
      "Enter valid From and To dates.",
    );
    expect(parseTimelineRange("", "2026-03-01").error).toBe(
      "Enter valid From and To dates.",
    );
    expect(parseTimelineRange("2026-03-02", "2026-03-01").error).toBe(
      "The From date must be on or before the To date.",
    );
    expect(parseTimelineRange("2026-03-01", "2026-03-02").range).toEqual({
      from: "2026-03-01",
      to: "2026-03-02",
    });
  });

  it("uses daily, weekly, then monthly aggregation as ranges grow", () => {
    expect(getTimelineBucketSize({ from: "2026-12-01", to: "2026-12-30" })).toBe(
      "daily",
    );
    expect(getTimelineBucketSize({ from: "2026-12-01", to: "2027-01-01" })).toBe(
      "weekly",
    );
    expect(getTimelineBucketSize({ from: "2026-01-01", to: "2026-12-31" })).toBe(
      "monthly",
    );
  });

  it("uses inclusive IST boundaries for GitHub's date-scoped query", () => {
    expect(
      getISTQueryBounds({ from: "2026-12-01", to: "2026-12-07" }),
    ).toEqual({
      from: "2026-11-30T18:30:00.000Z",
      to: "2026-12-07T18:29:59.999Z",
    });
  });

  it("counts cancelled separately from failed and counts every run once", () => {
    const data = timelineData(
      { from: "2026-12-02", to: "2026-12-02" },
      [
        run(1, "2026-12-02T03:00:00.000Z", "success"),
        run(2, "2026-12-02T03:01:00.000Z", "success"),
        run(3, "2026-12-02T03:02:00.000Z", "success"),
        run(4, "2026-12-02T03:03:00.000Z", "failure"),
        run(5, "2026-12-02T03:04:00.000Z", "cancelled"),
        run(6, "2026-12-02T03:05:00.000Z", "skipped"),
        run(7, "2026-12-02T03:06:00.000Z", null),
        run(8, "2026-12-02T03:07:00.000Z", "neutral"),
      ],
    );

    const [bucket] = buildMaintenanceTimelineBuckets(data);
    expect(bucket.backup).toEqual({
      successful: 3,
      failed: 1,
      skipped: 1,
      cancelled: 1,
      inProgress: 1,
      other: 1,
    });
    expect(
      Object.values(bucket.backup ?? {}).reduce(
        (total, count) => total + count,
        0,
      ),
    ).toBe(8);
    expect(bucket.cleanup).toEqual({
      successful: 0,
      failed: 0,
      skipped: 0,
      cancelled: 0,
      inProgress: 0,
      other: 0,
    });
  });

  it("assigns timestamps on either side of IST midnight to separate daily buckets", () => {
    const data = timelineData(
      { from: "2026-12-02", to: "2026-12-03" },
      [
        run(1, "2026-12-02T18:29:59.000Z", "success"),
        run(2, "2026-12-02T18:30:01.000Z", "failure"),
      ],
    );

    const buckets = buildMaintenanceTimelineBuckets(data);
    expect(buckets).toHaveLength(2);
    expect(buckets[0].backup?.successful).toBe(1);
    expect(buckets[0].backup?.failed).toBe(0);
    expect(buckets[1].backup?.successful).toBe(0);
    expect(buckets[1].backup?.failed).toBe(1);
  });

  it("does not claim zero counts for incomplete workflow coverage", () => {
    const data = timelineData(
      { from: "2026-12-01", to: "2026-12-02" },
      [run(1, "2026-12-01T04:00:00.000Z", "success")],
      [],
      { available: true, complete: false, coverageStart: null },
      { available: false, complete: false, coverageStart: null },
    );

    const buckets = buildMaintenanceTimelineBuckets(data);
    expect(buckets[0].backup).toBeNull();
    expect(buckets[1].backup).toBeNull();
    expect(buckets[0].cleanup).toBeNull();
    expect(buckets[1].cleanup).toBeNull();
  });

  it("creates zero buckets only for successfully checked empty workflows", () => {
    const data = timelineData({ from: "2026-12-01", to: "2026-12-02" });

    expect(buildMaintenanceTimelineBuckets(data).map((bucket) => bucket.backup)).toEqual([
      {
        successful: 0,
        failed: 0,
        skipped: 0,
        cancelled: 0,
        inProgress: 0,
        other: 0,
      },
      {
        successful: 0,
        failed: 0,
        skipped: 0,
        cancelled: 0,
        inProgress: 0,
        other: 0,
      },
    ]);
  });

  it("marks dates on and before the latest-10 boundary unknown but counts newer buckets", () => {
    const data = timelineData(
      { from: "2026-12-01", to: "2026-12-04" },
      [
        run(1, "2026-12-02T03:00:00.000Z", "success"),
        run(2, "2026-12-03T03:00:00.000Z", "failure"),
        run(3, "2026-12-04T03:00:00.000Z", "success"),
      ],
      [],
      { available: true, complete: false, coverageStart: "2026-12-02" },
    );

    const buckets = buildMaintenanceTimelineBuckets(data);
    expect(buckets[0].backup).toBeNull();
    expect(buckets[1].backup).toBeNull();
    expect(buckets[2].backup).toMatchObject({
      successful: 0,
      failed: 1,
    });
    expect(buckets[3].backup).toMatchObject({
      successful: 1,
      failed: 0,
    });
  });

  it("keeps date-relative preview history complete and separates mixed outcomes", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-08T06:30:00.000Z"));
    const range = getTimelineRangeForPreset("30d");
    const { backup, cleanup } = getPreviewMaintenanceTimeline();
    const buckets = buildMaintenanceTimelineBuckets({
      ...range,
      bucketSize: getTimelineBucketSize(range),
      backup,
      cleanup,
    });
    const backupMixed = buckets.find(
      (bucket) =>
        bucket.backup?.successful === 1 &&
        bucket.backup.failed === 1 &&
        bucket.backup.cancelled === 1,
    );
    const cleanupMixed = buckets.find(
      (bucket) =>
        bucket.cleanup?.successful === 1 &&
        bucket.cleanup.failed === 1 &&
        bucket.cleanup.skipped === 1 &&
        bucket.cleanup.cancelled === 1,
    );

    expect(backup.complete).toBe(true);
    expect(cleanup.complete).toBe(true);
    expect(backupMixed).toBeDefined();
    expect(cleanupMixed).toBeDefined();
  });
});
