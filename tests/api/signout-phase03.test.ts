/** @jest-environment node */

jest.mock("@/lib/auth/self-hosted", () => ({
  signOut: jest.fn(),
}));

import { NextRequest } from "next/server";
import { signOut } from "@/lib/auth/self-hosted";
import { POST } from "@/app/api/auth/signout/route";

const mockSignOut = jest.mocked(signOut);
const originalEnvironment = {
  nodeEnv: process.env.NODE_ENV,
  secure: process.env.SESSION_COOKIE_SECURE,
  sameSite: process.env.SESSION_COOKIE_SAMESITE,
};

function requestWithSession(token?: string): NextRequest {
  const request = new NextRequest("http://localhost/api/auth/signout", {
    method: "POST",
    headers: { "x-csrf-token": "test-csrf-token" },
  });
  Object.defineProperty(request, "cookies", {
    value: {
      get: (name: string) =>
        name === "campusconnect_session" && token
          ? { value: token }
          : name === "csrf_token"
            ? { value: "test-csrf-token" }
            : undefined,
    },
  });
  return request;
}

function expectClearedSessionCookie(response: Response) {
  const setCookie = response.headers.get("set-cookie") ?? "";
  expect(setCookie).toMatch(/^campusconnect_session=;/);
  expect(setCookie).toContain("Path=/");
  expect(setCookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  expect(setCookie).toContain("Max-Age=0");
  expect(setCookie).toMatch(/;\s*secure(?:;|$)/i);
  expect(setCookie).toMatch(/;\s*httponly(?:;|$)/i);
  expect(setCookie).toMatch(/;\s*samesite=lax(?:;|$)/i);
  expect(setCookie).not.toMatch(/;\s*domain=/i);
}

describe("sign-out revocation contract", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Reflect.set(process.env, "NODE_ENV", "production");
    process.env.SESSION_COOKIE_SECURE = "true";
    process.env.SESSION_COOKIE_SAMESITE = "lax";
  });

  afterAll(() => {
    if (originalEnvironment.nodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Reflect.set(process.env, "NODE_ENV", originalEnvironment.nodeEnv);
    }
    if (originalEnvironment.secure === undefined) {
      delete process.env.SESSION_COOKIE_SECURE;
    } else {
      process.env.SESSION_COOKIE_SECURE = originalEnvironment.secure;
    }
    if (originalEnvironment.sameSite === undefined) {
      delete process.env.SESSION_COOKIE_SAMESITE;
    } else {
      process.env.SESSION_COOKIE_SAMESITE = originalEnvironment.sameSite;
    }
  });

  it("revokes the session and clears the local cookie", async () => {
    mockSignOut.mockResolvedValue();

    const response = await POST(requestWithSession("session-token"));

    expect(mockSignOut).toHaveBeenCalledWith("session-token");
    expect(response.status).toBe(200);
    expectClearedSessionCookie(response);
  });

  it("clears the cookie and reports revocation failure", async () => {
    mockSignOut.mockRejectedValue(new Error("database unavailable"));

    const response = await POST(requestWithSession("session-token"));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Session revocation failed",
    });
    expectClearedSessionCookie(response);
  });
});
