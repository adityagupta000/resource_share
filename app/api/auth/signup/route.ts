/**
 * Self-Hosted Authentication: Sign Up - Enterprise Grade
 * Rate-limited, audit-logged, input-sanitized registration
 */

import { NextRequest, NextResponse } from "next/server";
import {
  signUp,
  SignupConflictError,
} from "@/lib/auth/self-hosted";
import { emailAddressSchema } from "@/lib/auth/email-normalization";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";
import { z } from "zod";
import {
  getTrustedClientIp,
  withRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
import { SecurityEventType, SecuritySeverity, logSecurityEvent } from "@/lib/security/audit-log";
import { validatePasswordStrength } from "@/lib/auth/password-validation";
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

// Signup validation schema
const signupSchema = z.object({
  email: emailAddressSchema,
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
  const requestId = randomUUID();
  let stage = "request_validation";

  try {
    const body = await readAuthJson(request);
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

    const {
      email,
      password,
      name,
      roll_number,
      branch,
      semester,
    } = validationResult.data;

    // Get IP address and user agent for security audit
    const ipAddress = getTrustedClientIp(request);
    const userAgent = request.headers.get('user-agent') || undefined;

    // Create user with email confirmation token
    stage = "account_creation";
    const { user, confirmation_token } = await signUp(email, password, {
      name,
      roll_number,
      branch,
      semester,
    });

    stage = "signup_audit";

    // Security audit log - signup success
    await logSecurityEvent({
      eventType: SecurityEventType.SIGNUP,
      severity: SecuritySeverity.LOW,
      userId: user.id,
      ipAddress,
      userAgent,
      message: `New user registered: ${user.email}`,
    });

    if (requireConfirmation) {
      stage = "confirmation_email";
      try {
        await sendConfirmationEmail(user.email, name, confirmation_token);
        logger.info("auth.signup.confirmation_email_sent", {
          requestId,
          operation: "signup",
          stage,
          count: 1,
        });
      } catch (emailError) {
        logSafeError("auth.signup.confirmation_email_failed", emailError, {
          requestId,
          operation: "signup",
          stage,
          errorCategory: getSafeErrorCategory(emailError),
          count: 1,
        });
        return NextResponse.json(
          {
            error: "Account created, but confirmation email could not be sent",
            retry_available: true,
          },
          { status: 503 },
        );
      }
    }

    logger.info("auth.signup.completed", {
      requestId,
      operation: "signup",
      stage: "complete",
    });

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
    logSafeError("auth.signup.failed", error, {
      requestId,
      operation: "signup",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });
    if (error instanceof AuthRequestBodyError) {
      return authRequestBodyErrorResponse(error);
    }

    // Get IP for audit log
    const ipAddress = getTrustedClientIp(request);

    // Security audit log - signup failed
    const errorCategory = getSafeErrorCategory(error);

    await logSecurityEvent({
      eventType: SecurityEventType.SIGNUP,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: { errorCategory },
      message: "Signup failed",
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
