// lib/rate-limit.ts - FIXED VERSION
/**
 * Production-ready rate limiter with automatic cleanup
 * For production, migrate to Redis using @upstash/ratelimit
 */

import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { getTrustedClientIp } from "@/lib/security/rate-limit";

type RateLimitStore = Map<string, { count: number; resetAt: number }>;

const rateLimitStore: RateLimitStore = new Map();

export interface RateLimitConfig {
  interval: number; // Time window in milliseconds
  uniqueTokenPerInterval: number; // Max requests per interval
}

export class RateLimiter {
  private config: RateLimitConfig;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(config: RateLimitConfig) {
    this.config = config;

    // ✅ FIXED: Scheduled cleanup instead of random
    if (typeof setInterval !== "undefined") {
      this.cleanupInterval = setInterval(() => {
        this.cleanup();
      }, 60000); // Cleanup every minute
      this.cleanupInterval.unref?.();
    }
  }

  /**
   * Check if request is within rate limit
   */
  async check(
    identifier: string,
    limit: number
  ): Promise<{ success: boolean; remaining: number; retryAfter?: number }> {
    const now = Date.now();
    const key = this.getKey(identifier);

    const record = rateLimitStore.get(key);

    if (!record || record.resetAt <= now) {
      this.cleanupExpired(now);
      if (
        !rateLimitStore.has(key) &&
        rateLimitStore.size >= this.config.uniqueTokenPerInterval
      ) {
        const nextResetAt =
          rateLimitStore.size > 0
            ? Math.min(
                ...Array.from(rateLimitStore.values(), ({ resetAt }) => resetAt),
              )
            : now + this.config.interval;
        return {
          success: false,
          remaining: 0,
          retryAfter: Math.max(1, Math.ceil((nextResetAt - now) / 1000)),
        };
      }

      rateLimitStore.set(key, {
        count: 1,
        resetAt: now + this.config.interval,
      });
      return { success: true, remaining: limit - 1 };
    }

    if (record.count >= limit) {
      return {
        success: false,
        remaining: 0,
        retryAfter: Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
      };
    }

    record.count++;
    return { success: true, remaining: limit - record.count };
  }

  /**
   * ✅ FIXED: Deterministic cleanup of expired records
   */
  private cleanup(): void {
    this.cleanupExpired(Date.now());
  }

  private cleanupExpired(now: number): void {
    let cleaned = 0;

    for (const [key, record] of rateLimitStore.entries()) {
      if (record.resetAt <= now) {
        rateLimitStore.delete(key);
        cleaned++;
      }
    }

    if (cleaned > 0 && process.env.NODE_ENV === "development") {
      console.log(`[RateLimiter] Cleaned ${cleaned} expired entries`);
    }
  }

  private getKey(identifier: string): string {
    if (identifier.length <= 256) {
      return identifier;
    }
    return `sha256:${createHash("sha256").update(identifier).digest("hex")}`;
  }

  /**
   * Reset rate limit for identifier
   */
  reset(identifier: string): void {
    rateLimitStore.delete(this.getKey(identifier));
  }

  /**
   * Get current status
   */
  getStatus(identifier: string): { count: number; resetAt: number } | null {
    return rateLimitStore.get(this.getKey(identifier)) || null;
  }

  /**
   * Cleanup on destroy
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    rateLimitStore.clear();
  }
}

// ============================================
// Default rate limiters
// ============================================

export const apiLimiter = new RateLimiter({
  interval: 60 * 1000, // 1 minute
  uniqueTokenPerInterval: 500,
});

export const authLimiter = new RateLimiter({
  interval: 15 * 60 * 1000, // 15 minutes
  uniqueTokenPerInterval: 100,
});

// ============================================
// Redis-based rate limiter (Production)
// ============================================

/**
 * For production deployment, use Redis:
 *
 * 1. Install: npm install @upstash/ratelimit @upstash/redis
 *
 * 2. Create lib/rate-limit-redis.ts:
 *
 * import { Ratelimit } from "@upstash/ratelimit"
 * import { Redis } from "@upstash/redis"
 *
 * const redis = new Redis({
 *   url: process.env.UPSTASH_REDIS_REST_URL!,
 *   token: process.env.UPSTASH_REDIS_REST_TOKEN!,
 * })
 *
 * export const apiLimiter = new Ratelimit({
 *   redis,
 *   limiter: Ratelimit.slidingWindow(100, "1 m"),
 *   analytics: true,
 * })
 *
 * export const authLimiter = new Ratelimit({
 *   redis,
 *   limiter: Ratelimit.slidingWindow(5, "15 m"),
 * })
 *
 * 3. Usage:
 *
 * const { success, remaining } = await apiLimiter.limit(identifier)
 *
 * Benefits of Redis:
 * - Distributed (works across multiple servers)
 * - Persistent (survives restarts)
 * - More accurate (atomic operations)
 * - Better performance at scale
 */

// ============================================
// Helper: Get identifier from request
// ============================================

export function getRequestIdentifier(
  request: NextRequest,
  userId?: string
): string | null {
  if (userId) {
    return `user:${userId}`;
  }

  const ip = getTrustedClientIp(request);
  if (ip) {
    return `ip:${ip}`;
  }
  return process.env.NODE_ENV === "production"
    ? null
    : "ip:local-development";
}
