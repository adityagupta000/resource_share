// lib/rate-limit.ts - FIXED VERSION
/**
 * Production-ready rate limiter with automatic cleanup
 * For production, migrate to Redis using @upstash/ratelimit
 */

import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { getTrustedClientIp } from "@/lib/security/rate-limit";

interface RateLimitRecord {
  key: string;
  count: number;
  resetAt: number;
  heapIndex: number;
}

type RateLimitStore = Map<string, RateLimitRecord>;

export interface RateLimitConfig {
  interval: number; // Time window in milliseconds
  uniqueTokenPerInterval: number; // Max requests per interval
}

export class RateLimiter {
  private config: RateLimitConfig;
  private readonly rateLimitStore: RateLimitStore = new Map();
  private readonly expiryHeap: RateLimitRecord[] = [];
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

    let record = this.rateLimitStore.get(key);
    if (record && record.resetAt <= now) {
      this.removeRecord(record);
      record = undefined;
    }

    if (!record) {
      this.cleanupExpired(now);
      if (
        !this.rateLimitStore.has(key) &&
        this.rateLimitStore.size >= this.config.uniqueTokenPerInterval
      ) {
        const nextResetAt = this.expiryHeap[0]?.resetAt ?? now + this.config.interval;
        return {
          success: false,
          remaining: 0,
          retryAfter: Math.max(1, Math.ceil((nextResetAt - now) / 1000)),
        };
      }

      const newRecord: RateLimitRecord = {
        key,
        count: 1,
        resetAt: now + this.config.interval,
        heapIndex: -1,
      };
      this.rateLimitStore.set(key, newRecord);
      this.insertExpiryRecord(newRecord);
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

    while (this.expiryHeap[0]?.resetAt <= now) {
      this.removeRecord(this.expiryHeap[0]);
      cleaned++;
    }

    if (cleaned > 0 && process.env.NODE_ENV === "development") {
      console.log(`[RateLimiter] Cleaned ${cleaned} expired entries`);
    }
  }

  private insertExpiryRecord(record: RateLimitRecord): void {
    record.heapIndex = this.expiryHeap.length;
    this.expiryHeap.push(record);
    this.bubbleUp(record.heapIndex);
  }

  private removeRecord(record: RateLimitRecord): void {
    if (this.rateLimitStore.get(record.key) === record) {
      this.rateLimitStore.delete(record.key);
    }

    const index = record.heapIndex;
    if (index < 0 || this.expiryHeap[index] !== record) {
      return;
    }

    const last = this.expiryHeap.pop();
    record.heapIndex = -1;
    if (!last || index === this.expiryHeap.length) {
      return;
    }

    this.expiryHeap[index] = last;
    last.heapIndex = index;
    if (!this.bubbleUp(index)) {
      this.bubbleDown(last.heapIndex);
    }
  }

  private bubbleUp(startIndex: number): boolean {
    let index = startIndex;
    let moved = false;
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      if (this.expiryHeap[parentIndex].resetAt <= this.expiryHeap[index].resetAt) {
        break;
      }
      this.swapHeapRecords(parentIndex, index);
      index = parentIndex;
      moved = true;
    }
    return moved;
  }

  private bubbleDown(startIndex: number): void {
    let index = startIndex;
    while (true) {
      const leftIndex = index * 2 + 1;
      const rightIndex = leftIndex + 1;
      let earliestIndex = index;

      if (
        leftIndex < this.expiryHeap.length &&
        this.expiryHeap[leftIndex].resetAt <
          this.expiryHeap[earliestIndex].resetAt
      ) {
        earliestIndex = leftIndex;
      }
      if (
        rightIndex < this.expiryHeap.length &&
        this.expiryHeap[rightIndex].resetAt <
          this.expiryHeap[earliestIndex].resetAt
      ) {
        earliestIndex = rightIndex;
      }
      if (earliestIndex === index) {
        return;
      }

      this.swapHeapRecords(index, earliestIndex);
      index = earliestIndex;
    }
  }

  private swapHeapRecords(leftIndex: number, rightIndex: number): void {
    const leftRecord = this.expiryHeap[leftIndex];
    const rightRecord = this.expiryHeap[rightIndex];
    this.expiryHeap[leftIndex] = rightRecord;
    this.expiryHeap[rightIndex] = leftRecord;
    rightRecord.heapIndex = leftIndex;
    leftRecord.heapIndex = rightIndex;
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
    const record = this.rateLimitStore.get(this.getKey(identifier));
    if (record) {
      this.removeRecord(record);
    }
  }

  /**
   * Get current status
   */
  getStatus(identifier: string): { count: number; resetAt: number } | null {
    return this.rateLimitStore.get(this.getKey(identifier)) || null;
  }

  /**
   * Cleanup on destroy
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.rateLimitStore.clear();
    this.expiryHeap.length = 0;
  }
}

// ============================================
// Default rate limiters
// ============================================

export const apiLimiter = new RateLimiter({
  interval: 60 * 1000, // 1 minute
  uniqueTokenPerInterval: 10000,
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
