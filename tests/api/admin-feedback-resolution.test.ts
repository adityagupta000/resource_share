/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

const mockTransaction = jest.fn();
const mockWithAdminAuth = jest.fn();
const mockWithAccountRateLimit = jest.fn();
const mockLogSecurityEvent = jest.fn();
const mockClientQuery = jest.fn();
const mockVerifyStaffActionPassword = jest.fn();
const feedbackId = "00000000-0000-4000-8000-000000000010";
const operatorId = "00000000-0000-4000-8000-000000000011";
let mockStatus: "open" | "in-progress" | "resolved" | "closed" = "open";
let mockFeedbackExists = true;
let mockCallerRole: "admin" | "moderator" | "student" = "admin";

jest.mock("@/lib/api-utils", () => ({
  withAdminAuth: (...args: unknown[]) => mockWithAdminAuth(...args),
  withAccountRateLimit: (...args: unknown[]) =>
    mockWithAccountRateLimit(...args),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  transaction: (...args: unknown[]) => mockTransaction(...args),
}));
jest.mock("@/lib/security/staff-action-password", () => ({
  verifyStaffActionPassword: (...args: unknown[]) =>
    mockVerifyStaffActionPassword(...args),
}));
jest.mock("next/cache", () => ({ revalidateTag: jest.fn() }));
jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: { FEEDBACK: "feedback" },
}));
jest.mock("@/lib/security/audit-log", () => ({
  SecurityEventType: { ADMIN_ACTION: "admin_action" },
  SecuritySeverity: { LOW: "low" },
  logSecurityEvent: (...args: unknown[]) => mockLogSecurityEvent(...args),
}));

import { PUT } from "@/app/api/admin/feedback/[id]/route";

function request(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/admin/feedback/${feedbackId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PUT /api/admin/feedback/[id]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStatus = "open";
    mockFeedbackExists = true;
    mockCallerRole = "admin";
    mockWithAdminAuth.mockImplementation(
      async (handler, apiRequest) =>
        mockCallerRole === "student"
          ? NextResponse.json({ error: "Forbidden" }, { status: 403 })
          : handler(operatorId, apiRequest),
    );
    mockWithAccountRateLimit.mockResolvedValue({ success: true });
    mockVerifyStaffActionPassword.mockResolvedValue({ ok: true });
    mockLogSecurityEvent.mockResolvedValue(undefined);
    mockClientQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("FOR UPDATE")) {
        return {
          rows: mockFeedbackExists
            ? [{ id: feedbackId, status: mockStatus, resolved_at: null }]
            : [],
        };
      }
      if (sql.includes("UPDATE public.feedback")) {
        mockStatus = "resolved";
        return {
          rows: [
            {
              id: feedbackId,
              status: "resolved",
              resolved_at: new Date("2026-12-03T12:00:00.000Z"),
            },
          ],
        };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    });
    mockTransaction.mockImplementation(async (callback) =>
      callback({ query: mockClientQuery }),
    );
  });

  it.each([
    ["admin", "open"],
    ["moderator", "in-progress"],
  ] as const)(
    "%s resolves %s feedback without changing its author or content and records the operator",
    async (role, initialStatus) => {
      mockCallerRole = role;
      mockStatus = initialStatus;

      const response = await PUT(
        request({
          status: "resolved",
          actionPassword: "separate-action-password",
        }),
        {
        params: Promise.resolve({ id: feedbackId }),
        },
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        success: true,
        unchanged: false,
        data: { id: feedbackId, status: "resolved" },
      });
      expect(mockClientQuery).toHaveBeenCalledTimes(2);
      expect(mockVerifyStaffActionPassword).toHaveBeenCalledWith(
        operatorId,
        "separate-action-password",
        ["admin", "moderator"],
        expect.objectContaining({ query: mockClientQuery }),
      );
      expect(mockTransaction.mock.invocationCallOrder[0]).toBeLessThan(
        mockVerifyStaffActionPassword.mock.invocationCallOrder[0],
      );
      const updateSql = String(mockClientQuery.mock.calls[1][0]);
      expect(updateSql).toContain(
        "SET status = 'resolved', resolved_at = NOW()",
      );
      expect(updateSql).not.toMatch(/\b(subject|description|user_id)\s*=/);
      expect(mockLogSecurityEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "admin_action",
          userId: operatorId,
          metadata: expect.objectContaining({
            action: "feedback_resolved",
            feedbackId,
            previousStatus: initialStatus,
          }),
        }),
      );
      expect(mockLogSecurityEvent).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects a student before opening a transaction", async () => {
    mockCallerRole = "student";

    const response = await PUT(
      request({
        status: "resolved",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: feedbackId }) },
    );

    expect(response.status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects a request for a status other than resolved", async () => {
    const response = await PUT(request({ status: "closed" }), {
      params: Promise.resolve({ id: feedbackId }),
    });

    expect(response.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects resolving feedback that is already closed", async () => {
    mockStatus = "closed";

    const response = await PUT(
      request({
        status: "resolved",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: feedbackId }) },
    );

    expect(response.status).toBe(409);
    expect(mockClientQuery).toHaveBeenCalledTimes(1);
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("treats a repeated resolution as an idempotent no-op", async () => {
    mockStatus = "resolved";

    const response = await PUT(
      request({
        status: "resolved",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: feedbackId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      unchanged: true,
      data: { id: feedbackId, status: "resolved" },
    });
    expect(mockClientQuery).toHaveBeenCalledTimes(1);
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("does not query or update feedback after action-password rejection", async () => {
    mockVerifyStaffActionPassword.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json(
        { error: "The action password is incorrect." },
        { status: 403 },
      ),
    });

    const response = await PUT(
      request({
        status: "resolved",
        actionPassword: "incorrect-password",
      }),
      { params: Promise.resolve({ id: feedbackId }) },
    );

    expect(response.status).toBe(403);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockClientQuery).not.toHaveBeenCalled();
    expect(mockVerifyStaffActionPassword).toHaveBeenCalledWith(
      operatorId,
      "incorrect-password",
      ["admin", "moderator"],
      expect.objectContaining({ query: mockClientQuery }),
    );
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });
});
