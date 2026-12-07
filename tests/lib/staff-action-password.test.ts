/** @jest-environment node */

import { NextResponse } from "next/server";

const mockRateLimit = jest.fn();
const mockQuery = jest.fn();
const mockVerifyPassword = jest.fn();

jest.mock("@/lib/api-utils", () => ({
  withAccountRateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));
jest.mock("@/lib/database/client", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock("@/lib/auth/self-hosted", () => ({
  verifyPassword: (...args: unknown[]) => mockVerifyPassword(...args),
}));

import { verifyStaffActionPassword } from "@/lib/security/staff-action-password";

describe("staff action-password verification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRateLimit.mockResolvedValue({ success: true });
    mockQuery.mockResolvedValue({
      rows: [
        {
          role: "admin",
          is_suspended: false,
          password_hash: "argon2id-hash",
        },
      ],
    });
    mockVerifyPassword.mockResolvedValue(true);
  });

  it("verifies the acting staff account's own hash under the action limit", async () => {
    await expect(
      verifyStaffActionPassword(
        "actor-id",
        "correct-action-password",
        ["admin", "moderator"],
      ),
    ).resolves.toEqual({ ok: true });

    expect(mockRateLimit).toHaveBeenCalledWith(
      "actor-id",
      "staff-action-password",
      5,
    );
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("auth.staff_action_credentials"),
      ["actor-id"],
    );
    expect(mockVerifyPassword).toHaveBeenCalledWith(
      "correct-action-password",
      "argon2id-hash",
    );
  });

  it("fails closed when the staff account has not enrolled", async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ role: "admin", is_suspended: false, password_hash: null }],
    });

    const result = await verifyStaffActionPassword(
      "actor-id",
      undefined,
      ["admin"],
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(428);
      expect(await result.response.json()).toMatchObject({
        error: expect.stringContaining("has not been configured"),
      });
    }
    expect(mockVerifyPassword).not.toHaveBeenCalled();
  });

  it("rejects a missing or incorrect password before a handler can mutate", async () => {
    const missing = await verifyStaffActionPassword(
      "actor-id",
      undefined,
      ["admin"],
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.response.status).toBe(400);

    mockVerifyPassword.mockResolvedValueOnce(false);
    const incorrect = await verifyStaffActionPassword(
      "actor-id",
      "wrong-password",
      ["admin"],
    );
    expect(incorrect.ok).toBe(false);
    if (!incorrect.ok) expect(incorrect.response.status).toBe(403);
  });

  it.each([
    ["moderator", false, ["admin"]],
    ["admin", true, ["admin", "moderator"]],
  ] as const)(
    "denies an unauthorized role or suspended actor",
    async (role, is_suspended, allowedRoles) => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ role, is_suspended, password_hash: "argon2id-hash" }],
      });

      const result = await verifyStaffActionPassword(
        "actor-id",
        "correct-action-password",
        allowedRoles,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(403);
      expect(mockVerifyPassword).not.toHaveBeenCalled();
    },
  );

  it("returns the existing account rate-limit response before reading a credential", async () => {
    mockRateLimit.mockResolvedValueOnce({
      success: false,
      response: NextResponse.json({ error: "Rate limited" }, { status: 429 }),
    });

    const result = await verifyStaffActionPassword(
      "actor-id",
      "candidate-password",
      ["admin"],
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(429);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockVerifyPassword).not.toHaveBeenCalled();
  });
});
