/** @jest-environment node */

import { NextRequest } from "next/server";
import {
  GET,
  POST,
} from "@/app/api/auth/confirm/route";
import {
  confirmEmail,
  createUserSession,
} from "@/lib/auth/self-hosted";
import { query } from "@/lib/database/client";
import { setSessionCookie } from "@/lib/auth/middleware";

jest.mock("@/lib/auth/self-hosted", () => ({
  confirmEmail: jest.fn(),
  createUserSession: jest.fn(),
}));

jest.mock("@/lib/auth/middleware", () => ({
  setSessionCookie: jest.fn((response: Response) => {
    response.headers.set("x-test-session", "synthetic-session");
  }),
}));

jest.mock("@/lib/email/service", () => ({
  getCanonicalAppUrl: () => "https://demo.example.test",
  sendWelcomeEmail: jest.fn(),
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

const confirmEmailMock = jest.mocked(confirmEmail);
const createUserSessionMock = jest.mocked(createUserSession);
const queryMock = jest.mocked(query);
const setSessionCookieMock = jest.mocked(setSessionCookie);

function request(method: "GET" | "POST", url: string, accept?: string) {
  return new NextRequest(url, {
    method,
    headers: accept ? { accept } : undefined,
  });
}

describe("/api/auth/confirm", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("only redirects on GET and preserves the canonical confirmation destination", async () => {
    const response = await GET(
      request("GET", "https://demo.example.test/api/auth/confirm?token=synthetic"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://demo.example.test/auth/sign-up-success?token=synthetic",
    );
    expect(confirmEmailMock).not.toHaveBeenCalled();
    expect(createUserSessionMock).not.toHaveBeenCalled();
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("confirms by explicit POST, creates a session, and returns a 303 dashboard redirect", async () => {
    confirmEmailMock.mockResolvedValueOnce({
      id: "user-id",
      email: "student@example.test",
      email_confirmed_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: null,
      raw_user_meta_data: { name: "Test Student" },
      encrypted_password: "synthetic-password-hash",
      confirmation_token: "synthetic-confirmation-digest",
      recovery_token: "synthetic-recovery-digest",
    } as never);
    queryMock.mockResolvedValueOnce({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ name: "Test Student" }],
    });
    createUserSessionMock.mockResolvedValueOnce({
      token: "synthetic-session",
      session: {
        id: "session-id",
        user_id: "user-id",
        token: "synthetic-session",
        expires_at: new Date(),
        created_at: new Date(),
        ip_address: null,
        user_agent: null,
      },
    });

    const response = await POST(
      request(
        "POST",
        "http://internal-app:3000/api/auth/confirm?token=synthetic",
        "text/html",
      ),
    );

    expect(confirmEmailMock).toHaveBeenCalledWith("synthetic");
    expect(createUserSessionMock).toHaveBeenCalledWith(
      "user-id",
      "student@example.test",
      undefined,
      undefined,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://demo.example.test/dashboard",
    );
    expect(setSessionCookieMock).toHaveBeenCalledWith(
      response,
      "synthetic-session",
    );
    expect(response.headers.get("x-test-session")).toBe("synthetic-session");
    const body = await response.text();
    expect(body).not.toContain("synthetic-password-hash");
    expect(body).not.toContain("synthetic-confirmation-digest");
    expect(body).not.toContain("synthetic-recovery-digest");
    expect(body).not.toContain("synthetic-session");
  });

  it("returns expired or reused browser links to the confirmation page", async () => {
    confirmEmailMock.mockResolvedValueOnce(null);

    const response = await POST(
      request(
        "POST",
        "https://demo.example.test/api/auth/confirm?token=expired",
        "text/html",
      ),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://demo.example.test/auth/sign-up-success?error=invalid_token",
    );
    expect(createUserSessionMock).not.toHaveBeenCalled();
  });

  it("shows the confirmed state if session creation fails after consuming the token", async () => {
    confirmEmailMock.mockResolvedValueOnce({
      id: "user-id",
      email: "student@example.test",
      email_confirmed_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: null,
      raw_user_meta_data: { name: "Test Student" },
      encrypted_password: "synthetic-password-hash",
      recovery_token: "synthetic-recovery-digest",
    } as never);
    queryMock.mockResolvedValueOnce({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ name: "Test Student" }],
    });
    createUserSessionMock.mockRejectedValueOnce(
      new Error("Synthetic session creation failure"),
    );

    const response = await POST(
      request(
        "POST",
        "https://demo.example.test/api/auth/confirm?token=synthetic",
        "text/html",
      ),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      "https://demo.example.test/auth/sign-up-success?confirmed=1",
    );
    expect(setSessionCookieMock).not.toHaveBeenCalled();
  });

  it("does not log submitted confirmation tokens or provider error details", async () => {
    const marker = "synthetic-confirmation-token-marker";
    confirmEmailMock.mockRejectedValueOnce(
      new Error(`confirmation lookup failed for token ${marker}`),
    );
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await POST(
        request(
          "POST",
          `https://demo.example.test/api/auth/confirm?token=${marker}`,
          "text/html",
        ),
      );

      expect(response.status).toBe(303);
      const output = JSON.stringify(errorSpy.mock.calls);
      expect(output).toContain("auth.email_confirmation.failed");
      expect(output).not.toContain(marker);
      expect(output).not.toContain("confirmation lookup failed");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
