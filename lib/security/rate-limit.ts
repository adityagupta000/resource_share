/**
 * Rate Limiting - Enterprise Grade
 * Prevents brute force attacks and API abuse
 */

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { NextRequest } from "next/server";

interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

export const MAX_RATE_LIMIT_ENTRIES = 10_000;
const CLIENT_IP_HEADER = "x-campusconnect-client-ip";
const RENDER_CLIENT_IP_HEADER = "cf-connecting-ip";
const MAX_PATH_KEY_LENGTH = 256;
const store = new Map<string, RateLimitRecord>();

// Clean up old entries every 5 minutes
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  cleanupExpiredEntries(now);
}, 5 * 60 * 1000);
cleanupInterval.unref?.();

function cleanupExpiredEntries(now: number): void {
  for (const [key, record] of store) {
    if (record.resetAt <= now) {
      store.delete(key);
    }
  }
}

export function getTrustedClientIp(request: NextRequest): string | undefined {
  const header =
    process.env.TRUSTED_CLIENT_IP_SOURCE === "render"
      ? RENDER_CLIENT_IP_HEADER
      : CLIENT_IP_HEADER;
  const value = request.headers.get(header)?.trim();
  return value && isIP(value) ? value : undefined;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfter?: number;
  identityAvailable: boolean;
  capacityExceeded?: boolean;
}

export function checkRateLimit(
  request: NextRequest,
  config: RateLimitConfig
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

  const clientId = trustedIp ? `ip:${trustedIp}` : "local-development";
  const pathname = request.nextUrl.pathname;
  const routeKey =
    pathname.length <= MAX_PATH_KEY_LENGTH
      ? pathname
      : createHash("sha256").update(pathname).digest("hex");
  const storeKey = `${routeKey}:${clientId}`;
  let record = store.get(storeKey);

  if (!record || record.resetAt <= now) {
    if (!store.has(storeKey) && store.size >= MAX_RATE_LIMIT_ENTRIES) {
      cleanupExpiredEntries(now);
      if (store.size >= MAX_RATE_LIMIT_ENTRIES) {
        const nextResetAt = Math.min(
          ...Array.from(store.values(), ({ resetAt }) => resetAt),
        );
        return {
          allowed: false,
          remaining: 0,
          resetAt: nextResetAt,
          retryAfter: Math.max(1, Math.ceil((nextResetAt - now) / 1000)),
          identityAvailable: true,
          capacityExceeded: true,
        };
      }
    }

    record = {
      count: 1,
      resetAt: now + config.windowMs,
    };
    store.set(storeKey, record);

    return {
      allowed: true,
      remaining: config.maxRequests - 1,
      resetAt: record.resetAt,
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
    retryAfter: allowed ? undefined : Math.ceil((record.resetAt - now) / 1000),
    identityAvailable: true,
  };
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

/**
 * Wrapper for rate-limited API routes
 */
export function withRateLimit(
  config: RateLimitConfig,
  handler: (request: NextRequest, context?: any) => Promise<Response>
) {
  return async (request: NextRequest, context?: any) => {
    const result = checkRateLimit(request, config);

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
          error: 'Too many requests',
          message: `Rate limit exceeded. Please try again in ${result.retryAfter} seconds.`,
          retryAfter: result.retryAfter,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': result.retryAfter?.toString() || '60',
            'X-RateLimit-Limit': config.maxRequests.toString(),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': result.resetAt.toString(),
          },
        }
      );
    }

    // Add rate limit headers to response
    const response = await handler(request, context);

    response.headers.set('X-RateLimit-Limit', config.maxRequests.toString());
    response.headers.set('X-RateLimit-Remaining', result.remaining.toString());
    response.headers.set('X-RateLimit-Reset', result.resetAt.toString());

    return response;
  };
}
