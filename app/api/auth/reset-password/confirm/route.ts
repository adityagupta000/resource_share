/**
 * Password Reset Confirmation Endpoint
 * Verifies token and updates password
 */

import { NextRequest, NextResponse } from "next/server";
import {
  resetPassword,
  StaffActionPasswordReuseError,
} from "@/lib/auth/self-hosted";
import { getCanonicalAppUrl } from "@/lib/email/service";
import { validatePasswordStrength } from "@/lib/auth/password-validation";
import { z } from "zod";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { randomUUID } from "node:crypto";
import {
  getSafeErrorCategory,
  logSafeError,
  logger,
} from "@/lib/logger";
import {
  AuthRequestBodyError,
  authRequestBodyErrorResponse,
  readAuthJson,
} from "@/lib/auth/request-body";

const resetConfirmSchema = z.object({
  token: z.string().min(32, "Invalid reset token"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .refine(
      (password) => validatePasswordStrength(password).isValid,
      "Password must meet the account password requirements",
    ),
});

/**
 * GET handler - redirects user to reset password form with token
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const appUrl = getCanonicalAppUrl();

  if (!token) {
    return NextResponse.redirect(
      new URL("/auth/reset-password?error=missing_token", appUrl),
    );
  }

  const resetUrl = new URL("/auth/reset-password", appUrl);
  resetUrl.searchParams.set("token", token);
  return NextResponse.redirect(resetUrl);
}

/**
 * POST handler - processes the password reset
 */
async function handleResetConfirmation(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "request_validation";

  try {
    // Parse request body
    const body = await readAuthJson(request);

    // Validate inputs
    const validationResult = resetConfirmSchema.safeParse(body);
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

    const { token, password } = validationResult.data;

    // Reset password
    stage = "password_update";
    const user = await resetPassword(token, password);

    if (!user) {
      return NextResponse.json(
        { error: "Invalid or expired reset token" },
        { status: 400 },
      );
    }

    logger.info("auth.password_reset.completed", {
      requestId,
      operation: "confirm_password_reset",
      stage: "complete",
    });

    // Return success
    return NextResponse.json(
      {
        success: true,
        message: "Password reset successful. You can now sign in with your new password.",
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AuthRequestBodyError) {
      return authRequestBodyErrorResponse(error);
    }
    if (error instanceof StaffActionPasswordReuseError) {
      return NextResponse.json(
        {
          error: error.message,
          fieldErrors: { password: error.message },
        },
        { status: 400 },
      );
    }

    logSafeError("auth.password_reset.confirmation_failed", error, {
      requestId,
      operation: "confirm_password_reset",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });

    return NextResponse.json(
      { error: "Password reset failed. Please request a new link and try again." },
      { status: 500 },
    );
  }
}

export const POST = withRateLimit(
  RATE_LIMITS.EMAIL_VERIFICATION,
  handleResetConfirmation,
);
