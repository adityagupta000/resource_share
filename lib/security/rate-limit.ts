/**
 * Anonymous fixed windows live in this process and reset on restart.
 * Replicas have independent counters. Sign-in has its own IP pool so
 * exhaustion of the shared route pool cannot block new sign-in clients.
 * The ingress must overwrite the selected header with the verified client IP.
 */
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
}

interface RateLimitRecord {
  key: string;
  count: number;
  resetAt: number;
  heapIndex: number;
}

export const MAX_RATE_LIMIT_ENTRIES = 10_000;
export const MAX_SIGN_IN_RATE_LIMIT_ENTRIES = 5_000;
const CLIENT_IP_HEADER = "x-campusconnect-client-ip";
const RENDER_CLIENT_IP_HEADER = "cf-connecting-ip";
const MAX_PATH_KEY_LENGTH = 256;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

export type RateLimitScope = "shared" | "sign-in";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfter?: number;
  identityAvailable: boolean;
  capacityExceeded?: boolean;
}

export interface AnonymousRateLimitCapacities {
  shared: number;
  signIn: number;
}

class BoundedRateLimitStore {
  private readonly records = new Map<string, RateLimitRecord>();
  private readonly expiryHeap: RateLimitRecord[] = [];

  constructor(private readonly capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new RangeError("Rate limit capacity must be a positive safe integer.");
    }
  }

  check(
    key: string,
    config: RateLimitConfig,
    now: number,
  ): RateLimitResult {
    let record = this.records.get(key);
    if (record && record.resetAt <= now) {
      this.removeRecord(record);
      record = undefined;
    }

    if (!record) {
      this.cleanupExpired(now);
      if (this.records.size >= this.capacity) {
        const nextResetAt = this.expiryHeap[0]?.resetAt ?? now + config.windowMs;
        return {
          allowed: false,
          remaining: 0,
          resetAt: nextResetAt,
          retryAfter: Math.max(1, Math.ceil((nextResetAt - now) / 1000)),
          identityAvailable: true,
          capacityExceeded: true,
        };
      }

      const newRecord: RateLimitRecord = {
        key,
        count: 1,
        resetAt: now + config.windowMs,
        heapIndex: -1,
      };
      this.records.set(key, newRecord);
      this.insertExpiryRecord(newRecord);
      return {
        allowed: true,
        remaining: config.maxRequests - 1,
        resetAt: newRecord.resetAt,
        identityAvailable: true,
      };
    }

    record.count++;
    const remaining = Math.max(0, config.maxRequests - record.count);
    const allowed = record.count <= config.maxRequests;
    return {
      allowed,
      remaining,
      resetAt: record.resetAt,
      retryAfter: allowed
        ? undefined
        : Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
      identityAvailable: true,
    };
  }

  cleanupExpired(now: number): number {
    let cleaned = 0;
    while (this.expiryHeap[0]?.resetAt <= now) {
      this.removeRecord(this.expiryHeap[0]);
      cleaned++;
    }
    return cleaned;
  }

  private insertExpiryRecord(record: RateLimitRecord): void {
    record.heapIndex = this.expiryHeap.length;
    this.expiryHeap.push(record);
    this.bubbleUp(record.heapIndex);
  }

  private removeRecord(record: RateLimitRecord): void {
    if (this.records.get(record.key) === record) {
      this.records.delete(record.key);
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
}

function getIpv4Bytes(address: string): number[] {
  return address.split(".").map(Number);
}

function parseIpv6Words(address: string): number[] {
  let expandedAddress = address.toLowerCase();
  if (expandedAddress.includes(".")) {
    const lastColon = expandedAddress.lastIndexOf(":");
    const ipv4Tail = expandedAddress.slice(lastColon + 1);
    const [firstOctet, secondOctet, thirdOctet, fourthOctet] =
      getIpv4Bytes(ipv4Tail);
    const firstWord = ((firstOctet << 8) | secondOctet).toString(16);
    const secondWord = ((thirdOctet << 8) | fourthOctet).toString(16);
    expandedAddress = `${expandedAddress.slice(0, lastColon)}:${firstWord}:${secondWord}`;
  }

  const compressionIndex = expandedAddress.indexOf("::");
  if (compressionIndex < 0) {
    return expandedAddress.split(":").map((word) => Number.parseInt(word, 16));
  }

  const leftText = expandedAddress.slice(0, compressionIndex);
  const rightText = expandedAddress.slice(compressionIndex + 2);
  const leftWords = leftText
    ? leftText.split(":").map((word) => Number.parseInt(word, 16))
    : [];
  const rightWords = rightText
    ? rightText.split(":").map((word) => Number.parseInt(word, 16))
    : [];
  const zeroCount = 8 - leftWords.length - rightWords.length;
  return [...leftWords, ...Array<number>(zeroCount).fill(0), ...rightWords];
}

function getLimiterIpKey(address: string): string {
  if (isIP(address) === 4) {
    return `ip:${address}`;
  }

  const words = parseIpv6Words(address);
  if (
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0xffff
  ) {
    const octets = [
      words[6] >> 8,
      words[6] & 0xff,
      words[7] >> 8,
      words[7] & 0xff,
    ];
    return `ip:${octets.join(".")}`;
  }

  const network = words
    .slice(0, 4)
    .map((word) => word.toString(16))
    .join(":");
  return `ipv6/64:${network}`;
}

export function getTrustedClientIp(request: NextRequest): string | undefined {
  const header =
    process.env.TRUSTED_CLIENT_IP_SOURCE === "render"
      ? RENDER_CLIENT_IP_HEADER
      : CLIENT_IP_HEADER;
  const value = request.headers.get(header)?.trim();
  return value && isIP(value) ? value : undefined;
}

export function createAnonymousRateLimiter(
  capacities: AnonymousRateLimitCapacities,
) {
  const sharedPool = new BoundedRateLimitStore(capacities.shared);
  const signInPool = new BoundedRateLimitStore(capacities.signIn);

  function checkRateLimit(
    request: NextRequest,
    config: RateLimitConfig,
    scope: RateLimitScope = "shared",
  ): RateLimitResult {
    const now = Date.now();
    const trustedIp = getTrustedClientIp(request);
    const localDevelopment = process.env.NODE_ENV !== "production";

    if (!trustedIp && !localDevelopment) {
      return {
        allowed: false,
        remaining: 0,
        resetAt: now,
        identityAvailable: false,
      };
    }

    const clientId = trustedIp
      ? getLimiterIpKey(trustedIp)
      : "local-development";
    const pool = scope === "sign-in" ? signInPool : sharedPool;
    if (scope === "sign-in") {
      return pool.check(clientId, config, now);
    }

    const pathname = request.nextUrl.pathname;
    const routeKey =
      pathname.length <= MAX_PATH_KEY_LENGTH
        ? pathname
        : createHash("sha256").update(pathname).digest("hex");
    return pool.check(`${routeKey}:${clientId}`, config, now);
  }

  function withRateLimit(
    config: RateLimitConfig,
    handler: (request: NextRequest, context?: any) => Promise<Response>,
    scope: RateLimitScope = "shared",
  ) {
    return async (request: NextRequest, context?: any) => {
      const result = checkRateLimit(request, config, scope);

      if (!result.identityAvailable || result.capacityExceeded) {
        return new Response(
          JSON.stringify({ error: "Rate limiting is temporarily unavailable" }),
          {
            status: 503,
            headers: {
              "Content-Type": "application/json",
              ...(result.retryAfter
                ? { "Retry-After": result.retryAfter.toString() }
                : {}),
            },
          },
        );
      }

      if (!result.allowed) {
        return new Response(
          JSON.stringify({
            error: "Too many requests",
            message: `Rate limit exceeded. Please try again in ${result.retryAfter} seconds.`,
            retryAfter: result.retryAfter,
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": result.retryAfter?.toString() || "60",
              "X-RateLimit-Limit": config.maxRequests.toString(),
              "X-RateLimit-Remaining": "0",
              "X-RateLimit-Reset": result.resetAt.toString(),
            },
          },
        );
      }

      const response = await handler(request, context);

      response.headers.set("X-RateLimit-Limit", config.maxRequests.toString());
      response.headers.set("X-RateLimit-Remaining", result.remaining.toString());
      response.headers.set("X-RateLimit-Reset", result.resetAt.toString());

      return response;
    };
  }

  function cleanupExpiredEntries(now: number): number {
    return sharedPool.cleanupExpired(now) + signInPool.cleanupExpired(now);
  }

  return { checkRateLimit, withRateLimit, cleanupExpiredEntries };
}

/**
 * Rate limit configurations for different endpoints
 */
export const RATE_LIMITS = {
  // Auth endpoints - strict limits
  LOGIN: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5, // 5 attempts per 15 minutes
  },
  SIGNUP: {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 3, // 3 signups per hour per IP
  },
  PASSWORD_RESET: {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 3, // 3 reset requests per hour
  },
  EMAIL_VERIFICATION: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5, // 5 attempts per 15 minutes
  },
  // API endpoints - moderate limits
  API_MUTATION: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 30, // 30 mutations per minute
  },
  API_QUERY: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 100, // 100 queries per minute
  },

  // Upload endpoints - very strict
  FILE_UPLOAD: {
    windowMs: 60 * 60 * 1000, // 1 hour
    maxRequests: 50, // 50 uploads per hour
  },
} as const;

const anonymousRateLimiter = createAnonymousRateLimiter({
  shared: MAX_RATE_LIMIT_ENTRIES,
  signIn: MAX_SIGN_IN_RATE_LIMIT_ENTRIES,
});

const cleanupInterval = setInterval(() => {
  const cleaned = anonymousRateLimiter.cleanupExpiredEntries(Date.now());
  if (cleaned > 0 && process.env.NODE_ENV === "development") {
    console.log(`[RateLimit] Cleaned ${cleaned} expired entries`);
  }
}, CLEANUP_INTERVAL_MS);
cleanupInterval.unref?.();

export function checkRateLimit(
  request: NextRequest,
  config: RateLimitConfig,
  scope?: RateLimitScope,
): RateLimitResult {
  return anonymousRateLimiter.checkRateLimit(request, config, scope);
}

/**
 * Wrapper for rate-limited API routes
 */
export function withRateLimit(
  config: RateLimitConfig,
  handler: (request: NextRequest, context?: any) => Promise<Response>,
  scope?: RateLimitScope,
) {
  return anonymousRateLimiter.withRateLimit(config, handler, scope);
}
