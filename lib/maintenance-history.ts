import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { redirect } from "next/navigation";

const GITHUB_API = "https://api.github.com";
const WORKFLOW_FILES = {
  backup: "hosted-backup.yml",
  cleanup: "hosted-cleanup.yml",
} as const;

export type MaintenanceWorkflowRun = {
  id: number;
  run_number: number;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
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

async function fetchWorkflowHistory(
  workflow: (typeof WORKFLOW_FILES)[keyof typeof WORKFLOW_FILES],
): Promise<WorkflowHistory> {
  const url = new URL(
    `${GITHUB_API}/repos/adityagupta000/resource_share/actions/workflows/${workflow}/runs`,
  );
  url.searchParams.set("branch", "main");
  url.searchParams.set("per_page", "10");

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CampusConnect-Maintenance-History",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = process.env.GITHUB_MAINTENANCE_READ_TOKEN;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(url, {
      headers,
      cache: "force-cache",
      next: { revalidate: 900 },
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      console.error(
        `GitHub maintenance history request failed for ${workflow}: HTTP ${response.status}`,
        {
          rateLimit: {
            limit: response.headers.get("x-ratelimit-limit"),
            remaining: response.headers.get("x-ratelimit-remaining"),
            reset: response.headers.get("x-ratelimit-reset"),
            resource: response.headers.get("x-ratelimit-resource"),
            retryAfter: response.headers.get("retry-after"),
          },
        },
      );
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

export async function getAuthorizedMaintenanceHistory(): Promise<MaintenanceHistoryData> {
  const { user, error } = await getUser();
  if (error || !user) {
    redirect("/auth/login");
  }

  const profile = await getDashboardProfile(user.id);
  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const [backup, cleanup] = await Promise.all([
    fetchWorkflowHistory(WORKFLOW_FILES.backup),
    fetchWorkflowHistory(WORKFLOW_FILES.cleanup),
  ]);

  return { backup, cleanup };
}
