/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/signin/route";
import { signIn } from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import { SecurityLog } from "@/lib/security/audit-log";

jest.mock("@/lib/auth/self-hosted", () => {
  class InvalidCredentialsError extends Error {}
  class EmailNotConfirmedError extends Error {}
  class AuthenticationDatabaseError extends Error {}
  return {
    signIn: jest.fn(),
    InvalidCredentialsError,
    EmailNotConfirmedError,
    AuthenticationDatabaseError,
  };
});

jest.mock("@/lib/auth/middleware", () => ({
  setSessionCookie: jest.fn(),
}));

jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { LOGIN: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
  getTrustedClientIp: jest.fn(
    (request: { headers: { get: (name: string) => string | null } }) =>
      request.headers.get("x-campusconnect-client-ip") ?? undefined,
  ),
}));

jest.mock("@/lib/security/audit-log", () => ({
  SecurityLog: {
    loginSuccess: jest.fn(),
    loginFailed: jest.fn(),
    loginDatabaseFailure: jest.fn(),
    loginRequestInvalid: jest.fn(),
    loginServiceFailure: jest.fn(),
  },
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(() => Promise.resolve({ rows: [] })),
}));

const signInMock = jest.mocked(signIn);
let errorSpy: jest.SpyInstance;

function request(
  password = "Strong-Pass-123!",
  email = "student@example.test",
) {
  return new NextRequest("http://localhost/api/auth/signin", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-campusconnect-client-ip": "203.0.113.10",
      cookie: "campusconnect_session=synthetic-cookie-token",
    },
    body: JSON.stringify({
      email,
      password,
    }),
  });
}

function malformedRequest(body: string) {
  return new NextRequest("http://localhost/api/auth/signin", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-campusconnect-client-ip": "203.0.113.10",
      cookie: "campusconnect_session=synthetic-cookie-token",
    },
    body,
  });
}

describe("POST /api/auth/signin", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns the same generic response and audit category for a wrong password and unknown account", async () => {
    const auth = jest.requireMock("@/lib/auth/self-hosted");
    signInMock.mockRejectedValueOnce(new auth.InvalidCredentialsError());
    signInMock.mockRejectedValueOnce(new auth.InvalidCredentialsError());

    const wrongPasswordResponse = await POST(
      request("Synthetic-Wrong-Password-123!", "Student@Example.Test"),
    );
    const unknownAccountResponse = await POST(
      request("Synthetic-Wrong-Password-123!", "unknown@example.test"),
    );

    expect(wrongPasswordResponse.status).toBe(401);
    expect(unknownAccountResponse.status).toBe(401);
    expect(await wrongPasswordResponse.json()).toEqual(
      await unknownAccountResponse.json(),
    );
    expect(SecurityLog.loginFailed).toHaveBeenNthCalledWith(
      1,
      "student@example.test",
      "203.0.113.10",
      "invalid_credentials",
    );
    expect(SecurityLog.loginFailed).toHaveBeenNthCalledWith(
      2,
      "unknown@example.test",
      "203.0.113.10",
      "invalid_credentials",
    );
    const recordedFailureFields = JSON.stringify(
      jest.mocked(SecurityLog.loginFailed).mock.calls,
    );
    expect(recordedFailureFields).not.toContain("Synthetic-Wrong-Password-123!");
    expect(recordedFailureFields).not.toContain("synthetic-cookie-token");
    expect(recordedFailureFields).not.toContain("password");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "Synthetic-Wrong-Password-123!",
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "synthetic-cookie-token",
    );
  });

  it("returns 403 with resend support for an unconfirmed account", async () => {
    const auth = jest.requireMock("@/lib/auth/self-hosted");
    signInMock.mockRejectedValueOnce(new auth.EmailNotConfirmedError());
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Email confirmation required",
      resend_available: true,
    });
  });

  it("returns 503 for authentication database failure", async () => {
    const auth = jest.requireMock("@/lib/auth/self-hosted");
    signInMock.mockRejectedValueOnce(new auth.AuthenticationDatabaseError());
    const response = await POST(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Authentication service unavailable",
    });
    expect(SecurityLog.loginDatabaseFailure).toHaveBeenCalledWith(
      "student@example.test",
      "203.0.113.10",
    );
    expect(SecurityLog.loginFailed).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON without retaining its body", async () => {
    const rawBody =
      '{"email":"student@example.test","password":"Malformed-Body-Secret"';
    const response = await POST(malformedRequest(rawBody));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid or empty request body",
    });
    expect(SecurityLog.loginRequestInvalid).toHaveBeenCalledWith(
      "203.0.113.10",
    );
    expect(SecurityLog.loginFailed).not.toHaveBeenCalled();
    const invalidRequestFields = JSON.stringify(
      jest.mocked(SecurityLog.loginRequestInvalid).mock.calls,
    );
    expect(invalidRequestFields).not.toContain(rawBody);
    expect(invalidRequestFields).not.toContain("Malformed-Body-Secret");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(rawBody);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "Malformed-Body-Secret",
    );
  });

  it("rejects oversized JSON before attempting sign-in", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/auth/signin", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(64 * 1024 + 1),
        },
        body: '{"email":"student@example.test","password":"synthetic-secret"}',
      }),
    );

    expect(response.status).toBe(413);
    expect(signInMock).not.toHaveBeenCalled();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "synthetic-secret",
    );
  });

  it("does not audit an unvalidated email or request body", async () => {
    const response = await POST(
      request("Malformed-Body-Secret", "invalid-address"),
    );

    expect(response.status).toBe(400);
    expect(SecurityLog.loginFailed).not.toHaveBeenCalled();
    expect(SecurityLog.loginRequestInvalid).not.toHaveBeenCalled();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it("keeps successful sign-in available if success audit telemetry rejects", async () => {
    const auditError = new Error("synthetic audit database outage");
    jest.mocked(SecurityLog.loginSuccess).mockRejectedValueOnce(auditError);
    signInMock.mockResolvedValueOnce({
      user: { id: "student-id", email: "student@example.test" },
      token: "synthetic-session-token",
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true });
    expect(setSessionCookie).toHaveBeenCalledWith(
      expect.anything(),
      "synthetic-session-token",
    );
    expect(SecurityLog.loginFailed).not.toHaveBeenCalled();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "synthetic-session-token",
    );
  });

  it("keeps authentication available if failure audit telemetry rejects", async () => {
    const auth = jest.requireMock("@/lib/auth/self-hosted");
    const auditError = new Error("synthetic audit database outage");
    jest
      .mocked(SecurityLog.loginDatabaseFailure)
      .mockRejectedValueOnce(auditError);
    signInMock.mockRejectedValueOnce(new auth.AuthenticationDatabaseError());
    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Authentication service unavailable",
    });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "Synthetic-Wrong-Password-123!",
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "synthetic-cookie-token",
    );
  });

  it("returns only the public identity on successful sign-in", async () => {
    signInMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email: "student@example.test",
        encrypted_password: "synthetic-password-hash",
        confirmation_token: "synthetic-confirmation-digest",
        recovery_token: "synthetic-recovery-digest",
      } as never,
      token: "header.payload.signature",
    });
    const response = await POST(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      user: { id: "student-id", email: "student@example.test" },
      message: "Login successful",
    });
    expect(JSON.stringify(body)).not.toContain("synthetic-password-hash");
    expect(JSON.stringify(body)).not.toContain("synthetic-confirmation-digest");
    expect(JSON.stringify(body)).not.toContain("synthetic-recovery-digest");
    expect(JSON.stringify(body)).not.toContain("header.payload.signature");
  });
});
