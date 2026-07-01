/**
 * Self-Hosted Authentication: Sign Up
 * User registration with email confirmation
 */

import { NextRequest, NextResponse } from "next/server";
import { signUp } from "@/lib/auth/self-hosted";
import { sendConfirmationEmail } from "@/lib/email/service";
import { z } from "zod";

// Signup validation schema
const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character"),
  name: z.string().min(2, "Name must be at least 2 characters"),
  roll_number: z.string().optional(),
  branch: z.string().optional(),
  semester: z.number().min(1).max(8).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();

    // Validate inputs
    const validationResult = signupSchema.safeParse(body);
    if (!validationResult.success) {
      const firstError = validationResult.error.errors[0];
      return NextResponse.json(
        { error: firstError.message || "Validation failed" },
        { status: 400 },
      );
    }

    const { email, password, name, roll_number, branch, semester } = validationResult.data;

    console.log("[Auth] Attempting signup for:", email);

    // Create user with email confirmation token
    const { user, confirmation_token } = await signUp(email, password, {
      name,
      roll_number,
      branch,
      semester,
    });

    console.log("[Auth] User created:", user.id);

    // Send confirmation email
    try {
      await sendConfirmationEmail(email, name, confirmation_token);
      console.log("[Auth] Confirmation email sent to:", email);
    } catch (emailError) {
      console.error("[Auth] Failed to send confirmation email:", emailError);
      // Don't fail signup if email fails - user can still confirm later
    }

    // Return success (user must confirm email before signing in)
    return NextResponse.json(
      {
        success: true,
        message: process.env.EMAIL_CONFIRMATION_REQUIRED === 'true'
          ? "Account created! Please check your email to confirm your account."
          : "Account created successfully! You can now sign in.",
        user: {
          id: user.id,
          email: user.email,
        },
        requires_confirmation: process.env.EMAIL_CONFIRMATION_REQUIRED === 'true',
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[Auth] Signup failed:", error);

    // Specific error messages
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";

    // Check for duplicate email
    if (errorMessage.includes('duplicate') || errorMessage.includes('unique')) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: errorMessage },
      { status: 500 },
    );
  }
}
