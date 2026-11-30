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

const resetRequestSchema = z.object({
  email: z.string().email("Invalid email address"),
});

async function handleResetRequest(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();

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

    console.log("[Auth] Password reset requested for:", email);

    // Request password reset
    const result = await requestPasswordReset(email);

    if (!result) {
      // Security: Don't reveal if email exists or not
      // Always return success to prevent email enumeration
      console.log("[Auth] Email not found, but returning success");
      return NextResponse.json(
        {
          success: true,
          message: "If an account with that email exists, a password reset link has been sent.",
        },
        { status: 200 },
      );
    }

    const { token, user } = result;

    // Get user name from profile
    const profileResult = await query(
      "SELECT name FROM profiles WHERE id = $1",
      [user.id]
    );

    const userName = profileResult.rows[0]?.name || 'User';

    // Send password reset email
    try {
      await sendPasswordResetEmail(email, userName, token);
      console.log("[Auth] Password reset email sent to:", email);
    } catch (emailError) {
      console.error("[Auth] Failed to send password reset email:", emailError);
      return NextResponse.json(
        { error: "Failed to send reset email. Please try again later." },
        { status: 500 },
      );
    }

    // Return success (generic message for security)
    return NextResponse.json(
      {
        success: true,
        message: "If an account with that email exists, a password reset link has been sent.",
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[Auth] Password reset request failed:", error);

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
