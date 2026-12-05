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
import {
  getTrustedClientIp,
  withRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
import { randomUUID } from "node:crypto";
import {
  getSafeErrorCategory,
  logSafeError,
  logger,
} from "@/lib/logger";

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
  const requestId = randomUUID();
  let stage = "token_verification";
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
    stage = "profile_lookup";

    // Get user profile for name
    const profileResult = await query(
      "SELECT name FROM profiles WHERE id = $1",
      [user.id]
    );

    const userName = profileResult.rows[0]?.name || 'User';

    // Send welcome email
    stage = "welcome_email";
    try {
      await sendWelcomeEmail(user.email, userName);
    } catch (emailError) {
      logSafeError("auth.confirmation.welcome_email_failed", emailError, {
        requestId,
        operation: "confirm_email",
        stage,
        errorCategory: getSafeErrorCategory(emailError),
      });
    }

    // Auto-login: Get password from database and sign in
    // Actually, we can't do that without the password. Let's just redirect to signin.
    // Or we can create a session directly...

    // Create session directly
    const ipAddress = getTrustedClientIp(request);
    const userAgent = request.headers.get('user-agent') || undefined;

    // We need to create a session manually since we don't have the password
    stage = "session_creation";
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

    logger.info("auth.email_confirmation.completed", {
      requestId,
      operation: "confirm_email",
      stage: "complete",
    });

    return response;
  } catch (error) {
    logSafeError("auth.email_confirmation.failed", error, {
      requestId,
      operation: "confirm_email",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });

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
