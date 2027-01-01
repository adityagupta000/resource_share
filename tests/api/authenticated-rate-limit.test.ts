/** @jest-environment node */

import { NextRequest } from "next/server";
import {
  withAccountRateLimit,
  withAuthenticatedRateLimit,
} from "@/lib/api-utils";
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
    apiLimiter.reset("operation:resource-rating:user:user-a");
    apiLimiter.reset("operation:resource-rating:user:user-b");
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

  it("applies a shared operation quota to an authenticated account", async () => {
    await expect(
      withAccountRateLimit("user-a", "resource-rating", 1),
    ).resolves.toMatchObject({ success: true });

    const limited = await withAccountRateLimit(
      "user-a",
      "resource-rating",
      1,
    );
    expect(limited.success).toBe(false);
    if (!limited.success) {
      expect(limited.response.status).toBe(429);
      expect(limited.response.headers.get("X-RateLimit-Limit")).toBe("1");
      expect(limited.response.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(limited.response.headers.get("Retry-After")).toBe("60");
    }

    await expect(
      withAccountRateLimit("user-b", "resource-rating", 1),
    ).resolves.toMatchObject({ success: true });
  });

  it("keeps a verified account quota across IP changes and isolates other operations", async () => {
    const from = (account: string, ip: string) => new NextRequest("http://localhost/api/claims", {
      headers: { "x-test-user": account, "x-campusconnect-client-ip": ip, "x-forwarded-for": ip },
    });
    const first = from("user-a", "192.0.2.10");
    const moved = from("user-a", "192.0.2.11");
    expect((await withAuthenticatedRateLimit(first, "claims", 1)).success).toBe(true);
    const blocked = await withAuthenticatedRateLimit(moved, "claims", 1);
    expect(blocked.response?.status).toBe(429);
    expect(blocked.userId).toBeUndefined();
    expect((await withAuthenticatedRateLimit(moved, "resource-rating", 1)).success).toBe(true);
    expect((await withAuthenticatedRateLimit(from("user-b", "192.0.2.10"), "claims", 1)).success).toBe(true);
  });
});
