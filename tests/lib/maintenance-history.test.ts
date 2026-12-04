/** @jest-environment node */

import type { Profile } from "@/lib/types";
import { getDashboardProfile, getUser } from "@/lib/auth/server";
import MaintenancePage from "@/app/(dashboard)/admin/maintenance/page";
import type { MaintenanceWorkflowRun } from "@/lib/maintenance-history";
import { redirect } from "next/navigation";

jest.mock("@/lib/auth/server", () => ({
  getDashboardProfile: jest.fn(),
  getUser: jest.fn(),
}));

jest.mock("next/navigation", () => ({
  redirect: jest.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

const getUserMock = jest.mocked(getUser);
const getDashboardProfileMock = jest.mocked(getDashboardProfile);
const redirectMock = jest.mocked(redirect);
const fetchMock = jest.spyOn(global, "fetch");
const originalGitHubToken = process.env.GITHUB_MAINTENANCE_READ_TOKEN;

const testUser = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  email: "maintenance-test@example.test",
  email_confirmed_at: null,
  created_at: new Date(0),
  updated_at: new Date(0),
  last_sign_in_at: null,
  raw_user_meta_data: {},
};

function profile(role: Profile["role"]): Profile {
  return {
    id: testUser.id,
    name: "Synthetic Admin",
    email: testUser.email,
    roll_number: null,
    semester: null,
    branch: null,
    role,
    profile_picture: null,
    reputation_score: 0,
    created_at: new Date(0).toISOString(),
    last_login: new Date(0).toISOString(),
  };
}

function workflowRun(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    run_number: 14,
    event: "workflow_dispatch",
    status: "completed",
    conclusion: "skipped",
    html_url:
      "https://github.com/adityagupta000/resource_share/actions/runs/101",
    created_at: "2026-12-02T14:30:21Z",
    run_started_at: "2026-12-02T14:30:21Z",
    head_branch: "main",
    ...overrides,
  };
}

function apiResponse(runs: unknown[]) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ workflow_runs: runs }),
  } as Response;
}

describe("admin maintenance history page data", () => {
  beforeEach(() => {
    getUserMock.mockReset();
    getDashboardProfileMock.mockReset();
    redirectMock.mockClear();
    fetchMock.mockReset();
    delete process.env.GITHUB_MAINTENANCE_READ_TOKEN;
    getUserMock.mockResolvedValue({ user: testUser, error: null });
  });

  afterAll(() => {
    fetchMock.mockRestore();
    if (originalGitHubToken === undefined) {
      delete process.env.GITHUB_MAINTENANCE_READ_TOKEN;
    } else {
      process.env.GITHUB_MAINTENANCE_READ_TOKEN = originalGitHubToken;
    }
  });

  it("checks the active session and exact admin role before requesting workflow data", async () => {
    getDashboardProfileMock.mockResolvedValue(profile("admin"));
    fetchMock
      .mockResolvedValueOnce(apiResponse([workflowRun()]))
      .mockResolvedValueOnce(apiResponse([workflowRun({ id: 202 })]));

    const page = await MaintenancePage();

    expect(getUserMock).toHaveBeenCalledTimes(1);
    expect(getDashboardProfileMock).toHaveBeenCalledWith(testUser.id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "/hosted-backup.yml/runs?branch=main&per_page=10",
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      cache: "force-cache",
      next: { revalidate: 900 },
    });
    expect(fetchMock.mock.calls[0][1]?.headers).not.toHaveProperty(
      "Authorization",
    );
    expect(page.props.backup.runs).toHaveLength(1);
    expect(page.props.cleanup.runs[0].id).toBe(202);
  });

  it("uses the read-only token and logs only safe rate-limit headers on 403", async () => {
    getDashboardProfileMock.mockResolvedValue(profile("admin"));
    process.env.GITHUB_MAINTENANCE_READ_TOKEN = "synthetic-read-only-token";
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        headers: new Headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1796361386",
          "x-ratelimit-resource": "core",
        }),
      } as Response)
      .mockResolvedValueOnce(apiResponse([workflowRun({ id: 202 })]));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const page = await MaintenancePage();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchMock.mock.calls) {
      expect(options?.headers).toMatchObject({
        Authorization: "Bearer synthetic-read-only-token",
      });
    }
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      cache: "force-cache",
      next: { revalidate: 900 },
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "GitHub maintenance history request failed for hosted-backup.yml: HTTP 403",
      {
        rateLimit: {
          limit: "5000",
          remaining: "0",
          reset: "1796361386",
          resource: "core",
          retryAfter: null,
        },
      },
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "synthetic-read-only-token",
    );
    expect(page.props.backup).toEqual({ available: false, runs: [] });
    expect(page.props.cleanup.runs[0].id).toBe(202);
    errorSpy.mockRestore();
  });

  it("redirects an inactive session before querying a profile or GitHub", async () => {
    getUserMock.mockResolvedValue({
      user: null,
      error: new Error("No active session"),
    });

    await expect(MaintenancePage()).rejects.toThrow(
      "REDIRECT:/auth/login",
    );

    expect(redirectMock).toHaveBeenCalledWith("/auth/login");
    expect(getDashboardProfileMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["student", "moderator"] as const)(
    "denies direct access to %s before requesting maintenance data",
    async (role) => {
      getDashboardProfileMock.mockResolvedValue(profile(role));

      await expect(MaintenancePage()).rejects.toThrow(
        "REDIRECT:/dashboard",
      );

      expect(redirectMock).toHaveBeenCalledWith("/dashboard");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("keeps the page data available when the public GitHub API is unavailable", async () => {
    getDashboardProfileMock.mockResolvedValue(profile("admin"));
    fetchMock
      .mockRejectedValueOnce(new Error("synthetic network failure"))
      .mockResolvedValueOnce(apiResponse([workflowRun({ id: 202 })]));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const page = await MaintenancePage();

    expect(page.props.backup).toEqual({ available: false, runs: [] });
    expect(page.props.cleanup).toMatchObject({
      available: true,
      runs: [{ id: 202 }],
    });
    errorSpy.mockRestore();
  });

  it("limits the display to the latest 10 main-branch runs", async () => {
    getDashboardProfileMock.mockResolvedValue(profile("admin"));
    const runs = Array.from({ length: 12 }, (_, index) =>
      workflowRun({
        id: index + 1,
        run_number: index + 1,
        created_at: new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString(),
        run_started_at: null,
      }),
    );
    runs.push(
      workflowRun({
        id: 99,
        run_number: 99,
        head_branch: "feature",
        created_at: "2026-12-03T00:00:00Z",
      }),
    );
    fetchMock
      .mockResolvedValueOnce(apiResponse(runs))
      .mockResolvedValueOnce(apiResponse([]));

    const page = await MaintenancePage();

    expect(page.props.backup.runs).toHaveLength(10);
    expect(page.props.backup.runs[0].run_number).toBe(12);
    expect(
      page.props.backup.runs.every(
        (run: MaintenanceWorkflowRun) => run.head_branch === "main",
      ),
    ).toBe(true);
  });
});
