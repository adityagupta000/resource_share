/**
 * Password Reset Confirmation Endpoint
 * Verifies token and updates password
 */

import { NextRequest, NextResponse } from "next/server";
import { resetPassword } from "@/lib/auth/self-hosted";
import { z } from "zod";

const resetConfirmSchema = z.object({
  token: z.string().min(32, "Invalid reset token"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character"),
});

/**
 * GET handler - redirects user to reset password form with token
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  // Use APP_URL to avoid 0.0.0.0 in redirect
  const appUrl = process.env.APP_URL || 'http://localhost:3000';

  if (!token) {
    return NextResponse.redirect(`${appUrl}/auth/reset-password?error=missing_token`);
  }

  // Redirect to the reset password page with token
  return NextResponse.redirect(`${appUrl}/auth/reset-password?token=${token}`);
}

/**
 * POST handler - processes the password reset
 */
export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();

    // Validate inputs
    const validationResult = resetConfirmSchema.safeParse(body);
    if (!validationResult.success) {
      const firstError = validationResult.error.errors[0];
      return NextResponse.json(
        { error: firstError.message || "Validation failed" },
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

    const errorMessage = error instanceof Error ? error.message : "Password reset failed";

    return NextResponse.json(
      { error: errorMessage },
      { status: 500 },
    );
  }
}
