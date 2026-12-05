/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

type AccountRateLimitResult =
  | { success: true }
  | { success: false; response: NextResponse };

const mockQuery = jest.fn();
const authenticatedUserId = "00000000-0000-4000-8000-000000000001";
const mockWithAuth = jest.fn(
  async (
    handler: (userId: string, request: NextRequest) => Promise<Response>,
    request: NextRequest,
  ) => handler(authenticatedUserId, request),
);
const mockWithAccountRateLimit = jest.fn(
  async (
    _userId: string,
    _operation: string,
    _limit: number,
  ): Promise<AccountRateLimitResult> => ({ success: true }),
);

jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock("@/lib/api-utils", () => ({
  withAuth: (...args: unknown[]) => mockWithAuth(...(args as [
    (userId: string, request: NextRequest) => Promise<Response>,
    NextRequest,
  ])),
  withAccountRateLimit: (...args: [string, string, number]) =>
    mockWithAccountRateLimit(...args),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("next/cache", () => ({ revalidateTag: jest.fn() }));
jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { RESOURCES: "resources" },
}));

import {
  PATCH as updateRating,
  POST as createRating,
} from "@/app/api/resources/[id]/ratings/route";

const resourceId = "00000000-0000-4000-8000-000000000002";
const ratingId = "00000000-0000-4000-8000-000000000003";
const uploaderId = "00000000-0000-4000-8000-000000000004";

function request(method: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/resources/${resourceId}/ratings`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("resource rating APIs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects ratings outside the integer 1–5 range", async () => {
    const response = await createRating(request("POST", { rating: 5.5 }), {
      params: Promise.resolve({ id: resourceId }),
    });

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("does not query when the shared rating limit is reached", async () => {
    mockWithAccountRateLimit.mockResolvedValueOnce({
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    });

    const response = await createRating(
      request("POST", { rating: 4, comment: "Good notes" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(mockWithAccountRateLimit).toHaveBeenCalledWith(
      authenticatedUserId,
      "resource-rating",
      10,
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("applies the shared rating limit to updates", async () => {
    mockWithAccountRateLimit.mockResolvedValueOnce({
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429 },
      ),
    });

    const response = await updateRating(
      request("PATCH", {
        rating: 4,
        comment: "Updated notes",
        ratingId,
      }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(429);
    expect(mockWithAccountRateLimit).toHaveBeenCalledWith(
      authenticatedUserId,
      "resource-rating",
      10,
    );
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns 409 for an existing user/resource rating", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ uploaded_by: uploaderId }] })
      .mockResolvedValueOnce({ rows: [{ id: ratingId }] });

    const response = await createRating(
      request("POST", { rating: 4, comment: "Good notes" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(409);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("rejects a resource uploader from creating a rating", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ uploaded_by: authenticatedUserId }],
    });

    const response = await createRating(
      request("POST", { rating: 4, comment: "My own resource" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "You cannot review your own resource",
    });
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("allows rating a resource with an anonymized uploader", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ uploaded_by: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: ratingId, rating: 4 }] })
      .mockResolvedValueOnce({ rows: [{ average_rating: "4.00" }] });

    const response = await createRating(
      request("POST", { rating: 4, comment: "Helpful notes" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(200);
    const insertSql = mockQuery.mock.calls[2][0] as string;
    expect(insertSql).toContain(
      "resource.uploaded_by IS DISTINCT FROM $2",
    );
    expect(mockQuery.mock.calls[2][1]).toEqual([
      resourceId,
      authenticatedUserId,
      4,
      "Helpful notes",
    ]);
  });

  it("rejects a malformed rating ID before updating", async () => {
    const response = await updateRating(
      request("PATCH", { rating: 4, ratingId: "not-a-uuid" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("rejects a resource uploader from editing a rating", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ uploaded_by: authenticatedUserId }],
    });

    const response = await updateRating(
      request("PATCH", {
        rating: 2,
        comment: "Changed my own review",
        ratingId,
      }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(403);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("updates only the owner's rating and reads the trigger-maintained aggregate", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ uploaded_by: uploaderId }] })
      .mockResolvedValueOnce({
        rows: [{ id: ratingId, resource_id: resourceId, rating: 5 }],
      })
      .mockResolvedValueOnce({ rows: [{ average_rating: "4.50" }] });

    const response = await updateRating(
      request("PATCH", {
        rating: 5,
        comment: "Updated review",
        ratingId,
      }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(3);
    const resourceCheckSql = mockQuery.mock.calls[0][0] as string;
    expect(resourceCheckSql).toContain("SELECT uploaded_by");
    const updateStatement = mockQuery.mock.calls[1][0] as string;
    expect(updateStatement).toContain(
      "resource.uploaded_by IS DISTINCT FROM $4",
    );
    expect(updateStatement).toContain(
      "current_rating.user_id = $4",
    );
    expect(updateStatement).not.toContain("created_at");
    expect(mockQuery.mock.calls[2][0]).toContain(
      "SELECT average_rating FROM public.resources",
    );
  });
});
