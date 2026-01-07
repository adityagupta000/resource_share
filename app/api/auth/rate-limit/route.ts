// app/api/auth/rate-limit/route.ts
/**
 * Server-side rate limiting for authentication attempts
 * Prevents credential stuffing and brute force attacks
 */

import { NextRequest, NextResponse } from "next/server";

interface RateLimitRecord {
  count: number;
  resetAt: number;
  blocked: boolean;
  blockUntil?: number;
}

// In-memory store (use Redis in production)
const rateLimitStore = new Map<string, RateLimitRecord>();

const RATE_LIMITS = {
  // 5 failed login attempts per 15 minutes
  LOGIN: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 30 * 60 * 1000, // Block for 30 minutes after max attempts
  },
  // 3 signup attempts per hour
  SIGNUP: {
    maxAttempts: 3,
    windowMs: 60 * 60 * 1000,
    blockDurationMs: 60 * 60 * 1000,
  },
  // 3 password reset requests per hour
  PASSWORD_RESET: {
    maxAttempts: 3,
    windowMs: 60 * 60 * 1000,
    blockDurationMs: 60 * 60 * 1000,
  },
};

/**
 * Get rate limit key from request
 */
function getRateLimitKey(request: NextRequest, action: string): string {
  // Use IP address as identifier
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  return `auth:${action}:${ip}`;
}

/**
 * Check rate limit for authentication action
 */
export async function checkAuthRateLimit(
  request: NextRequest,
  action: "LOGIN" | "SIGNUP" | "PASSWORD_RESET"
): Promise<{ allowed: boolean; retryAfter?: number }> {
  const key = getRateLimitKey(request, action);
  const config = RATE_LIMITS[action];
  const now = Date.now();

  let record = rateLimitStore.get(key);

  // Clean up expired records periodically
  if (Math.random() < 0.01) {
    cleanupExpiredRecords();
  }

  // Check if currently blocked
  if (record?.blocked && record.blockUntil && record.blockUntil > now) {
    return {
      allowed: false,
      retryAfter: Math.ceil((record.blockUntil - now) / 1000),
    };
  }

  // Create new record or reset if window expired
  if (!record || record.resetAt < now) {
    record = {
      count: 1,
      resetAt: now + config.windowMs,
      blocked: false,
    };
    rateLimitStore.set(key, record);
    return { allowed: true };
  }

  // Increment counter
  record.count++;

  // Check if limit exceeded
  if (record.count > config.maxAttempts) {
    record.blocked = true;
    record.blockUntil = now + config.blockDurationMs;
    rateLimitStore.set(key, record);

    return {
      allowed: false,
      retryAfter: Math.ceil(config.blockDurationMs / 1000),
    };
  }

  rateLimitStore.set(key, record);
  return { allowed: true };
}

/**
 * Record successful authentication (reset counter)
 */
export function recordAuthSuccess(request: NextRequest, action: string): void {
  const key = getRateLimitKey(request, action);
  rateLimitStore.delete(key);
}

/**
 * Cleanup expired rate limit records
 */
function cleanupExpiredRecords(): void {
  const now = Date.now();
  for (const [key, record] of rateLimitStore.entries()) {
    if (
      record.resetAt < now &&
      (!record.blockUntil || record.blockUntil < now)
    ) {
      rateLimitStore.delete(key);
    }
  }
}

/**
 * API endpoint to check rate limit status
 * GET /api/auth/rate-limit?action=LOGIN
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") as
    | "LOGIN"
    | "SIGNUP"
    | "PASSWORD_RESET";

  if (!action || !RATE_LIMITS[action]) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const result = await checkAuthRateLimit(request, action);

  return NextResponse.json({
    allowed: result.allowed,
    retryAfter: result.retryAfter,
  });
}
