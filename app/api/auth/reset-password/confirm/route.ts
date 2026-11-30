/**
 * Password Reset Confirmation Endpoint
 * Verifies token and updates password
 */

import { NextRequest, NextResponse } from "next/server";
import { resetPassword } from "@/lib/auth/self-hosted";
import { getCanonicalAppUrl } from "@/lib/email/service";
import { validatePasswordStrength } from "@/lib/auth/password-validation";
import { z } from "zod";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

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
  try {
    // Parse request body
    const body = await request.json();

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

    console.log("[Auth] Attempting password reset");

    // Reset password
    const user = await resetPassword(token, password);

    if (!user) {
      return NextResponse.json(
        { error: "Invalid or expired reset token" },
        { status: 400 },
      );
    }

    console.log("[Auth] Password reset successful for user:", user.id);

    // Return success
    return NextResponse.json(
      {
        success: true,
        message: "Password reset successful. You can now sign in with your new password.",
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[Auth] Password reset confirmation failed:", error);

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
