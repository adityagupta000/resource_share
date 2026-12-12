/**
 * Self-Hosted Authentication: Sign In - Enterprise Grade
 * Rate-limited, audit-logged, IP-tracked authentication
 */

import { NextRequest, NextResponse } from "next/server";
import {
  AuthenticationDatabaseError,
  EmailNotConfirmedError,
  InvalidCredentialsError,
  signIn,
} from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import { loginSchema } from "@/lib/validation";
import { query } from "@/lib/database/client";
import {
  getTrustedClientIp,
  withRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
import { SecurityLog } from "@/lib/security/audit-log";
import { randomUUID } from "node:crypto";
import {
  getSafeErrorCategory,
  logSafeError,
} from "@/lib/logger";
import {
  AuthRequestBodyError,
  authRequestBodyErrorResponse,
  readAuthJson,
} from "@/lib/auth/request-body";

async function writeAuditBestEffort(
  eventType: string,
  write: () => Promise<void>,
  requestId: string,
) {
  try {
    await write();
  } catch (error) {
    logSafeError("auth.login.audit_telemetry_failed", error, {
      requestId,
      operation: "signin",
      stage: "audit_write",
      eventType,
      errorCategory: getSafeErrorCategory(error),
    });
  }
}

async function handleSignIn(request: NextRequest) {
  const requestId = randomUUID();
  const ipAddress = getTrustedClientIp(request);
  const userAgent = request.headers.get("user-agent") || undefined;
  let auditEmail: string | undefined;

  try {
    const body = await readAuthJson(request);

    // Validate inputs using schema
    const validationResult = loginSchema.safeParse(body);
    if (!validationResult.success) {
      const firstError = validationResult.error.issues[0];
      return NextResponse.json(
        {
          error: firstError.message || "Validation failed",
          fieldErrors: validationResult.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { email, password } = validationResult.data;
    auditEmail = email;

    // Sign in with self-hosted auth
    const { user, token } = await signIn(email, password, ipAddress, userAgent);

    await writeAuditBestEffort(
      "login_success",
      () => SecurityLog.loginSuccess(user.id, ipAddress, userAgent),
      requestId,
    );

    // Update last login timestamp in profiles (fire and forget)
    query(
      "UPDATE profiles SET last_login = NOW() WHERE id = $1",
      [user.id]
    ).catch((error) =>
      logSafeError("auth.login.last_login_update_failed", error, {
        requestId,
        operation: "signin",
        stage: "last_login_update",
        errorCategory: getSafeErrorCategory(error),
      }),
    );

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
    logSafeError("auth.login.failed", error, {
      requestId,
      operation: "signin",
      stage: "authentication",
      errorCategory: getSafeErrorCategory(error),
    });

    if (error instanceof AuthRequestBodyError) {
      await writeAuditBestEffort(
        "login_request_invalid",
        () => SecurityLog.loginRequestInvalid(ipAddress),
        requestId,
      );
      return authRequestBodyErrorResponse(error);
    }

    if (error instanceof InvalidCredentialsError) {
      await writeAuditBestEffort(
        "login_failed",
        () => SecurityLog.loginFailed(auditEmail, ipAddress, "invalid_credentials"),
        requestId,
      );
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 },
      );
    }
    if (error instanceof EmailNotConfirmedError) {
      await writeAuditBestEffort(
        "login_failed",
        () => SecurityLog.loginFailed(auditEmail, ipAddress, "email_not_confirmed"),
        requestId,
      );
      return NextResponse.json(
        {
          error: "Email confirmation required",
          resend_available: true,
        },
        { status: 403 },
      );
    }
    if (error instanceof AuthenticationDatabaseError) {
      await writeAuditBestEffort(
        "login_database_failure",
        () => SecurityLog.loginDatabaseFailure(auditEmail, ipAddress),
        requestId,
      );
      return NextResponse.json(
        { error: "Authentication service unavailable" },
        { status: 503 },
      );
    }

    await writeAuditBestEffort("login_service_failure", () =>
      SecurityLog.loginServiceFailure(
        auditEmail,
        ipAddress,
        getSafeErrorCategory(error),
      ),
      requestId,
    );
    return NextResponse.json(
      { error: "Authentication service unavailable" },
      { status: 503 },
    );
  }
}

// Export with rate limiting: 5 attempts per 15 minutes
export const POST = withRateLimit(RATE_LIMITS.LOGIN, handleSignIn, "sign-in");
