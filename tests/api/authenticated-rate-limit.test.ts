/** @jest-environment node */

import { randomUUID } from "node:crypto";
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
      headers: {
        "x-test-user": userId,
        "x-campusconnect-client-ip": "198.51.100.40",
      },
    });
  }

  it("isolates user A threshold from user B", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const result = await withAuthenticatedRateLimit(request("user-a"), "claims", 20);
      expect(result.success).toBe(true);
    }
    const limited = await withAuthenticatedRateLimit(
      request("user-a"),
      "claims",
      20,
    );
    expect(limited.success).toBe(false);
    expect(limited.response?.status).toBe(429);
    expect(limited.response?.headers.get("Retry-After")).toBe("60");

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

  it("starts a fresh account quota after process-local state is lost", async () => {
    const key = `operation:process-restart:user:${randomUUID()}`;
    expect((await apiLimiter.check(key, 1)).success).toBe(true);
    expect((await apiLimiter.check(key, 1)).success).toBe(false);

    jest.resetModules();
    const restarted = require("@/lib/rate-limit") as typeof import("@/lib/rate-limit");
    expect((await restarted.apiLimiter.check(key, 1)).success).toBe(true);
  });

  it("reports the remaining account-window delay in Retry-After", async () => {
    const userId = `retry-user-${randomUUID()}`;
    const key = `operation:retry-window:user:${userId}`;
    apiLimiter.reset(key);
    jest.useFakeTimers();
    try {
      expect(
        (await withAuthenticatedRateLimit(request(userId), "retry-window", 1))
          .success,
      ).toBe(true);

      const immediatelyLimited = await withAuthenticatedRateLimit(
        request(userId),
        "retry-window",
        1,
      );
      expect(immediatelyLimited.response?.headers.get("Retry-After")).toBe("60");

      jest.advanceTimersByTime(59_100);
      const nearReset = await withAuthenticatedRateLimit(
        request(userId),
        "retry-window",
        1,
      );
      expect(nearReset.response?.headers.get("Retry-After")).toBe("1");
    } finally {
      apiLimiter.reset(key);
      jest.useRealTimers();
    }
  });
});
