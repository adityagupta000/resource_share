/** @jest-environment node */

import { NextRequest } from "next/server";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { apiLimiter } from "@/lib/rate-limit";

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn(async (request: NextRequest) => ({
    id: request.headers.get("x-test-user") || "unknown",
    email: "student@example.test",
  })),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  AuthenticationServiceError: class AuthenticationServiceError extends Error {},
}));

describe("authenticated operation quotas", () => {
  beforeEach(() => {
    apiLimiter.reset("operation:claims:user:user-a");
    apiLimiter.reset("operation:claims:user:user-b");
  });

  function request(userId: string) {
    return new NextRequest("http://localhost/api/claims", {
      method: "POST",
      headers: { "x-test-user": userId },
    });
  }

  it("isolates user A threshold from user B", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const result = await withAuthenticatedRateLimit(request("user-a"), "claims", 20);
      expect(result.success).toBe(true);
    }
    await expect(
      withAuthenticatedRateLimit(request("user-a"), "claims", 20),
    ).resolves.toMatchObject({ success: false });

    await expect(
      withAuthenticatedRateLimit(request("user-b"), "claims", 20),
    ).resolves.toMatchObject({ success: true, userId: "user-b" });
  });

  it("allows the same user again after its operation window is reset", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await withAuthenticatedRateLimit(request("user-a"), "download", 20);
    }
    await expect(
      withAuthenticatedRateLimit(request("user-a"), "download", 20),
    ).resolves.toMatchObject({ success: false });

    apiLimiter.reset("operation:download:user:user-a");
    await expect(
      withAuthenticatedRateLimit(request("user-a"), "download", 20),
    ).resolves.toMatchObject({ success: true, userId: "user-a" });
  });
});
