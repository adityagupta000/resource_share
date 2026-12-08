import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { redirect } from "next/navigation";
import {
  getISTQueryBounds,
  getTimelineBucketSize,
  getPreviewMaintenanceTimeline,
  type MaintenanceTimelineData,
  type TimelineRange,
  type TimelineWorkflowHistory,
} from "@/lib/maintenance-timeline";

const GITHUB_API = "https://api.github.com";
const WORKFLOW_FILES = {
  backup: "hosted-backup.yml",
  cleanup: "hosted-cleanup.yml",
} as const;
const WORKFLOW_RUNS_PER_PAGE = 100;
const MAX_TIMELINE_PAGES = 10;

type WorkflowKey = keyof typeof WORKFLOW_FILES;

export type MaintenanceWorkflowRun = {
  id: number;
  run_number: number;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string | null;
  created_at: string;
  run_started_at: string | null;
  head_branch: string;
};

export type WorkflowHistory = {
  available: boolean;
  runs: MaintenanceWorkflowRun[];
};

export type MaintenanceHistoryData = {
  backup: WorkflowHistory;
  cleanup: WorkflowHistory;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isGitHubRun(value: unknown): value is MaintenanceWorkflowRun {
  if (!isRecord(value)) {
    return false;
  }

  if (
    !Number.isInteger(value.id) ||
    !Number.isInteger(value.run_number) ||
    typeof value.event !== "string" ||
    typeof value.status !== "string" ||
    (value.conclusion !== null && typeof value.conclusion !== "string") ||
    typeof value.html_url !== "string" ||
    typeof value.head_branch !== "string" ||
    !isTimestamp(value.created_at) ||
    (value.run_started_at !== null && !isTimestamp(value.run_started_at))
  ) {
    return false;
  }

  try {
    const url = new URL(value.html_url);
    if (url.protocol !== "https:" || url.hostname !== "github.com") {
      return false;
    }
  } catch {
    return false;
  }

  return true;
}

function unavailableHistory(): WorkflowHistory {
  return { available: false, runs: [] };
}

function getGitHubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CampusConnect-Maintenance-History",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = process.env.GITHUB_MAINTENANCE_READ_TOKEN;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function hasNextPage(response: Response): boolean {
  return /rel="next"/.test(response.headers.get("link") ?? "");
}

function logGitHubFailure(
  workflow: string,
  status: number,
  headers: Headers,
): void {
  console.error(
    `GitHub maintenance history request failed for ${workflow}: HTTP ${status}`,
    {
      rateLimit: {
        limit: headers.get("x-ratelimit-limit"),
        remaining: headers.get("x-ratelimit-remaining"),
        reset: headers.get("x-ratelimit-reset"),
        resource: headers.get("x-ratelimit-resource"),
        retryAfter: headers.get("retry-after"),
      },
    },
  );
}

async function fetchWorkflowHistory(
  workflow: (typeof WORKFLOW_FILES)[WorkflowKey],
): Promise<WorkflowHistory> {
  const url = new URL(
    `${GITHUB_API}/repos/adityagupta000/resource_share/actions/workflows/${workflow}/runs`,
  );
  url.searchParams.set("branch", "main");
  url.searchParams.set("per_page", "10");

  try {
    const response = await fetch(url, {
      headers: getGitHubHeaders(),
      cache: "force-cache",
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      logGitHubFailure(workflow, response.status, response.headers);
      return unavailableHistory();
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.workflow_runs)) {
      console.error(
        `GitHub maintenance history response was invalid for ${workflow}`,
      );
      return unavailableHistory();
    }

    const runs = payload.workflow_runs
      .filter(isGitHubRun)
      .filter((run) => run.head_branch === "main")
      .sort(
        (left, right) =>
          Date.parse(right.created_at) - Date.parse(left.created_at),
      )
      .slice(0, 10);

    return { available: true, runs };
  } catch (error) {
    console.error(`GitHub maintenance history unavailable for ${workflow}`, error);
    return unavailableHistory();
  }
}

async function fetchWorkflowTimeline(
  key: WorkflowKey,
  range: TimelineRange,
): Promise<TimelineWorkflowHistory> {
  const { from, to } = getISTQueryBounds(range);
  const runs: MaintenanceWorkflowRun[] = [];
  let page = 1;
  let available = false;
  let complete = true;
  let message: string | undefined;

  while (page <= MAX_TIMELINE_PAGES) {
    const url = new URL(
      `${GITHUB_API}/repos/adityagupta000/resource_share/actions/workflows/${WORKFLOW_FILES[key]}/runs`,
    );
    url.searchParams.set("branch", "main");
    url.searchParams.set("created", `${from}..${to}`);
    url.searchParams.set("per_page", String(WORKFLOW_RUNS_PER_PAGE));
    url.searchParams.set("page", String(page));

    try {
      const response = await fetch(url, {
        headers: getGitHubHeaders(),
        cache: "force-cache",
        next: { revalidate: 900 },
        signal: AbortSignal.timeout(5_000),
      });

      if (!response.ok) {
        logGitHubFailure(`${WORKFLOW_FILES[key]} timeline`, response.status, response.headers);
        complete = false;
        message = "GitHub history could not be fully loaded for this period.";
        break;
      }

      const payload: unknown = await response.json();
      if (!isRecord(payload) || !Array.isArray(payload.workflow_runs)) {
        console.error(
          `GitHub maintenance timeline response was invalid for ${WORKFLOW_FILES[key]}`,
        );
        complete = false;
        message = "GitHub returned an invalid response for this period.";
        break;
      }

      available = true;
      const pageRuns = payload.workflow_runs.filter(isGitHubRun);
      if (pageRuns.length !== payload.workflow_runs.length) {
        complete = false;
        message = "Some GitHub run records could not be read for this period.";
      }
      runs.push(...pageRuns.filter((run) => run.head_branch === "main"));

      if (!hasNextPage(response)) {
        break;
      }
      if (page === MAX_TIMELINE_PAGES) {
        complete = false;
        message = "GitHub history reached the page limit for this period.";
        break;
      }
      page += 1;
    } catch (error) {
      console.error(
        `GitHub maintenance timeline unavailable for ${WORKFLOW_FILES[key]}`,
        error,
      );
      complete = false;
      message = "GitHub history could not be fully loaded for this period.";
      break;
    }
  }

  return {
    available,
    complete: available && complete,
    runs,
    ...(message ? { message } : {}),
  };
}

export async function getMaintenanceTimeline(
  range: TimelineRange,
): Promise<MaintenanceTimelineData> {
  const [backup, cleanup] = await Promise.all([
    fetchWorkflowTimeline("backup", range),
    fetchWorkflowTimeline("cleanup", range),
  ]);
  return {
    ...range,
    bucketSize: getTimelineBucketSize(range),
    backup,
    cleanup,
  };
}

export async function getAuthorizedMaintenanceHistory(): Promise<MaintenanceHistoryData> {
  const { user, error } = await getUser();
  if (error || !user) {
    redirect("/auth/login");
  }

  const profile = await getDashboardProfile(user.id);
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  if (user.isPreview) {
    const makeRun = (
      id: number,
      runNumber: number,
      status: string,
      conclusion: string | null,
      createdAt: string,
    ): MaintenanceWorkflowRun => ({
      id,
      run_number: runNumber,
      event: "schedule",
      status,
      conclusion,
      html_url: null,
      created_at: createdAt,
      run_started_at: createdAt,
      head_branch: "main",
    });
    const backupRuns = [
      makeRun(6000000001, 21, "completed", "success", "2026-01-16T10:00:00Z"),
      makeRun(6000000002, 20, "completed", "success", "2026-01-15T10:00:00Z"),
    ];
    const cleanupRuns = [
      makeRun(6000000011, 42, "completed", "success", "2026-01-16T11:00:00Z"),
      makeRun(6000000012, 41, "completed", "skipped", "2026-01-15T11:00:00Z"),
    ];
    return {
      backup: { available: true, runs: backupRuns },
      cleanup: { available: true, runs: cleanupRuns },
    };
  }

  const [backup, cleanup] = await Promise.all([
    fetchWorkflowHistory(WORKFLOW_FILES.backup),
    fetchWorkflowHistory(WORKFLOW_FILES.cleanup),
  ]);

  return { backup, cleanup };
}

export function getPreviewMaintenanceTimelineData(
  range: TimelineRange,
): MaintenanceTimelineData {
  return {
    ...range,
    bucketSize: getTimelineBucketSize(range),
    ...getPreviewMaintenanceTimeline(),
  };
}
