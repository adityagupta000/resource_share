/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/signup/route";
import {
  signUp,
  SignupConflictError,
} from "@/lib/auth/self-hosted";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";
import { logSecurityEvent } from "@/lib/security/audit-log";

jest.mock("@/lib/auth/self-hosted", () => {
  class MockSignupConflictError extends Error {}
  return {
    signUp: jest.fn(),
    SignupConflictError: MockSignupConflictError,
  };
});

jest.mock("@/lib/email/service", () => ({
  sendConfirmationEmail: jest.fn(),
  validateConfirmationEmailConfiguration: jest.fn(),
}));

jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { SIGNUP: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
  getTrustedClientIp: jest.fn(() => undefined),
}));

jest.mock("@/lib/security/audit-log", () => ({
  SecurityEventType: { SIGNUP: "signup" },
  SecuritySeverity: { LOW: "low", MEDIUM: "medium" },
  logSecurityEvent: jest.fn(),
}));

const signUpMock = jest.mocked(signUp);
const sendConfirmationEmailMock = jest.mocked(sendConfirmationEmail);
const validateEmailConfigurationMock = jest.mocked(
  validateConfirmationEmailConfiguration,
);

function signupRequest(overrides: Record<string, unknown> = {}) {
  return new NextRequest("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "student@example.test",
      password: "Strong-Pass-123!",
      name: "Test Student",
      ...overrides,
    }),
  });
}

describe("POST /api/auth/signup", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EMAIL_CONFIRMATION_REQUIRED = "true";
    validateEmailConfigurationMock.mockImplementation(() => {});
    signUpMock.mockResolvedValue({
      user: {
        id: "student-id",
        email: "student@example.test",
      } as Awaited<ReturnType<typeof signUp>>["user"],
      confirmation_token: "confirmation-token",
    });
    sendConfirmationEmailMock.mockResolvedValue();
  });

  it("reports a duplicate email or roll number as a conflict", async () => {
    signUpMock.mockRejectedValueOnce(
      new SignupConflictError("An account with this email already exists"),
    );

    const response = await POST(signupRequest());

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Unable to create account with those details",
    });
  });

  it("returns only the public identity after signup", async () => {
    signUpMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email: "student@example.test",
        encrypted_password: "synthetic-password-hash",
        confirmation_token: "synthetic-confirmation-digest",
        recovery_token: "synthetic-recovery-digest",
      } as never,
      confirmation_token: "synthetic-confirmation-token",
    });

    const response = await POST(signupRequest());
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({
      success: true,
      message:
        "Account created! Please check your email to confirm your account before signing in.",
      user: { id: "student-id", email: "student@example.test" },
      requires_confirmation: true,
    });
    expect(sendConfirmationEmailMock).toHaveBeenCalledWith(
      "student@example.test",
      "Test Student",
      "synthetic-confirmation-token",
    );
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("synthetic-password-hash");
    expect(serialized).not.toContain("synthetic-confirmation-digest");
    expect(serialized).not.toContain("synthetic-recovery-digest");
    expect(serialized).not.toContain("synthetic-confirmation-token");
  });

  it.each([
    "student@campus.example",
    "member@publicmail.example",
  ])("allows open registration for a valid address at %s", async (email) => {
    signUpMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email,
      } as Awaited<ReturnType<typeof signUp>>["user"],
      confirmation_token: "confirmation-token",
    });

    const response = await POST(signupRequest({ email }));

    expect(response.status).toBe(201);
    expect(signUpMock).toHaveBeenCalledWith(
      email,
      "Strong-Pass-123!",
      {
        name: "Test Student",
        roll_number: undefined,
        branch: undefined,
        semester: undefined,
      },
    );
  });

  it("rejects malformed addresses without attempting account creation", async () => {
    const response = await POST(signupRequest({ email: "not-an-email" }));

    expect(response.status).toBe(400);
    expect(signUpMock).not.toHaveBeenCalled();
  });

  it("rejects oversized JSON before attempting account creation", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/auth/signup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(64 * 1024 + 1),
        },
        body: '{"email":"student@example.test","password":"synthetic-secret"}',
      }),
    );

    expect(response.status).toBe(413);
    expect(signUpMock).not.toHaveBeenCalled();
    expect(sendConfirmationEmailMock).not.toHaveBeenCalled();
    expect(validateEmailConfigurationMock).not.toHaveBeenCalled();
  });

  it("redacts unexpected database errors", async () => {
    signUpMock.mockRejectedValueOnce(
      new Error("sensitive database detail for student@example.test"),
    );

    const response = await POST(signupRequest());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.error).toBe("Unable to create account. Please try again.");
    expect(JSON.stringify(body)).not.toContain("sensitive database detail");
  });

  it("offers a resend path when initial email delivery fails", async () => {
    sendConfirmationEmailMock.mockRejectedValueOnce(
      new Error("synthetic SMTP failure"),
    );

    const response = await POST(signupRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ retry_available: true });
    expect(signUpMock).toHaveBeenCalled();
  });

  it("keeps signup mail failures out of general logs while retaining restricted audit context", async () => {
    const address = "synthetic-account-marker@example.test";
    const token = "synthetic-confirmation-token-marker";
    const password = "synthetic-password-marker-A1!";
    signUpMock.mockResolvedValueOnce({
      user: { id: "synthetic-user-id", email: address } as never,
      confirmation_token: token,
    });
    sendConfirmationEmailMock.mockRejectedValueOnce(
      new Error(
        `SMTP response contained ${address}, ${token}, and ${password}`,
      ),
    );
    const logSpies = [
      jest.spyOn(console, "info").mockImplementation(() => {}),
      jest.spyOn(console, "warn").mockImplementation(() => {}),
      jest.spyOn(console, "error").mockImplementation(() => {}),
    ];

    try {
      const response = await POST(
        signupRequest({ email: address, password }),
      );

      expect(response.status).toBe(503);
      const generalLogs = JSON.stringify(
        logSpies.map((spy) => spy.mock.calls),
      );
      expect(generalLogs).toContain("auth.signup.confirmation_email_failed");
      expect(generalLogs).not.toContain(address);
      expect(generalLogs).not.toContain(token);
      expect(generalLogs).not.toContain(password);
      expect(logSecurityEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          message: `New user registered: ${address}`,
        }),
      );
    } finally {
      logSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it("does not create an account when required mail configuration is invalid", async () => {
    validateEmailConfigurationMock.mockImplementationOnce(() => {
      throw new Error("synthetic SMTP configuration failure");
    });

    const response = await POST(signupRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ retry_available: false });
    expect(signUpMock).not.toHaveBeenCalled();
  });
});
