/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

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
  withAuth: (...args: unknown[]) => mockWithAuth(...(args as [
    (userId: string, request: NextRequest) => Promise<Response>,
    NextRequest,
  ])),
  withAccountRateLimit: jest.fn(async () => ({ success: true })),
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
import { withAccountRateLimit } from "@/lib/api-utils";

const resourceId = "00000000-0000-4000-8000-000000000002";
const ratingId = "00000000-0000-4000-8000-000000000003";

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

  it("does not query or write when the shared rating limit is reached", async () => {
    jest.mocked(withAccountRateLimit).mockResolvedValueOnce({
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
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns 409 for an existing user/resource rating", async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: resourceId }] })
      .mockResolvedValueOnce({ rows: [{ id: ratingId }] });

    const response = await createRating(
      request("POST", { rating: 4, comment: "Good notes" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(409);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it("rejects a malformed rating ID before updating", async () => {
    const response = await updateRating(
      request("PATCH", { rating: 4, ratingId: "not-a-uuid" }),
      { params: Promise.resolve({ id: resourceId }) },
    );

    expect(response.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("updates only the owner's rating and reads the trigger-maintained aggregate", async () => {
    mockQuery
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
    expect(mockQuery).toHaveBeenCalledTimes(2);
    const updateSql = mockQuery.mock.calls[0][0] as string;
    expect(updateSql).toContain("WHERE id = $3 AND user_id = $4 AND resource_id = $5");
    expect(updateSql).not.toContain("created_at");
    expect(mockQuery.mock.calls[1][0]).toContain("SELECT average_rating FROM resources");
  });
});
