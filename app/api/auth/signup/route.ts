/**
 * Self-Hosted Authentication: Sign Up - Enterprise Grade
 * Rate-limited, audit-logged, input-sanitized registration
 */

import { NextRequest, NextResponse } from "next/server";
import {
  signUp,
  SignupConflictError,
} from "@/lib/auth/self-hosted";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";
import { z } from "zod";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { SecurityEventType, SecuritySeverity, logSecurityEvent } from "@/lib/security/audit-log";
import { sanitizeEmail, sanitizeUserInput } from "@/lib/security/sanitize";
import { validatePasswordStrength } from "@/lib/auth/password-validation";

// Signup validation schema
const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .refine(
      (password) => validatePasswordStrength(password).isValid,
      "Password must meet the account password requirements",
    ),
  name: z.string().min(2, "Name must be at least 2 characters").max(100, "Name cannot exceed 100 characters"),
  roll_number: z.string().max(50, "Roll number cannot exceed 50 characters").optional(),
  branch: z.enum(["CSE", "ECE", "EEE", "ME", "CE", "IT", "AI/ML", "Data Science"]).optional(),
  semester: z.number().int().min(1).max(8).optional(),
});

async function handleSignUp(request: NextRequest) {
  try {
    const requireConfirmation =
      process.env.EMAIL_CONFIRMATION_REQUIRED !== "false";
    if (requireConfirmation) {
      try {
        validateConfirmationEmailConfiguration();
      } catch {
        return NextResponse.json(
          { error: "Email confirmation is not configured", retry_available: false },
          { status: 503 },
        );
      }
    }

    // Parse request body
    const body = await request.json();

    // Validate inputs
    const validationResult = signupSchema.safeParse(body);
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

    // Sanitize inputs to prevent XSS
    const email = sanitizeEmail(validationResult.data.email);
    const name = sanitizeUserInput(validationResult.data.name);
    const roll_number = validationResult.data.roll_number
      ? sanitizeUserInput(validationResult.data.roll_number)
      : undefined;
    const branch = validationResult.data.branch
      ? sanitizeUserInput(validationResult.data.branch)
      : undefined;
    const { password, semester } = validationResult.data;

    console.log("[Auth] Attempting signup for:", email);

    // Get IP address and user agent for security audit
    const ipAddress = request.headers.get('x-forwarded-for')
      || request.headers.get('x-real-ip')
      || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    // Create user with email confirmation token
    const { user, confirmation_token } = await signUp(email, password, {
      name,
      roll_number,
      branch,
      semester,
    });

    console.log("[Auth] User created:", user.id);

    // Security audit log - signup success
    await logSecurityEvent({
      eventType: SecurityEventType.SIGNUP,
      severity: SecuritySeverity.LOW,
      userId: user.id,
      ipAddress,
      userAgent,
      message: `New user registered: ${email}`,
    });

    if (requireConfirmation) {
      try {
        await sendConfirmationEmail(email, name, confirmation_token);
        console.log("[Auth] Confirmation email sent to:", email);
      } catch (emailError) {
        console.error("[Auth] Failed to send confirmation email:", emailError);
        return NextResponse.json(
          {
            error: "Account created, but confirmation email could not be sent",
            retry_available: true,
          },
          { status: 503 },
        );
      }
    }

    // Return success (user must confirm email before signing in)
    return NextResponse.json(
      {
        success: true,
        message: requireConfirmation
          ? "Account created! Please check your email to confirm your account before signing in."
          : "Account created successfully! You can now sign in.",
        user: {
          id: user.id,
          email: user.email,
        },
        requires_confirmation: requireConfirmation,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[Auth] Signup failed:", error);

    // Get IP for audit log
    const ipAddress = request.headers.get('x-forwarded-for')
      || request.headers.get('x-real-ip')
      || undefined;

    // Security audit log - signup failed
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";

    await logSecurityEvent({
      eventType: SecurityEventType.SIGNUP,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: { error: errorMessage },
      message: `Signup failed: ${errorMessage}`,
    });

    // Check for duplicate email
    if (error instanceof SignupConflictError) {
      return NextResponse.json(
        { error: "Unable to create account with those details" },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: "Unable to create account. Please try again." },
      { status: 500 },
    );
  }
}

// Export with rate limiting: 3 signups per hour per IP
export const POST = withRateLimit(RATE_LIMITS.SIGNUP, handleSignUp);
