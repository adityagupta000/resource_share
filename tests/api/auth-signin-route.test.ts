/** @jest-environment node */

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/signin/route";
import { signIn } from "@/lib/auth/self-hosted";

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
}));

jest.mock("@/lib/security/audit-log", () => ({
  SecurityLog: {
    loginSuccess: jest.fn(),
    loginFailed: jest.fn(),
  },
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(() => Promise.resolve({ rows: [] })),
}));

const signInMock = jest.mocked(signIn);

function request(password = "Strong-Pass-123!") {
  return new NextRequest("http://localhost/api/auth/signin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "student@example.test",
      password,
    }),
  });
}

describe("POST /api/auth/signin", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns a generic 401 for invalid credentials", async () => {
    const auth = jest.requireMock("@/lib/auth/self-hosted");
    signInMock.mockRejectedValueOnce(new auth.InvalidCredentialsError());
    const response = await POST(request("wrong-password"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Invalid email or password" });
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
  });

  it("returns 200 and a session token on successful sign-in", async () => {
    signInMock.mockResolvedValueOnce({
      user: {
        id: "student-id",
        email: "student@example.test",
      } as never,
      token: "header.payload.signature",
      session: {} as never,
    });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      user: { id: "student-id", email: "student@example.test" },
    });
  });
});
