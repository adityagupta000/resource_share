/**
 * Password Reset Request Endpoint
 * Generates reset token and sends email
 */

import { NextRequest, NextResponse } from "next/server";
import { requestPasswordReset } from "@/lib/auth/self-hosted";
import { sendPasswordResetEmail } from "@/lib/email/service";
import { query } from "@/lib/database/client";
import { z } from "zod";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { emailAddressSchema } from "@/lib/auth/email-normalization";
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

const resetRequestSchema = z.object({
  email: emailAddressSchema,
});

function genericResetResponse() {
  return NextResponse.json(
    {
      success: true,
      message: "If an account with that email exists, a password reset link has been sent.",
    },
    { status: 200 },
  );
}

async function handleResetRequest(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "request_validation";

  try {
    // Parse request body
    const body = await readAuthJson(request);

    // Validate inputs
    const validationResult = resetRequestSchema.safeParse(body);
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

    const { email } = validationResult.data;

    // Request password reset
    stage = "token_generation";
    const result = await requestPasswordReset(email);

    if (!result) {
      return genericResetResponse();
    }

    const { token, user } = result;

    let userName = "User";
    try {
      stage = "profile_lookup";
      const profileResult = await query(
        "SELECT name FROM profiles WHERE id = $1",
        [user.id],
      );
      userName = profileResult.rows[0]?.name || userName;
    } catch (profileError) {
      logSafeError("auth.password_reset.profile_lookup_failed", profileError, {
        requestId,
        operation: "request_password_reset",
        stage,
        errorCategory: getSafeErrorCategory(profileError),
      });
    }

    stage = "reset_email";
    try {
      await sendPasswordResetEmail(user.email, userName, token);
    } catch (emailError) {
      logSafeError("auth.password_reset.email_delivery_failed", emailError, {
        requestId,
        operation: "request_password_reset",
        stage,
        errorCategory: getSafeErrorCategory(emailError),
        count: 1,
      });
    }

    return genericResetResponse();
  } catch (error) {
    logSafeError("auth.password_reset.request_failed", error, {
      requestId,
      operation: "request_password_reset",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });
    if (error instanceof AuthRequestBodyError) {
      return authRequestBodyErrorResponse(error);
    }

    return NextResponse.json(
      { error: "Failed to process password reset request" },
      { status: 500 },
    );
  }
}

export const POST = withRateLimit(
  RATE_LIMITS.PASSWORD_RESET,
  handleResetRequest,
);
