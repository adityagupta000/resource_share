/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/change-password/route";
import {
  changePassword,
  StaffActionPasswordReuseError,
} from "@/lib/auth/self-hosted";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";

jest.mock("@/lib/auth/self-hosted", () => ({
  changePassword: jest.fn(),
  StaffActionPasswordReuseError: class StaffActionPasswordReuseError extends Error {
    constructor() {
      super("Login password must differ from the staff action password.");
      this.name = "StaffActionPasswordReuseError";
    }
  },
}));

jest.mock("@/lib/api-utils", () => ({
  withAuthenticatedRateLimit: jest.fn(),
}));

const changePasswordMock = jest.mocked(changePassword);
const authenticatedRateLimitMock = jest.mocked(withAuthenticatedRateLimit);

function changeRequest(
  body: Record<string, unknown> = {
    current_password: "Current-Strong-123!",
    new_password: "New-Strong-456!",
  },
  csrfHeaderToken = "synthetic-csrf-token",
  csrfCookieToken = "synthetic-csrf-token",
) {
  return new NextRequest("http://localhost/api/auth/change-password", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `csrf_token=${csrfCookieToken}`,
      "x-csrf-token": csrfHeaderToken,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/change-password", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    authenticatedRateLimitMock.mockResolvedValue({
      success: true,
      userId: "user-a",
    });
    changePasswordMock.mockResolvedValue();
  });

  it("requires a matching CSRF cookie and header", async () => {
    const response = await POST(
      changeRequest(undefined, "another-token", "synthetic-csrf-token"),
    );

    expect(response.status).toBe(403);
    expect(changePasswordMock).not.toHaveBeenCalled();
    expect(authenticatedRateLimitMock).not.toHaveBeenCalled();
  });

  it("rejects a weak replacement before password hashing", async () => {
    const response = await POST(
      changeRequest({
        current_password: "Current-Strong-123!",
        new_password: "weak",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      fieldErrors: {
        new_password:
          "New password must be at least 8 characters and include uppercase, lowercase, number and special character",
      },
    });
    expect(changePasswordMock).not.toHaveBeenCalled();
  });

  it("reports an incorrect current password without logging the submitted secrets", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    changePasswordMock.mockRejectedValueOnce(
      new Error("Current password is incorrect"),
    );

    try {
      const response = await POST(changeRequest());

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: "Current password is incorrect",
      });
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("rejects a replacement that matches the staff action password", async () => {
    changePasswordMock.mockRejectedValueOnce(
      new StaffActionPasswordReuseError(),
    );

    const response = await POST(changeRequest());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      fieldErrors: {
        new_password:
          "Login password must differ from the staff action password.",
      },
    });
  });

  it("revokes the current cookie after success and applies the per-user quota", async () => {
    const response = await POST(changeRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: "Password changed. Please sign in again on this device.",
    });
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("set-cookie")).toContain("Path=/");
    expect(authenticatedRateLimitMock).toHaveBeenCalledWith(
      expect.any(NextRequest),
      "password-change",
      5,
    );
    expect(changePasswordMock).toHaveBeenCalledWith(
      "user-a",
      "Current-Strong-123!",
      "New-Strong-456!",
    );
  });
});
