/** @jest-environment node */

import { NextRequest } from "next/server";
import { getDashboardProfile, getUser } from "@/lib/auth/server";
import {
  getMaintenanceTimeline,
  getPreviewMaintenanceTimelineData,
} from "@/lib/maintenance-history";
import { GET } from "@/app/api/admin/maintenance-timeline/route";

jest.mock("@/lib/auth/server", () => ({
  getDashboardProfile: jest.fn(),
  getUser: jest.fn(),
}));

jest.mock("@/lib/maintenance-history", () => ({
  getMaintenanceTimeline: jest.fn(),
  getPreviewMaintenanceTimelineData: jest.fn(),
}));

const getUserMock = jest.mocked(getUser);
const getDashboardProfileMock = jest.mocked(getDashboardProfile);
const getMaintenanceTimelineMock = jest.mocked(getMaintenanceTimeline);
const getPreviewTimelineMock = jest.mocked(getPreviewMaintenanceTimelineData);

function request(query = "from=2026-12-01&to=2026-12-07") {
  return new NextRequest(
    `http://localhost/api/admin/maintenance-timeline?${query}`,
  );
}

describe("admin maintenance timeline endpoint", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getUserMock.mockResolvedValue({
      user: {
        id: "admin-user",
        email: "admin@example.test",
        email_confirmed_at: null,
        created_at: new Date(0),
        updated_at: new Date(0),
        last_sign_in_at: null,
        raw_user_meta_data: {},
      },
      error: null,
    });
    getDashboardProfileMock.mockResolvedValue({
      id: "admin-user",
      role: "admin",
    } as Awaited<ReturnType<typeof getDashboardProfile>>);
    getMaintenanceTimelineMock.mockResolvedValue({
      from: "2026-12-01",
      to: "2026-12-07",
      bucketSize: "daily",
      backup: {
        available: true,
        complete: true,
        coverageStart: null,
        runs: [],
      },
      cleanup: {
        available: true,
        complete: true,
        coverageStart: null,
        runs: [],
      },
    });
    getPreviewTimelineMock.mockReturnValue({
      from: "2026-12-01",
      to: "2026-12-07",
      bucketSize: "daily",
      backup: {
        available: true,
        complete: true,
        coverageStart: null,
        runs: [],
      },
      cleanup: {
        available: true,
        complete: true,
        coverageStart: null,
        runs: [],
      },
    });
  });

  it("requires a live signed-in admin before fetching GitHub data", async () => {
    getDashboardProfileMock.mockResolvedValue({
      id: "student-user",
      role: "student",
    } as Awaited<ReturnType<typeof getDashboardProfile>>);

    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(getMaintenanceTimelineMock).not.toHaveBeenCalled();
  });

  it("rejects missing and malformed date ranges before data access", async () => {
    const missing = await GET(request("from=&to=2026-12-07"));
    const malformed = await GET(
      request("from=2026-02-30&to=2026-12-07"),
    );

    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
    expect(getMaintenanceTimelineMock).not.toHaveBeenCalled();
  });

  it("uses fictional data for Admin preview without calling the live loader", async () => {
    getUserMock.mockResolvedValue({
      user: {
        id: "preview-admin",
        email: "preview-admin@example.test",
        email_confirmed_at: null,
        created_at: new Date(0),
        updated_at: new Date(0),
        last_sign_in_at: null,
        raw_user_meta_data: {},
        isPreview: true,
        previewRole: "admin",
      },
      error: null,
    });
    const result = await GET(request());

    expect(result.status).toBe(200);
    expect(getPreviewTimelineMock).toHaveBeenCalledWith({
      from: "2026-12-01",
      to: "2026-12-07",
    });
    expect(getMaintenanceTimelineMock).not.toHaveBeenCalled();
    expect(result.headers.get("cache-control")).toBe("private, no-store");
  });

  it("loads the requested date range for a real admin", async () => {
    const result = await GET(request("from=2026-11-01&to=2026-11-30"));

    expect(result.status).toBe(200);
    expect(getMaintenanceTimelineMock).toHaveBeenCalledWith({
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(getPreviewTimelineMock).not.toHaveBeenCalled();
  });
});
