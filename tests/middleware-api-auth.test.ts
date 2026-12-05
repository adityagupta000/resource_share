jest.mock("@/lib/auth/jwt-only", () => ({
  verifyJWTOnly: jest.fn(),
}));

jest.mock("@/lib/security/csrf-tokens", () => ({
  generateCSRFTokens: jest.fn(),
}));

import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

function createRequest(
  url: string,
  headers?: Record<string, string>,
  method = "GET",
) {
  const request = new NextRequest(url, { headers, method });
  Object.defineProperty(request, "cookies", {
    value: { get: () => undefined },
  });
  return request;
}

describe("API authentication middleware", () => {
  it("allows the public landing page in a fresh browser", async () => {
    const response = await proxy(
      createRequest("http://localhost/"),
    );
    expect(response.status).toBe(200);
    const csp = response.headers.get("Content-Security-Policy");
    const forwardedCsp = response.headers.get(
      "x-middleware-request-content-security-policy",
    );
    const forwardedNonce = response.headers.get("x-middleware-request-x-nonce");
    const scriptSource = csp
      ?.split("; ")
      .find((directive) => directive.startsWith("script-src"));
    expect(scriptSource).toContain("'self' 'nonce-");
    expect(scriptSource).not.toContain("'unsafe-inline'");
    expect(forwardedCsp).toBe(csp);
    expect(forwardedNonce).toBeTruthy();
    expect(csp).toContain(`'nonce-${forwardedNonce}'`);
  });
  it("returns JSON 401 for unauthenticated API requests", async () => {
    const response = await proxy(
      createRequest("http://localhost/api/assignments"),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("keeps the Web Vitals endpoint behind the session check", async () => {
    const response = await proxy(
      createRequest("http://localhost/api/analytics/vitals", undefined, "POST"),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("does not accept forged identity headers for API requests", async () => {
    const response = await proxy(
      createRequest("http://localhost/api/private", {
        "x-user-id": "admin-user",
        "x-user-email": "admin@example.test",
      }),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("blocks legacy public upload URLs, including static image paths", async () => {
    const response = await proxy(
      createRequest("http://localhost/uploads/resources/legacy.jpg", {
        "x-user-id": "admin-user",
        "x-user-email": "admin@example.test",
      }),
    );

    expect(response.status).toBe(404);
  });

  it("redirects unauthenticated page requests to login with the requested deep link", async () => {
    const response = await proxy(
      createRequest(
        "http://localhost/resources/42?tab=details&search=lecture",
      ),
    );

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).not.toBeNull();
    if (!location) {
      throw new Error("Expected an auth login redirect.");
    }
    const loginUrl = new URL(location);
    expect(loginUrl.origin).toBe("http://localhost");
    expect(loginUrl.pathname).toBe("/auth/login");
    expect(loginUrl.searchParams.get("redirectTo")).toBe(
      "/resources/42?tab=details&search=lecture",
    );
  });
});
