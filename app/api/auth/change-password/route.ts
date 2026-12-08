import { NextRequest, NextResponse } from "next/server";
import {
  changePassword,
  StaffActionPasswordReuseError,
} from "@/lib/auth/self-hosted";
import { deleteSessionCookie } from "@/lib/auth/middleware";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { validatePasswordStrength } from "@/lib/auth/password-validation";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

const changePasswordSchema = z.object({
  current_password: z.string().min(1, "Current password is required"),
  new_password: z.string().min(1, "New password is required"),
});

const PASSWORD_POLICY_ERROR =
  "New password must be at least 8 characters and include uppercase, lowercase, number and special character";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const requestId = randomUUID();
  const rateLimit = await withAuthenticatedRateLimit(
    request,
    "password-change",
    5,
  );
  if (!rateLimit.success) {
    return rateLimit.response!;
  }

  const parsed = changePasswordSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Invalid password change",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  if (!validatePasswordStrength(parsed.data.new_password).isValid) {
    return NextResponse.json(
      {
        error: PASSWORD_POLICY_ERROR,
        fieldErrors: { new_password: PASSWORD_POLICY_ERROR },
      },
      { status: 400 },
    );
  }

  try {
    await changePassword(
      rateLimit.userId!,
      parsed.data.current_password,
      parsed.data.new_password,
    );

    const response = NextResponse.json({
      success: true,
      message: "Password changed. Please sign in again on this device.",
    });
    deleteSessionCookie(response);
    return response;
  } catch (error) {
    if (error instanceof StaffActionPasswordReuseError) {
      return NextResponse.json(
        {
          error: error.message,
          fieldErrors: { new_password: error.message },
        },
        { status: 400 },
      );
    }

    if (
      error instanceof Error &&
      error.message === "Current password is incorrect"
    ) {
      return NextResponse.json(
        {
          error: "Current password is incorrect",
          fieldErrors: { current_password: "Current password is incorrect" },
        },
        { status: 400 },
      );
    }

    logSafeError("auth.password_change.failed", error, {
      requestId,
      operation: "change_password",
      stage: "password_update",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Unable to change password. Please try again." },
      { status: 500 },
    );
  }
});

export const POST = handlePOST;
