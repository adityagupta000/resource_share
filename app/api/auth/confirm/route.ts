/**
 * Email Confirmation Endpoint
 * Verifies email confirmation token and auto-logs in user
 */

import { NextRequest, NextResponse } from "next/server";
import {
  confirmEmail,
  createUserSession,
} from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import {
  getCanonicalAppUrl,
  sendWelcomeEmail,
} from "@/lib/email/service";
import { query } from "@/lib/database/client";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

function confirmationFailure(
  request: NextRequest,
  status: number,
  error: string,
) {
  if (request.headers.get("accept")?.includes("text/html")) {
    const url = new URL("/auth/sign-up-success", getCanonicalAppUrl());
    url.searchParams.set("error", "invalid_token");
    return NextResponse.redirect(url, 303);
  }

  return NextResponse.json({ error }, { status });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const appUrl = getCanonicalAppUrl();
  if (!token) {
    return NextResponse.redirect(
      new URL("/auth/sign-up-success?error=missing_token", appUrl),
    );
  }
  const confirmationUrl = new URL("/auth/sign-up-success", appUrl);
  confirmationUrl.searchParams.set("token", token);
  return NextResponse.redirect(
    confirmationUrl,
  );
}

async function handleConfirmation(request: NextRequest) {
  let confirmationSucceeded = false;
  const appUrl = getCanonicalAppUrl();

  try {
    const token = request.nextUrl.searchParams.get("token");

    if (!token) {
      return confirmationFailure(
        request,
        400,
        "Confirmation token is required",
      );
    }

    console.log("[Auth] Confirming email with token");

    // Confirm email
    const user = await confirmEmail(token);

    if (!user) {
      return confirmationFailure(
        request,
        400,
        "Invalid or expired confirmation token",
      );
    }

    confirmationSucceeded = true;
    console.log("[Auth] Email confirmed for user:", user.id);

    // Get user profile for name
    const profileResult = await query(
      "SELECT name FROM profiles WHERE id = $1",
      [user.id]
    );

    const userName = profileResult.rows[0]?.name || 'User';

    // Send welcome email
    try {
      await sendWelcomeEmail(user.email, userName);
      console.log("[Auth] Welcome email sent to:", user.email);
    } catch (emailError) {
      console.error("[Auth] Failed to send welcome email:", emailError);
    }

    // Auto-login: Get password from database and sign in
    // Actually, we can't do that without the password. Let's just redirect to signin.
    // Or we can create a session directly...

    // Create session directly
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    // We need to create a session manually since we don't have the password
    const { token: jwt } = await createUserSession(
      user.id,
      user.email,
      ipAddress,
      userAgent,
    );

    const response = NextResponse.redirect(
      new URL("/dashboard", getCanonicalAppUrl()),
      303,
    );

    // Set session cookie
    setSessionCookie(response, jwt);

    return response;
  } catch (error) {
    console.error("[Auth] Email confirmation failed:", error);

    if (confirmationSucceeded) {
      return NextResponse.redirect(
        new URL("/auth/sign-up-success?confirmed=1", appUrl),
        303,
      );
    }

    return confirmationFailure(
      request,
      500,
      "Confirmation failed. The link may be expired or already used.",
    );
  }
}

export const POST = withRateLimit(
  RATE_LIMITS.EMAIL_VERIFICATION,
  handleConfirmation,
);
