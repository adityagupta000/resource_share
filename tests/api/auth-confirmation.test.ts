/** @jest-environment node */

import { NextRequest } from "next/server";
import { GET as callbackGET } from "@/app/auth/callback/route";
import { GET, POST } from "@/app/api/auth/confirm/route";
import { confirmEmailWithPassword } from "@/lib/auth/self-hosted";
import { query } from "@/lib/database/client";
import { setSessionCookie } from "@/lib/auth/middleware";
import { sendWelcomeEmail } from "@/lib/email/service";

jest.mock("@/lib/auth/self-hosted", () => ({
  confirmEmailWithPassword: jest.fn(),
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

jest.mock("@/lib/security/rate-limit", () => ({
  RATE_LIMITS: { EMAIL_VERIFICATION: {} },
  withRateLimit: (_config: unknown, handler: unknown) => handler,
  getTrustedClientIp: () => undefined,
}));

const confirmEmailMock = jest.mocked(confirmEmailWithPassword);
const queryMock = jest.mocked(query);
const setSessionCookieMock = jest.mocked(setSessionCookie);
const sendWelcomeEmailMock = jest.mocked(sendWelcomeEmail);

function request(
  method: "GET" | "POST",
  url: string,
  accept?: string,
  body?: string,
) {
  const headers: Record<string, string> = {};
  if (accept) headers.accept = accept;
  if (body !== undefined) {
    headers["content-type"] = "application/x-www-form-urlencoded";
  }
  return new NextRequest(url, {
    method,
    headers,
    body,
  });
}

describe("email confirmation endpoints", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    ["confirmation GET", GET],
    ["callback GET", callbackGET],
  ])("%s only redirects and leaves confirmation read-only", async (_, handler) => {
    const response = await handler(
      request("GET", "https://demo.example.test/api/auth/confirm?token=synthetic"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(
      "/auth/sign-up-success?token=synthetic",
    );
    expect(confirmEmailMock).not.toHaveBeenCalled();
    expect(queryMock).not.toHaveBeenCalled();
    expect(setSessionCookieMock).not.toHaveBeenCalled();
    expect(sendWelcomeEmailMock).not.toHaveBeenCalled();
  });

  it("verifies the submitted password and redirects after confirmation", async () => {
    confirmEmailMock.mockResolvedValueOnce({
      user: { id: "user-id", email: "student@example.test" },
      sessionToken: "synthetic-session",
    });
    queryMock.mockResolvedValueOnce({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ name: "Test Student" }],
    });

    const response = await POST(
      request(
        "POST",
        "http://internal-app:3000/api/auth/confirm?token=synthetic",
        "text/html",
        new URLSearchParams({ password: "A-Long-Valid-Password-123!" }).toString(),
      ),
    );

    expect(confirmEmailMock).toHaveBeenCalledWith(
      "synthetic",
      "A-Long-Valid-Password-123!",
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
    expect(sendWelcomeEmailMock).toHaveBeenCalledWith(
      "student@example.test",
      "Test Student",
    );
  });

  it("does not call confirmation when the password is missing and preserves the retry link", async () => {
    const response = await POST(
      request(
        "POST",
        "https://demo.example.test/api/auth/confirm?token=synthetic",
        "text/html",
      ),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain(
      "/auth/sign-up-success?error=invalid_token&token=synthetic",
    );
    expect(confirmEmailMock).not.toHaveBeenCalled();
    expect(setSessionCookieMock).not.toHaveBeenCalled();
  });

  it("rejects oversized confirmation forms before verifying the password", async () => {
    const padding = "x".repeat(64 * 1024);
    const body = `password=synthetic-secret&padding=${padding}`;
    const response = await POST(
      new NextRequest(
        "https://demo.example.test/api/auth/confirm?token=synthetic",
        {
          method: "POST",
          headers: {
            accept: "text/html",
            "content-type": "application/x-www-form-urlencoded",
            "content-length": String(new TextEncoder().encode(body).byteLength),
          },
          body,
        },
      ),
    );

    expect(response.status).toBe(413);
    expect(confirmEmailMock).not.toHaveBeenCalled();
    expect(sendWelcomeEmailMock).not.toHaveBeenCalled();
  });

  it("returns an invalid-token page while retaining the token for a password retry", async () => {
    confirmEmailMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        user: { id: "user-id", email: "student@example.test" },
        sessionToken: "synthetic-session",
      });
    queryMock.mockResolvedValueOnce({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ name: "Test Student" }],
    });

    const wrongPasswordResponse = await POST(
      request(
        "POST",
        "https://demo.example.test/api/auth/confirm?token=retry-token",
        "text/html",
        new URLSearchParams({ password: "Wrong-Password-123!" }).toString(),
      ),
    );
    expect(wrongPasswordResponse.status).toBe(303);
    expect(wrongPasswordResponse.headers.get("location")).toContain(
      "/auth/sign-up-success?error=invalid_token&token=retry-token",
    );
    expect(setSessionCookieMock).not.toHaveBeenCalled();

    const retryResponse = await POST(
      request(
        "POST",
        "https://demo.example.test/api/auth/confirm?token=retry-token",
        "text/html",
        new URLSearchParams({ password: "Correct-Password-123!" }).toString(),
      ),
    );
    expect(retryResponse.status).toBe(303);
    expect(retryResponse.headers.get("location")).toBe(
      "https://demo.example.test/dashboard",
    );
    expect(confirmEmailMock).toHaveBeenNthCalledWith(
      1,
      "retry-token",
      "Wrong-Password-123!",
      undefined,
      undefined,
    );
    expect(confirmEmailMock).toHaveBeenNthCalledWith(
      2,
      "retry-token",
      "Correct-Password-123!",
      undefined,
      undefined,
    );
  });

  it("does not log submitted passwords, confirmation tokens, or provider error details", async () => {
    const marker = "synthetic-confirmation-secret-marker";
    confirmEmailMock.mockRejectedValueOnce(
      new Error(`confirmation failed for token ${marker}`),
    );
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await POST(
        request(
          "POST",
          `https://demo.example.test/api/auth/confirm?token=${marker}`,
          "text/html",
          new URLSearchParams({
            password: `Secret-${marker}-123!`,
          }).toString(),
        ),
      );

      expect(response.status).toBe(303);
      const output = JSON.stringify(errorSpy.mock.calls);
      expect(output).toContain("auth.email_confirmation.failed");
      expect(output).not.toContain(marker);
      expect(output).not.toContain("confirmation failed");
      expect(output).not.toContain("Secret-");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
