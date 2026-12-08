import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { redirect } from "next/navigation";
import {
  getISTQueryBounds,
  getMaintenanceRunDate,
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
  complete: boolean;
  coverageStart: string | null;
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
  return {
    available: false,
    complete: false,
    coverageStart: null,
    runs: [],
  };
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

    const rawRuns = payload.workflow_runs;
    const validRuns = rawRuns.filter(isGitHubRun);
    const mainRuns = validRuns.filter((run) => run.head_branch === "main");
    const runs = mainRuns
      .sort(
        (left, right) =>
          Date.parse(right.created_at) - Date.parse(left.created_at),
      )
      .slice(0, 10);

    const totalCount =
      typeof payload.total_count === "number" &&
      Number.isSafeInteger(payload.total_count) &&
      payload.total_count >= 0
        ? payload.total_count
        : null;
    const complete =
      totalCount !== null &&
      totalCount === rawRuns.length &&
      totalCount === runs.length &&
      validRuns.length === rawRuns.length &&
      mainRuns.length === rawRuns.length &&
      !hasNextPage(response);
    const coverageStart =
      complete || validRuns.length !== rawRuns.length || mainRuns.length !== rawRuns.length
        ? null
        : (runs.map(getMaintenanceRunDate).sort()[0] ?? null);

    return { available: true, complete, coverageStart, runs };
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
    coverageStart: null,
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

export async function getAuthorizedMaintenanceHistory(
  now = new Date(),
): Promise<MaintenanceHistoryData> {
  const { user, error } = await getUser();
  if (error || !user) {
    redirect("/auth/login");
  }

  const profile = await getDashboardProfile(user.id);
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  if (user.isPreview) {
    return getPreviewMaintenanceTimeline(now);
  }

  const [backup, cleanup] = await Promise.all([
    fetchWorkflowHistory(WORKFLOW_FILES.backup),
    fetchWorkflowHistory(WORKFLOW_FILES.cleanup),
  ]);

  return { backup, cleanup };
}

export function getPreviewMaintenanceTimelineData(
  range: TimelineRange,
  now = new Date(),
): MaintenanceTimelineData {
  return {
    ...range,
    bucketSize: getTimelineBucketSize(range),
    ...getPreviewMaintenanceTimeline(now),
  };
}
