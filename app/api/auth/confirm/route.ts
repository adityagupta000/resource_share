/**
 * Email Confirmation Endpoint
 * Verifies email confirmation token and auto-logs in user
 */

import { NextRequest, NextResponse } from "next/server";
import { confirmEmailWithPassword } from "@/lib/auth/self-hosted";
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
import {
  AuthRequestBodyError,
  authRequestBodyErrorResponse,
  readAuthFormData,
  readAuthJson,
} from "@/lib/auth/request-body";

function confirmationFailure(
  request: NextRequest,
  status: number,
  error: string,
  token?: string,
) {
  if (request.headers.get("accept")?.includes("text/html")) {
    const url = new URL("/auth/sign-up-success", getCanonicalAppUrl());
    url.searchParams.set("error", "invalid_token");
    if (token) {
      url.searchParams.set("token", token);
    }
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
  const token = request.nextUrl.searchParams.get("token");

  try {
    if (!token) {
      return confirmationFailure(
        request,
        400,
        "Confirmation token is required",
      );
    }

    const contentType = request.headers.get("content-type") || "";
    const body: unknown = contentType.includes(
      "application/x-www-form-urlencoded",
    )
      ? await readAuthFormData(request)
      : await readAuthJson(request);
    const password =
      body instanceof FormData
        ? body.get("password")
        : typeof body === "object" && body !== null && "password" in body
          ? body.password
          : null;

    if (typeof password !== "string" || password.length === 0) {
      return confirmationFailure(
        request,
        400,
        "Current password is required",
        token,
      );
    }

    // Verify the signup password and atomically consume the token with the session.
    const confirmation = await confirmEmailWithPassword(
      token,
      password,
      getTrustedClientIp(request),
      request.headers.get("user-agent") || undefined,
    );

    if (!confirmation) {
      return confirmationFailure(
        request,
        400,
        "Invalid password or expired confirmation token",
        token,
      );
    }

    confirmationSucceeded = true;
    stage = "profile_lookup";

    // Get user profile for name
    let userName = "User";
    try {
      const profileResult = await query(
        "SELECT name FROM profiles WHERE id = $1",
        [confirmation.user.id],
      );
      userName = profileResult.rows[0]?.name || userName;
    } catch (profileError) {
      logSafeError("auth.email_confirmation.profile_lookup_failed", profileError, {
        requestId,
        operation: "confirm_email",
        stage,
        errorCategory: getSafeErrorCategory(profileError),
      });
    }

    // Send welcome email
    stage = "welcome_email";
    try {
      await sendWelcomeEmail(confirmation.user.email, userName);
    } catch (emailError) {
      logSafeError("auth.confirmation.welcome_email_failed", emailError, {
        requestId,
        operation: "confirm_email",
        stage,
        errorCategory: getSafeErrorCategory(emailError),
      });
    }

    const response = NextResponse.redirect(
      new URL("/dashboard", getCanonicalAppUrl()),
      303,
    );

    // Set session cookie
    setSessionCookie(response, confirmation.sessionToken);

    logger.info("auth.email_confirmation.completed", {
      requestId,
      operation: "confirm_email",
      stage: "complete",
    });

    return response;
  } catch (error) {
    if (error instanceof AuthRequestBodyError) {
      if (error.status === 413) {
        return authRequestBodyErrorResponse(error);
      }
      return confirmationFailure(request, 400, error.message, token || undefined);
    }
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
