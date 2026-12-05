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

const resourceId = "00000000-0000-4000-8000-000000000002";

function request(): NextRequest {
  return new NextRequest(
    `http://localhost/api/resources/${resourceId}/view`,
    { method: "POST" },
  );
}

describe("resource view API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("atomically increments and returns the view count", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ views: 8 }] });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ views: 8 });
    expect(mockQuery).toHaveBeenCalledWith(
      `UPDATE public.resources
           SET views = COALESCE(views, 0) + 1
           WHERE id = $1
           RETURNING views`,
      [resourceId],
    );
  });

  it("does not increment when the resource was not found", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });

    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed resource IDs without querying", async () => {
    const response = await recordResourceView(request(), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect(response.status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
