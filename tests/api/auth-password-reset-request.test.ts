/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/reset-password/route";
import { requestPasswordReset } from "@/lib/auth/self-hosted";
import { sendPasswordResetEmail } from "@/lib/email/service";
import { query } from "@/lib/database/client";

jest.mock("@/lib/auth/self-hosted", () => ({
  requestPasswordReset: jest.fn(),
}));

jest.mock("@/lib/email/service", () => ({
  sendPasswordResetEmail: jest.fn(),
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { PASSWORD_RESET: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
}));

const requestPasswordResetMock = jest.mocked(requestPasswordReset);
const sendPasswordResetEmailMock = jest.mocked(sendPasswordResetEmail);
const queryMock = jest.mocked(query);

function resetRequest(email: string) {
  return new NextRequest("http://localhost/api/auth/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

describe("POST /api/auth/reset-password", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sendPasswordResetEmailMock.mockResolvedValue();
  });

  it("returns the same response for existing and missing accounts and mails only the existing account", async () => {
    requestPasswordResetMock.mockResolvedValueOnce({
      token: "synthetic-reset-token",
      user: { id: "existing-user-id", email: "existing@example.test" },
    });
    queryMock.mockResolvedValueOnce({ rows: [{ name: "Existing User" }] } as never);

    const existingResponse = await POST(resetRequest("existing@example.test"));
    requestPasswordResetMock.mockResolvedValueOnce(null);
    const missingResponse = await POST(resetRequest("missing@example.test"));

    expect(existingResponse.status).toBe(200);
    expect(existingResponse.status).toBe(missingResponse.status);
    expect(await existingResponse.json()).toEqual(await missingResponse.json());
    expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(1);
    expect(sendPasswordResetEmailMock).toHaveBeenCalledWith(
      "existing@example.test",
      "Existing User",
      "synthetic-reset-token",
    );
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the generic response and logs when delivery fails", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const email = "synthetic-account-marker@example.test";
    const token = "synthetic-reset-token-marker";
    requestPasswordResetMock.mockResolvedValueOnce({
      token,
      user: { id: "existing-user-id", email },
    });
    queryMock.mockResolvedValueOnce({ rows: [{ name: "Existing User" }] } as never);
    sendPasswordResetEmailMock.mockRejectedValueOnce(
      new Error(`synthetic SMTP failure for ${email} token=${token}`),
    );

    try {
      const existingResponse = await POST(resetRequest(email));
      requestPasswordResetMock.mockResolvedValueOnce(null);
      const missingResponse = await POST(resetRequest("missing@example.test"));

      expect(existingResponse.status).toBe(missingResponse.status);
      expect(await existingResponse.json()).toEqual(
        await missingResponse.json(),
      );
      expect(existingResponse.status).toBe(200);
      const generalLogs = JSON.stringify(errorSpy.mock.calls);
      expect(generalLogs).toContain("auth.password_reset.email_delivery_failed");
      expect(generalLogs).not.toContain(email);
      expect(generalLogs).not.toContain(token);
      expect(generalLogs).not.toContain("synthetic SMTP failure");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("still mails the account if optional profile-name lookup fails", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const marker = "synthetic-private-profile-lookup-marker";
    requestPasswordResetMock.mockResolvedValueOnce({
      token: "synthetic-reset-token",
      user: { id: "existing-user-id", email: "existing@example.test" },
    });
    queryMock.mockRejectedValueOnce(
      new Error(`synthetic profile lookup failure ${marker}`),
    );

    try {
      const response = await POST(resetRequest("existing@example.test"));

      expect(response.status).toBe(200);
      expect(sendPasswordResetEmailMock).toHaveBeenCalledWith(
        "existing@example.test",
        "User",
        "synthetic-reset-token",
      );
      const generalLogs = JSON.stringify(errorSpy.mock.calls);
      expect(generalLogs).toContain(
        "auth.password_reset.profile_lookup_failed",
      );
      expect(generalLogs).not.toContain(marker);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns 413 without requesting a reset for an oversized body", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/auth/reset-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(64 * 1024 + 1),
        },
        body: '{"email":"student@example.test"}',
      }),
    );

    expect(response.status).toBe(413);
    expect(requestPasswordResetMock).not.toHaveBeenCalled();
    expect(sendPasswordResetEmailMock).not.toHaveBeenCalled();
  });
});
