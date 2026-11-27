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
}));

jest.mock("@/lib/security/audit-log", () => ({
  SecurityEventType: { SIGNUP: "signup" },
  SecuritySeverity: { LOW: "low", MEDIUM: "medium" },
  logSecurityEvent: jest.fn(),
}));

jest.mock("@/lib/security/sanitize", () => ({
  sanitizeEmail: (value: string) => value,
  sanitizeUserInput: (value: string) => value,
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
