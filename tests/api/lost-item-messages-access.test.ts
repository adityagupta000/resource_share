jest.mock("@/lib/auth/middleware", () => {
  class UnauthorizedError extends Error {}

  return {
    UnauthorizedError,
    requireAuth: jest.fn(),
  };
});

jest.mock("@/lib/database/client", () => {
  const clientQuery = jest.fn();

  return {
    query: jest.fn(),
    transaction: (callback: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      callback({ query: clientQuery }),
    clientQuery,
  };
});

const mockWithAuthenticatedRateLimit = jest.fn();

jest.mock("@/lib/api-utils", () => ({
  withAuthenticatedRateLimit: (...args: unknown[]) =>
    mockWithAuthenticatedRateLimit(...args),
}));

import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";
import type { QueryResult, QueryResultRow } from "pg";

import {
  GET,
  POST,
} from "@/app/api/lost-items/messages/route";

const mockQuery = jest.mocked(query);
const mockClientQuery = jest.requireMock("@/lib/database/client").clientQuery as jest.Mock;

const itemId = "123e4567-e89b-42d3-a456-426614174000";
const ownerId = "123e4567-e89b-42d3-a456-426614174001";
const participantId = "123e4567-e89b-42d3-a456-426614174002";
const unrelatedId = "123e4567-e89b-42d3-a456-426614174003";
const otherClaimantId = "123e4567-e89b-42d3-a456-426614174004";

function queryResult<Row extends QueryResultRow>(rows: Row[]): QueryResult<Row> {
  return {
    command: "SELECT",
    rowCount: rows.length,
    oid: 0,
    fields: [],
    rows,
  };
}

function createRequest(
  url: string,
  method = "GET",
  body?: unknown,
  csrf = true,
): NextRequest {
  const token = "synthetic-csrf-token";
  const request = new NextRequest(url, {
    method,
    headers: {
      ...(csrf ? { "x-csrf-token": token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  Object.defineProperty(request, "cookies", {
    value: {
      get: (name: string) =>
        name === "csrf_token" && csrf ? { value: token } : undefined,
    },
  });

  return request;
}

describe("lost-item message access", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: participantId,
    });
  });

  it("returns 401 for a logged-out user", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    });
    const response = await GET(
      createRequest(`http://localhost/api/lost-items/messages?itemId=${itemId}`),
    );

    expect(response.status).toBe(401);
  });

  it("preserves the before-fix disclosure as a regression assertion", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: unrelatedId,
    });
    mockQuery.mockResolvedValueOnce(
      queryResult([{ owner_id: ownerId, has_claim: false, expired: false }]),
    );

    const response = await GET(
      createRequest(`http://localhost/api/lost-items/messages?itemId=${itemId}`),
    );

    expect(response.status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("allows the owner to read the conversation", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: ownerId,
    });
    mockQuery
      .mockResolvedValueOnce(
        queryResult([{ owner_id: ownerId, has_claim: false, expired: false }]),
      )
      .mockResolvedValueOnce(
        queryResult([{ id: "message-1", sender_id: participantId }]),
      );

    const response = await GET(
      createRequest(`http://localhost/api/lost-items/messages?itemId=${itemId}`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      messages: [{ id: "message-1", sender_id: participantId }],
    });
  });

  it("allows an established participant and scopes the query to their conversation", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: participantId,
    });
    mockQuery
      .mockResolvedValueOnce(
        queryResult([{ owner_id: ownerId, has_claim: true, expired: false }]),
      )
      .mockResolvedValueOnce(
        queryResult([{ id: "message-1", sender_id: ownerId }]),
      );

    const response = await GET(
      createRequest(`http://localhost/api/lost-items/messages?itemId=${itemId}`),
    );

    expect(response.status).toBe(200);
    expect(mockQuery.mock.calls[1][0]).toContain("im.sender_id = $2");
    expect(mockQuery.mock.calls[1][1]).toEqual([itemId, participantId]);
  });

  it("rejects a participant from another claim thread when starting a message", async () => {
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ user_id: ownerId, status: "lost", expired: false }],
    });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: otherClaimantId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(404);
    expect(mockClientQuery).toHaveBeenCalledTimes(1);
  });

  it("creates a message for an owner-claimer pair with valid CSRF", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: ownerId,
    });
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ user_id: ownerId, status: "lost", expired: false }],
      })
      .mockResolvedValueOnce({
        rows: [{ claim_status: "pending", conversation_opened_at: null }],
      })
      .mockResolvedValueOnce({ rows: [{ id: "message-2" }] })
      .mockResolvedValueOnce({
        rows: [{ id: "message-2", sender_id: ownerId, name: "Poster" }],
      });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(201);
    expect(mockClientQuery).toHaveBeenCalledTimes(4);
  });

  it("does not allow a requester to message before the poster's first reply", async () => {
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ user_id: ownerId, status: "lost", expired: false }],
      })
      .mockResolvedValueOnce({
        rows: [{ claim_status: "pending", conversation_opened_at: null }],
      });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: "Wait for the item poster to reply before messaging",
    });
    expect(mockClientQuery).toHaveBeenCalledTimes(2);
  });

  it("does not treat approval alone as opening the winner's conversation", async () => {
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ user_id: ownerId, status: "claimed", expired: false }],
      })
      .mockResolvedValueOnce({
        rows: [{ claim_status: "approved", conversation_opened_at: null }],
      });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(409);
    expect(mockClientQuery).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["invalid item ID", { itemId: "not-a-uuid", receiverId: ownerId, messageText: "hello" }],
    ["missing receiver", { itemId, messageText: "hello" }],
    ["blank text", { itemId, receiverId: ownerId, messageText: "   " }],
    ["oversized text", { itemId, receiverId: ownerId, messageText: "x".repeat(2001) }],
  ])("returns 400 for %s before authentication or SQL", async (_label, body) => {
    const response = await POST(
      createRequest("http://localhost/api/lost-items/messages", "POST", body),
    );

    expect(response.status).toBe(400);
    expect(mockWithAuthenticatedRateLimit).not.toHaveBeenCalled();
    expect(mockClientQuery).not.toHaveBeenCalled();
  });

  it("rejects new messages from a rejected claimant", async () => {
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ user_id: ownerId, status: "claimed", expired: false }],
      })
      .mockResolvedValueOnce({ rows: [{ claim_status: "rejected" }] });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(409);
    expect(mockClientQuery).toHaveBeenCalledTimes(2);
  });

  it("rejects expired conversations before inserting messages", async () => {
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ user_id: ownerId, status: "lost", expired: true }],
    });

    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
      ),
    );

    expect(response.status).toBe(409);
    expect(mockClientQuery).toHaveBeenCalledTimes(1);
  });

  it("rejects a mutation with missing CSRF", async () => {
    const response = await POST(
      createRequest(
        "http://localhost/api/lost-items/messages",
        "POST",
        { itemId, receiverId: ownerId, messageText: "hello" },
        false,
      ),
    );

    expect(response.status).toBe(403);
    expect(mockWithAuthenticatedRateLimit).not.toHaveBeenCalled();
  });
});
