/** @jest-environment node */

import { NextRequest, NextResponse } from "next/server";

const mockRateLimit = jest.fn();
const mockQuery = jest.fn();
const mockExecuteAction = jest.fn();
const actorId = "00000000-0000-4000-8000-000000000011";
const targetId = "00000000-0000-4000-8000-000000000012";
let actorRole: "admin" | "moderator" | "student" = "admin";

jest.mock("@/lib/api-utils", () => ({
  withAuthenticatedRateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  executeAdminUserAction: (...args: unknown[]) =>
    mockExecuteAction(...args),
}));

import { PUT } from "@/app/api/admin/users/[id]/route";

function request(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/admin/users/${targetId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function put(body: unknown) {
  return PUT(request(body), {
    params: Promise.resolve({ id: targetId }),
  });
}

describe("PUT /api/admin/users/[id]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    actorRole = "admin";
    mockRateLimit.mockResolvedValue({ success: true, userId: actorId });
    mockQuery.mockImplementation(async () => ({
      rows: [{ role: actorRole, is_suspended: false }],
    }));
    mockExecuteAction.mockResolvedValue({
      result_code: "updated",
      account_role: "moderator",
      is_suspended: false,
    });
  });

  it("allows an admin to change a role through the database action boundary", async () => {
    const response = await put({
      role: "moderator",
      reason: "Assigning moderation duties",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: { id: targetId, role: "moderator" },
    });
    expect(mockExecuteAction).toHaveBeenCalledWith(actorId, targetId, {
      action: "change_role",
      role: "moderator",
      reason: "Assigning moderation duties",
    });
  });

  it.each(["student", "moderator"] as const)(
    "denies a %s attempting direct endpoint access",
    async (role) => {
      actorRole = role;
      const response = await put({
        role: "admin",
        reason: "Attempted privilege escalation",
      });

      expect(response.status).toBe(403);
      expect(mockExecuteAction).not.toHaveBeenCalled();
    },
  );

  it("rejects missing reasons, invalid roles, and unknown fields", async () => {
    for (const body of [
      { role: "admin" },
      { role: "owner", reason: "Unsupported role" },
      { action: "suspend", reason: "   " },
      {
        role: "admin",
        reason: "Grant admin",
        actorId: "00000000-0000-4000-8000-000000000099",
      },
    ]) {
      expect((await put(body)).status).toBe(400);
    }

    expect(mockExecuteAction).not.toHaveBeenCalled();
  });

  it("supports reversible suspension and restoration with required reasons", async () => {
    mockExecuteAction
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

    expect(
      (
        await put({
          action: "suspend",
          reason: "Temporary access review",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await put({
          action: "restore",
          reason: "Review completed",
        })
      ).status,
    ).toBe(200);

    expect(mockExecuteAction).toHaveBeenNthCalledWith(1, actorId, targetId, {
      action: "suspend",
      reason: "Temporary access review",
    });
    expect(mockExecuteAction).toHaveBeenNthCalledWith(2, actorId, targetId, {
      action: "restore",
      reason: "Review completed",
    });
  });

  it("returns the throttle response before any database action", async () => {
    mockRateLimit.mockResolvedValueOnce({
      success: false,
      response: NextResponse.json({ error: "Rate limited" }, { status: 429 }),
    });
    const response = await put({
      action: "suspend",
      reason: "Temporary review",
    });

    expect(response.status).toBe(429);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockExecuteAction).not.toHaveBeenCalled();
  });

  it("maps last-admin and self-action decisions to conflicts", async () => {
    mockExecuteAction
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

    expect(
      (
        await put({ role: "moderator", reason: "Reassigning duties" })
      ).status,
    ).toBe(409);
    expect(
      (
        await put({ action: "suspend", reason: "Review" })
      ).status,
    ).toBe(409);
  });
});
