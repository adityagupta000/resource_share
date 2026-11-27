/**
 * Rate Limiting - Enterprise Grade
 * Prevents brute force attacks and API abuse
 */

import { NextRequest } from 'next/server';

interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
}

interface RateLimitStore {
  [key: string]: {
    count: number;
    resetAt: number;
  };
}

// In-memory store (for production, use Redis)
const store: RateLimitStore = {};

// Clean up old entries every 5 minutes
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  Object.keys(store).forEach(key => {
    if (store[key].resetAt < now) {
      delete store[key];
    }
  });
}, 5 * 60 * 1000);
cleanupInterval.unref();

/**
 * Get client identifier from request
 */
function getClientId(request: NextRequest): string {
  // The edge proxy must overwrite x-campusconnect-client-ip.
  // Do not trust raw forwarded chains or user-agent strings as quota identity.
  const ip =
    request.headers.get("x-campusconnect-client-ip")?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
  return `ip:${ip}`.substring(0, 100);
}

/**
 * Check if request should be rate limited
 */
export function checkRateLimit(
  request: NextRequest,
  config: RateLimitConfig
): { allowed: boolean; remaining: number; resetAt: number; retryAfter?: number } {
  const clientId = getClientId(request);
  const storeKey = `${request.nextUrl.pathname}:${clientId}`;
  const now = Date.now();

  // Initialize or get existing record
  if (!store[storeKey] || store[storeKey].resetAt < now) {
    store[storeKey] = {
      count: 1,
      resetAt: now + config.windowMs,
    };

    return {
      allowed: true,
      remaining: config.maxRequests - 1,
      resetAt: store[storeKey].resetAt,
    };
  }

  // Increment count
  store[storeKey].count++;

  const remaining = Math.max(0, config.maxRequests - store[storeKey].count);
  const allowed = store[storeKey].count <= config.maxRequests;

  return {
    allowed,
    remaining,
    resetAt: store[storeKey].resetAt,
    retryAfter: allowed ? undefined : Math.ceil((store[storeKey].resetAt - now) / 1000),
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
