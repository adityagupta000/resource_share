/** @jest-environment node */

import { NextRequest } from "next/server";

const mockRequireAuth = jest.fn();
const mockTransaction = jest.fn();
const mockWithRateLimit = jest.fn();
const mockWithAuthenticatedRateLimit = jest.fn();

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

jest.mock("@/lib/database/client", () => ({
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));

jest.mock("@/lib/api-utils", () => ({
  withRateLimit: (...args: unknown[]) => mockWithRateLimit(...args),
  withAuthenticatedRateLimit: (...args: unknown[]) =>
    mockWithAuthenticatedRateLimit(...args),
}));

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));

jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
}));

jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { LOST_ITEMS: "lost_items", CLAIMS: "claims" },
}));

function request(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/claims", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function decisionRequest(action: "approve" | "reject"): NextRequest {
  return new NextRequest("http://localhost/api/claims/00000000-0000-4000-8000-000000000004", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
}

describe("transactional claims API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000001",
      email: "claimant@example.test",
    });
    mockWithRateLimit.mockResolvedValue({ success: true });
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: "00000000-0000-4000-8000-000000000001",
    });
  });

  it("rejects missing fields before opening a transaction", async () => {
    const { POST } = await import("@/app/api/claims/route");
    const response = await POST(request({ item_id: "item-1" }));
    expect(response.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockWithAuthenticatedRateLimit).not.toHaveBeenCalled();
  });

  it("rejects malformed IDs, short descriptions, and oversized claims before rate limiting or SQL", async () => {
    const { POST } = await import("@/app/api/claims/route");
    const malformedId = await POST(
      request({
        item_id: "not-a-uuid",
        claim_description: "A valid enough description",
      }),
    );
    const shortDescription = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "too short",
      }),
    );
    const oversizedDescription = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "x".repeat(1001),
      }),
    );

    expect([malformedId.status, shortDescription.status, oversizedDescription.status])
      .toEqual([400, 400, 400]);
    expect(mockWithAuthenticatedRateLimit).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects claiming an owned item", async () => {
    mockTransaction.mockImplementation(async (callback) =>
      callback({
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [{ user_id: "00000000-0000-4000-8000-000000000001" }],
          }),
      }),
    );
    const { POST } = await import("@/app/api/claims/route");
    const response = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "blue backpack",
      }),
    );
    expect(response.status).toBe(403);
  });

  it("creates one claim and opening message in the transaction", async () => {
    const clientQuery = jest
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: "00000000-0000-4000-8000-000000000003",
            status: "lost",
            expires_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id: "claim-1", claim_status: "pending" }],
      })
      .mockResolvedValueOnce({ rows: [{ id: "message-1" }] });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: clientQuery }),
    );

    const { POST } = await import("@/app/api/claims/route");
    const response = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "blue backpack",
      }),
    );
    expect(response.status).toBe(201);
    expect(clientQuery).toHaveBeenCalledTimes(4);
  });

  it("returns an identical retry as 200", async () => {
    const clientQuery = jest
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: "00000000-0000-4000-8000-000000000003",
            status: "lost",
            expires_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "claim-1", claim_description: "blue backpack" }],
      });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: clientQuery }),
    );

    const { POST } = await import("@/app/api/claims/route");
    const response = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "blue backpack",
      }),
    );
    expect(response.status).toBe(200);
  });

  it("rejects new claims for an already claimed item", async () => {
    const clientQuery = jest
      .fn()
      .mockResolvedValueOnce({
        rows: [{ user_id: "00000000-0000-4000-8000-000000000003", status: "claimed" }],
      })
      .mockResolvedValueOnce({ rows: [] });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: clientQuery }),
    );

    const { POST } = await import("@/app/api/claims/route");
    const response = await POST(
      request({
        item_id: "00000000-0000-4000-8000-000000000002",
        claim_description: "blue backpack",
      }),
    );

    expect(response.status).toBe(409);
    expect(clientQuery).toHaveBeenCalledTimes(2);
  });

  it("returns an identical decision retry without writing another notification", async () => {
    const approvedClaim = {
      id: "claim-1",
      item_id: "item-1",
      claimer_id: "claimant-1",
      claim_status: "approved",
    };
    const clientQuery = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ item_id: "item-1" }] })
      .mockResolvedValueOnce({
        rows: [{
          id: "item-1",
          user_id: "00000000-0000-4000-8000-000000000001",
          status: "claimed",
          expired: false,
        }],
      })
      .mockResolvedValueOnce({ rows: [approvedClaim] });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: clientQuery }),
    );

    const { PATCH } = await import("@/app/api/claims/[id]/route");
    const response = await PATCH(decisionRequest("approve"), {
      params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }),
    });

    expect(response.status).toBe(200);
    expect(clientQuery).toHaveBeenCalledTimes(3);
    await expect(response.json()).resolves.toMatchObject(approvedClaim);
  });

  it("rejects invalid decision bodies and claim IDs before authentication or SQL", async () => {
    const { PATCH } = await import("@/app/api/claims/[id]/route");
    const invalidBody = await PATCH(
      new NextRequest("http://localhost/api/claims/00000000-0000-4000-8000-000000000004", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approved" }),
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }) },
    );
    const invalidId = await PATCH(decisionRequest("approve"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect([invalidBody.status, invalidId.status]).toEqual([400, 400]);
    expect(mockRequireAuth).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("does not change an expired item's pending claim", async () => {
    const clientQuery = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ item_id: "item-1" }] })
      .mockResolvedValueOnce({
        rows: [{
          id: "item-1",
          user_id: "00000000-0000-4000-8000-000000000001",
          status: "lost",
          expired: true,
        }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: "claim-1", item_id: "item-1", claim_status: "pending" }],
      });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: clientQuery }),
    );

    const { PATCH } = await import("@/app/api/claims/[id]/route");
    const response = await PATCH(decisionRequest("reject"), {
      params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }),
    });

    expect(response.status).toBe(409);
    expect(clientQuery).toHaveBeenCalledTimes(3);
  });

  it("rejects invalid decision bodies and claim IDs before authentication or SQL", async () => {
    const { PATCH } = await import("@/app/api/claims/[id]/route");
    const invalidBody = await PATCH(
      new NextRequest("http://localhost/api/claims/00000000-0000-4000-8000-000000000004", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approved" }),
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000004" }) },
    );
    const invalidId = await PATCH(decisionRequest("approve"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });

    expect([invalidBody.status, invalidId.status]).toEqual([400, 400]);
    expect(mockWithAuthenticatedRateLimit).not.toHaveBeenCalled();
    expect(mockRequireAuth).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
