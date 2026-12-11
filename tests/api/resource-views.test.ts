/** @jest-environment node */

import { NextRequest } from "next/server";

const mockQuery = jest.fn();
const mockWithAuth = jest.fn(
  async (
    handler: (userId: string, request: NextRequest) => Promise<Response>,
    request: NextRequest,
  ) => handler("00000000-0000-4000-8000-000000000001", request),
);

jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock("@/lib/api-utils", () => ({
  withAuth: (...args: unknown[]) =>
    mockWithAuth(
      ...(args as [
        (userId: string, request: NextRequest) => Promise<Response>,
        NextRequest,
      ]),
    ),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));

import { POST as recordResourceView } from "@/app/api/resources/[id]/view/route";
import { digestAuthToken } from "@/lib/auth/self-hosted";

const resourceId = "00000000-0000-4000-8000-000000000002";

function request(): NextRequest {
  return new NextRequest(
    `http://localhost/api/resources/${resourceId}/view`,
    {
      method: "POST",
      headers: { cookie: "campusconnect_session=test-session-token" },
    },
  );
}

describe("resource view API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("increments once for the authenticated session and returns the count", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ resource_found: true, session_found: true, views: 8 }],
    });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ views: 8 });
    const [sql, parameters] = mockQuery.mock.calls[0];
    expect(sql).toContain("INSERT INTO public.resource_view_sessions");
    expect(sql).toContain(
      "ON CONFLICT (resource_id, session_id) DO NOTHING",
    );
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("FOR KEY SHARE");
    expect(parameters).toEqual([
      resourceId,
      digestAuthToken("test-session-token"),
      "00000000-0000-4000-8000-000000000001",
    ]);
  });

  it("returns the unchanged count when the session already recorded the resource", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ resource_found: true, session_found: true, views: 8 }],
    });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ views: 8 });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("does not increment when the resource was not found", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ resource_found: false, session_found: true, views: null }],
    });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("rejects when the authenticated session is no longer active", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ resource_found: true, session_found: false, views: 7 }],
    });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(401);
  });

  it("rejects malformed resource IDs without querying", async () => {
    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect(response.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
