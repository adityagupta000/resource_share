jest.mock("@/lib/auth/jwt-only", () => ({
  verifyJWTOnly: jest.fn(),
}));

jest.mock("@/lib/security/csrf-tokens", () => ({
  generateCSRFTokens: jest.fn(),
}));

jest.mock("@/lib/security/headers", () => ({
  setSecurityHeaders: jest.fn(),
}));

import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

function createRequest(url: string, headers?: Record<string, string>) {
  const request = new NextRequest(url, { headers });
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
  });
  it("returns JSON 401 for unauthenticated API requests", async () => {
    const response = await proxy(
      createRequest("http://localhost/api/assignments"),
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

  it("continues to redirect unauthenticated page requests to login", async () => {
    const response = await proxy(
      createRequest("http://localhost/assignments"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/auth/login",
    );
  });
});
