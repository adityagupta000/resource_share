/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

const mockWithAuthenticatedRateLimit = jest.fn();
const mockQuery = jest.fn();
const mockExecuteAdminUserAction = jest.fn();
const mockVerifyStaffActionPassword = jest.fn();
const operatorId = "00000000-0000-4000-8000-000000000011";
const targetId = "00000000-0000-4000-8000-000000000012";
let operatorRole: "admin" | "moderator" | "student" = "admin";

jest.mock("@/lib/api-utils", () => ({
  withAuthenticatedRateLimit: (...args: unknown[]) =>
    mockWithAuthenticatedRateLimit(...args),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  executeAdminUserAction: (...args: unknown[]) =>
    mockExecuteAdminUserAction(...args),
}));
jest.mock("@/lib/security/staff-action-password", () => ({
  verifyStaffActionPassword: (...args: unknown[]) =>
    mockVerifyStaffActionPassword(...args),
}));

import { PUT } from "@/app/api/admin/users/[id]/route";

function request(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/admin/users/${targetId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PUT /api/admin/users/[id]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    operatorRole = "admin";
    mockWithAuthenticatedRateLimit.mockResolvedValue({
      success: true,
      userId: operatorId,
    });
    mockQuery.mockImplementation(async () => ({
      rows: [{ role: operatorRole, is_suspended: false }],
    }));
    mockExecuteAdminUserAction.mockResolvedValue({
      result_code: "updated",
      account_role: "moderator",
      is_suspended: false,
    });
    mockVerifyStaffActionPassword.mockResolvedValue({ ok: true });
  });

  it("allows an admin to change a role through the privileged action function", async () => {
    const response = await PUT(
      request({
        role: "moderator",
        reason: "Assigning moderation duties",
        actionPassword: "separate-action-password",
      }),
      {
      params: Promise.resolve({ id: targetId }),
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      unchanged: false,
      data: { id: targetId, role: "moderator", is_suspended: false },
    });
    expect(mockExecuteAdminUserAction).toHaveBeenCalledWith(
      operatorId,
      targetId,
      {
        action: "change_role",
        role: "moderator",
        reason: "Assigning moderation duties",
      },
    );
  });

  it("allows an admin to suspend and restore access with a reason", async () => {
    mockExecuteAdminUserAction
      .mockResolvedValueOnce({
        result_code: "updated",
        account_role: "student",
        is_suspended: true,
      })
      .mockResolvedValueOnce({
        result_code: "updated",
        account_role: "student",
        is_suspended: false,
      });

    const suspended = await PUT(
      request({
        action: "suspend",
        reason: "Repeated policy violations",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: targetId }) },
    );
    const restored = await PUT(
      request({
        action: "restore",
        reason: "Appeal reviewed and approved",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: targetId }) },
    );

    expect(suspended.status).toBe(200);
    expect(restored.status).toBe(200);
    expect(mockExecuteAdminUserAction).toHaveBeenNthCalledWith(
      1,
      operatorId,
      targetId,
      { action: "suspend", reason: "Repeated policy violations" },
    );
    expect(mockExecuteAdminUserAction).toHaveBeenNthCalledWith(
      2,
      operatorId,
      targetId,
      { action: "restore", reason: "Appeal reviewed and approved" },
    );
  });

  it.each(["student", "moderator"] as const)(
    "denies a %s even when it calls the endpoint directly",
    async (role) => {
      operatorRole = role;

      const response = await PUT(
        request({
          role: "admin",
          reason: "Grant administrator access",
          actionPassword: "separate-action-password",
        }),
        {
        params: Promise.resolve({ id: targetId }),
        },
      );

      expect(response.status).toBe(403);
      expect(mockExecuteAdminUserAction).not.toHaveBeenCalled();
    },
  );

  it("rejects missing reasons, unsupported roles, and extra fields before invoking the privileged function", async () => {
    for (const body of [
      { role: "owner" },
      { role: "admin", reason: "Grant admin", email: "attacker@example.test" },
      { role: "admin" },
      { action: "suspend", reason: "   " },
    ]) {
      const response = await PUT(request(body), {
        params: Promise.resolve({ id: targetId }),
      });
      expect(response.status).toBe(400);
    }

    expect(mockExecuteAdminUserAction).not.toHaveBeenCalled();
  });

  it("returns the standard throttle response before opening a transaction", async () => {
    mockWithAuthenticatedRateLimit.mockResolvedValueOnce({
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers: { "Retry-After": "30" } },
      ),
    });

    const response = await PUT(
      request({
        role: "moderator",
        reason: "Assigning moderation duties",
        actionPassword: "separate-action-password",
      }),
      {
      params: Promise.resolve({ id: targetId }),
      },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(mockExecuteAdminUserAction).not.toHaveBeenCalled();
  });

  it("maps last-admin and self-action decisions from the database function", async () => {
    mockExecuteAdminUserAction
      .mockResolvedValueOnce({
        result_code: "last_admin",
        account_role: "admin",
        is_suspended: false,
      })
      .mockResolvedValueOnce({
        result_code: "self_action",
        account_role: "admin",
        is_suspended: false,
      });

    const lastAdmin = await PUT(
      request({
        role: "moderator",
        reason: "Change admin assignment",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: targetId }) },
    );
    const selfAction = await PUT(
      request({
        action: "suspend",
        reason: "Temporary suspension",
        actionPassword: "separate-action-password",
      }),
      { params: Promise.resolve({ id: targetId }) },
    );

    expect(lastAdmin.status).toBe(409);
    expect(selfAction.status).toBe(409);
  });
});
