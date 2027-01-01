/**
 * Unit Tests: lib/rate-limit.ts
 * Tests for rate limiter with real module imports
 */
import {
  apiLimiter,
  RateLimiter,
  getRequestIdentifier,
} from "@/lib/rate-limit";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

// ============================================
// RateLimiter class
// ============================================
describe("RateLimiter", () => {
  let limiter: RateLimiter;

  beforeEach(() => {
    limiter = new RateLimiter({
      interval: 60000, // 1 minute
      uniqueTokenPerInterval: 100,
    });
  });

  afterEach(() => {
    limiter.destroy();
  });

  describe("check", () => {
    it("should allow first request", async () => {
      const result = await limiter.check("user-1", 10);
      expect(result.success).toBe(true);
      expect(result.remaining).toBe(9);
    });

    it("should decrement remaining count", async () => {
      await limiter.check("user-1", 10);
      const result = await limiter.check("user-1", 10);
      expect(result.success).toBe(true);
      expect(result.remaining).toBe(8);
    });

    it("should block when limit exceeded", async () => {
      // Exhaust limit
      for (let i = 0; i < 5; i++) {
        await limiter.check("user-1", 5);
      }

      const result = await limiter.check("user-1", 5);
      expect(result.success).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it("should track different identifiers separately", async () => {
      // Exhaust limit for user-1
      for (let i = 0; i < 3; i++) {
        await limiter.check("user-1", 3);
      }

      // user-2 should still have quota
      const result = await limiter.check("user-2", 3);
      expect(result.success).toBe(true);
      expect(result.remaining).toBe(2);
    });

    it("should reset after interval expires", async () => {
      // Use a short interval limiter
      const shortLimiter = new RateLimiter({
        interval: 50, // 50ms
        uniqueTokenPerInterval: 100,
      });

      // Exhaust limit
      for (let i = 0; i < 2; i++) {
        await shortLimiter.check("user-1", 2);
      }
      expect((await shortLimiter.check("user-1", 2)).success).toBe(false);

      // Wait for interval to expire
      await new Promise((resolve) => setTimeout(resolve, 60));

      // Should be allowed again
      const result = await shortLimiter.check("user-1", 2);
      expect(result.success).toBe(true);

      shortLimiter.destroy();
    });

    it("should handle concurrent requests correctly", async () => {
      const promises = Array.from({ length: 10 }, () =>
        limiter.check("concurrent-user", 5),
      );
      const results = await Promise.all(promises);

      const successCount = results.filter((r) => r.success).length;
      const failCount = results.filter((r) => !r.success).length;

      expect(successCount).toBe(5);
      expect(failCount).toBe(5);
    });
  });

  describe("reset", () => {
    it("should reset rate limit for identifier", async () => {
      // Use up some quota
      for (let i = 0; i < 3; i++) {
        await limiter.check("user-1", 5);
      }

      limiter.reset("user-1");

      // Should have full quota again
      const result = await limiter.check("user-1", 5);
      expect(result.success).toBe(true);
      expect(result.remaining).toBe(4);
    });

    it("should not affect other identifiers", async () => {
      await limiter.check("user-1", 5);
      await limiter.check("user-2", 5);

      limiter.reset("user-1");

      // user-2 should still have its count
      const status = limiter.getStatus("user-2");
      expect(status).not.toBeNull();
      expect(status!.count).toBe(1);
    });
  });

  describe("getStatus", () => {
    it("should return null for unknown identifier", () => {
      expect(limiter.getStatus("unknown")).toBeNull();
    });

    it("reports an expired window as absent before scheduled cleanup", async () => {
      const clock = jest.spyOn(Date, "now").mockReturnValue(10_000);
      try {
        await limiter.check("boundary", 1);
        clock.mockReturnValue(69_999);
        expect(limiter.getStatus("boundary")).toEqual({ count: 1, resetAt: 70_000 });
        clock.mockReturnValue(70_000);
        expect(limiter.getStatus("boundary")).toBeNull();
        expect(await limiter.check("boundary", 1)).toEqual({ success: true, remaining: 0 });
      } finally {
        clock.mockRestore();
      }
    });

    it("keeps status snapshots independent of quota enforcement", async () => {
      await limiter.check("snapshot", 1);
      const snapshot = limiter.getStatus("snapshot")!;
      snapshot.count = 0;
      expect((await limiter.check("snapshot", 1)).success).toBe(false);
    });

    it("should return current count and resetAt", async () => {
      await limiter.check("user-1", 10);

      const status = limiter.getStatus("user-1");
      expect(status).not.toBeNull();
      expect(status!.count).toBe(1);
      expect(status!.resetAt).toBeGreaterThan(Date.now());
    });
  });

  describe("destroy", () => {
    it("should clear all records", async () => {
      await limiter.check("user-1", 10);
      await limiter.check("user-2", 10);

      limiter.destroy();

      expect(limiter.getStatus("user-1")).toBeNull();
      expect(limiter.getStatus("user-2")).toBeNull();
    });

    it("isolates counters, resets, and destruction between limiter instances", async () => {
      const first = new RateLimiter({
        interval: 60000,
        uniqueTokenPerInterval: 10,
      });
      const second = new RateLimiter({
        interval: 60000,
        uniqueTokenPerInterval: 10,
      });

      await first.check("shared-identifier", 5);
      await second.check("shared-identifier", 5);
      await second.check("shared-identifier", 5);

      expect(first.getStatus("shared-identifier")?.count).toBe(1);
      expect(second.getStatus("shared-identifier")?.count).toBe(2);

      first.reset("shared-identifier");
      expect(first.getStatus("shared-identifier")).toBeNull();
      expect(second.getStatus("shared-identifier")?.count).toBe(2);

      await first.check("shared-identifier", 5);
      first.destroy();
      expect(first.getStatus("shared-identifier")).toBeNull();
      expect(second.getStatus("shared-identifier")?.count).toBe(2);
      second.destroy();
    });

    it("admits 501 distinct keys with the production-default API limiter", async () => {
      const prefix = `phase4-capacity-${randomUUID()}`;
      const identifiers = Array.from(
        { length: 501 },
        (_, index) => `${prefix}:${index}`,
      );

      try {
        for (const identifier of identifiers) {
          await expect(apiLimiter.check(identifier, 10)).resolves.toMatchObject({
            success: true,
          });
        }
      } finally {
        for (const identifier of identifiers) {
          apiLimiter.reset(identifier);
        }
      }
    });
  });
});

// ============================================
// getRequestIdentifier
// ============================================
describe("getRequestIdentifier", () => {
  it("should prefer userId when provided", () => {
    const request = new NextRequest("http://localhost:3000/api/test");
    const result = getRequestIdentifier(request, "user-123");
    expect(result).toBe("user:user-123");
  });

  it("should use the trusted client IP header", () => {
    const request = new NextRequest("http://localhost:3000/api/test", {
      headers: {
        "x-campusconnect-client-ip": "1.2.3.4",
        "x-forwarded-for": "9.9.9.9",
      },
    });
    const result = getRequestIdentifier(request);
    expect(result).toBe("ip:1.2.3.4");
  });

  it("should not trust a forwarded chain without the trusted ingress header", () => {
    const request = new NextRequest("http://localhost:3000/api/test", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    const result = getRequestIdentifier(request);
    expect(result).toBe("ip:local-development");
  });

  it("should not trust x-real-ip without the trusted ingress header", () => {
    const request = new NextRequest("http://localhost:3000/api/test", {
      headers: { "x-real-ip": "9.8.7.6" },
    });
    const result = getRequestIdentifier(request);
    expect(result).toBe("ip:local-development");
  });

  it("should use the development-only fixed identity when no IP is available", () => {
    const request = new NextRequest("http://localhost:3000/api/test");
    const result = getRequestIdentifier(request);
    expect(result).toBe("ip:local-development");
  });

  it("should report missing identity in production instead of using a forwarded fallback", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    Reflect.set(process.env, "NODE_ENV", "production");
    try {
      const request = new NextRequest("http://localhost:3000/api/test", {
        headers: {
          "x-forwarded-for": "1.2.3.4",
          "x-real-ip": "1.2.3.4",
        },
      });
      expect(getRequestIdentifier(request)).toBeNull();
    } finally {
      if (originalNodeEnv === undefined) {
        Reflect.deleteProperty(process.env, "NODE_ENV");
      } else {
        Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
      }
    }
  });
});

// ============================================
// Edge cases and security scenarios
// ============================================
describe("Rate limiter security scenarios", () => {
  let limiter: RateLimiter;

  beforeEach(() => {
    limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 100,
    });
  });

  afterEach(() => {
    limiter.destroy();
  });

  it("should not allow negative limits", async () => {
    // With limit 0, first request succeeds (creates record with count=1)
    // but second request should fail (count >= limit)
    const result = await limiter.check("user-1", 0);
    expect(result.success).toBe(true);
    const result2 = await limiter.check("user-1", 0);
    expect(result2.success).toBe(false);
  });

  it("should handle empty identifier", async () => {
    const result = await limiter.check("", 10);
    expect(result.success).toBe(true);
  });

  it("should handle very long identifiers", async () => {
    const longId = "a".repeat(10000);
    const result = await limiter.check(longId, 10);
    expect(result.success).toBe(true);
    expect(limiter.getStatus(longId)?.count).toBe(1);
  });

  it("should enforce the configured key bound and admit new keys after expiry", async () => {
    const boundedLimiter = new RateLimiter({
      interval: 50,
      uniqueTokenPerInterval: 2,
    });

    expect((await boundedLimiter.check("first", 10)).success).toBe(true);
    expect((await boundedLimiter.check("second", 10)).success).toBe(true);
    expect((await boundedLimiter.check("third", 10)).success).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect((await boundedLimiter.check("third", 10)).success).toBe(true);
    boundedLimiter.destroy();
  });

  it("preserves live counters at capacity and admits keys after expiry", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-12T00:00:00.000Z"));
    const boundedLimiter = new RateLimiter({
      interval: 1000,
      uniqueTokenPerInterval: 2,
    });

    try {
      await boundedLimiter.check("limited", 2);
      await boundedLimiter.check("filler", 1);

      const fullStore = await boundedLimiter.check("new-key", 5);
      expect(fullStore.success).toBe(false);
      expect(fullStore.retryAfter).toBeGreaterThan(0);

      expect(await boundedLimiter.check("limited", 2)).toMatchObject({
        success: true,
        remaining: 0,
      });
      const exhaustedExistingKey = await boundedLimiter.check("limited", 2);
      expect(exhaustedExistingKey).toMatchObject({
        success: false,
        remaining: 0,
      });
      expect(exhaustedExistingKey.retryAfter).toBeGreaterThan(0);
      expect(boundedLimiter.getStatus("limited")?.count).toBe(2);
      expect(boundedLimiter.getStatus("filler")?.count).toBe(1);

      jest.advanceTimersByTime(1000);
      await expect(boundedLimiter.check("new-key", 5)).resolves.toMatchObject({
        success: true,
        remaining: 4,
      });
      expect(boundedLimiter.getStatus("limited")).toBeNull();
      expect(boundedLimiter.getStatus("filler")).toBeNull();
    } finally {
      boundedLimiter.destroy();
      jest.useRealTimers();
    }
  });

  it("starts an empty account window when the module reloads", async () => {
    const key = "operation:restart:user:synthetic";
    try {
      expect((await apiLimiter.check(key, 1)).success).toBe(true);
      expect((await apiLimiter.check(key, 1)).success).toBe(false);
      await jest.isolateModulesAsync(async () => {
        const fresh = require("@/lib/rate-limit") as typeof import("@/lib/rate-limit");
        try {
          expect(fresh.apiLimiter.getStatus(key)).toBeNull();
          expect((await fresh.apiLimiter.check(key, 1)).success).toBe(true);
        } finally {
          fresh.apiLimiter.destroy();
          fresh.authLimiter.destroy();
        }
      });
      expect((await apiLimiter.check(key, 1)).success).toBe(false);
    } finally {
      apiLimiter.reset(key);
    }
  });

  it("should count consistently under high load", async () => {
    const limit = 100;
    for (let i = 0; i < limit; i++) {
      const result = await limiter.check("load-test", limit);
      expect(result.success).toBe(true);
    }

    // Next request should be blocked
    const blocked = await limiter.check("load-test", limit);
    expect(blocked.success).toBe(false);
  });
});
