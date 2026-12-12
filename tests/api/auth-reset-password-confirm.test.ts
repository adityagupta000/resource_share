/** @jest-environment node */

import { NextRequest } from "next/server";
import {
  resetPassword,
  StaffActionPasswordReuseError,
} from "@/lib/auth/self-hosted";
import { POST } from "@/app/api/auth/reset-password/confirm/route";

jest.mock("@/lib/auth/self-hosted", () => ({
  resetPassword: jest.fn(),
  StaffActionPasswordReuseError: class StaffActionPasswordReuseError extends Error {
    constructor() {
      super("Login password must differ from the staff action password.");
      this.name = "StaffActionPasswordReuseError";
    }
  },
}));
jest.mock("@/lib/email/service", () => ({
  getCanonicalAppUrl: () => "http://localhost:3000",
}));
jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { EMAIL_VERIFICATION: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
}));

const resetPasswordMock = jest.mocked(resetPassword);

function resetRequest(): NextRequest {
  return new NextRequest(
    "http://localhost/api/auth/reset-password/confirm",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: "a".repeat(64),
        password: "Reusable-Action-123!",
      }),
    },
  );
}

describe("POST /api/auth/reset-password/confirm", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns a field validation error when the new password matches the staff action password", async () => {
    resetPasswordMock.mockRejectedValueOnce(
      new StaffActionPasswordReuseError(),
    );

    const response = await POST(resetRequest());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      fieldErrors: {
        password:
          "Login password must differ from the staff action password.",
      },
    });
  });

  it("returns 413 without resetting the password for an oversized body", async () => {
    const response = await POST(
      new NextRequest(
        "http://localhost/api/auth/reset-password/confirm",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": String(64 * 1024 + 1),
          },
          body: '{"token":"synthetic-reset-token"}',
        },
      ),
    );

    expect(response.status).toBe(413);
    expect(resetPasswordMock).not.toHaveBeenCalled();
  });
});
