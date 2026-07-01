/**
 * Self-Hosted Authentication: Sign In - Enterprise Grade
 * Rate-limited, audit-logged, IP-tracked authentication
 */

import { NextRequest, NextResponse } from "next/server";
import { signIn } from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import { loginSchema } from "@/lib/validation";
import { query } from "@/lib/database/client";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { SecurityLog } from "@/lib/security/audit-log";

async function handleSignIn(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();

    // Validate inputs using schema
    const validationResult = loginSchema.safeParse(body);
    if (!validationResult.success) {
      const firstError = validationResult.error.errors[0];
      return NextResponse.json(
        { error: firstError.message || "Validation failed" },
        { status: 400 },
      );
    }

    const { email, password } = validationResult.data;

    console.log("[Auth] Attempting login for:", email);

    // Get IP address and user agent for session tracking
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    // Sign in with self-hosted auth
    const { user, session, token } = await signIn(email, password, ipAddress, userAgent);

    console.log("[Auth] Login successful for user:", user.id);

    // Security audit log - login success
    await SecurityLog.loginSuccess(user.id, ipAddress, userAgent);

    // Update last login timestamp in profiles (fire and forget)
    query(
      "UPDATE profiles SET last_login = NOW() WHERE id = $1",
      [user.id]
    ).catch((err) => console.warn("[Auth] Failed to update last login:", err));

    // Create response with session cookie
    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
        },
        message: "Login successful",
      },
      { status: 200 },
    );

    // Set session cookie (httpOnly, secure in production)
    setSessionCookie(response, token);

    return response;
  } catch (error) {
    console.error("[Auth] Login failed:", error);

    // Get IP for audit log
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined;

    // Security audit log - login failed
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";
    const email = (await request.json().catch(() => ({}))).email || 'unknown';

    await SecurityLog.loginFailed(email, ipAddress, errorMessage);

    return NextResponse.json(
      { error: errorMessage },
      { status: errorMessage.includes('Invalid') ? 401 : 500 },
    );
  }
}

// Export with rate limiting: 5 attempts per 15 minutes
export const POST = withRateLimit(RATE_LIMITS.LOGIN, handleSignIn);
