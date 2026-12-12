import { NextRequest, NextResponse } from "next/server";
import { resendConfirmation } from "@/lib/auth/self-hosted";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { emailAddressSchema } from "@/lib/auth/email-normalization";
import { z } from "zod";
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

const resendSchema = z.object({
  email: emailAddressSchema,
});

function genericResendResponse() {
  return NextResponse.json({
    success: true,
    message:
      "If an unconfirmed account exists for that address, a confirmation email has been sent.",
  });
}

async function handleResendConfirmation(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "request_validation";

  try {
    const body = await readAuthJson(request);
    const parsed = resendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Enter a valid email address.",
          fieldErrors: { email: "Enter a valid email address." },
        },
        { status: 400 },
      );
    }

    stage = "configuration_validation";
    validateConfirmationEmailConfiguration();
    stage = "confirmation_lookup";
    const pending = await resendConfirmation(parsed.data.email);
    if (pending) {
      stage = "confirmation_email";
      const name =
        pending.user.raw_user_meta_data.name || pending.user.email;
      try {
        await sendConfirmationEmail(
          pending.user.email,
          name,
          pending.confirmation_token,
        );
      } catch (emailError) {
        logSafeError("auth.confirmation_resend.delivery_failed", emailError, {
          requestId,
          operation: "resend_confirmation",
          stage,
          errorCategory: getSafeErrorCategory(emailError),
          count: 1,
        });
      }
    }

    logger.info("auth.confirmation_resend.completed", {
      requestId,
      operation: "resend_confirmation",
      stage: "complete",
      count: pending ? 1 : 0,
    });
    return genericResendResponse();
  } catch (error) {
    logSafeError("auth.confirmation_resend.failed", error, {
      requestId,
      operation: "resend_confirmation",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });
    if (error instanceof AuthRequestBodyError) {
      return authRequestBodyErrorResponse(error);
    }
    return NextResponse.json(
      { error: "Confirmation email could not be sent. Please try again later." },
      { status: 503 },
    );
  }
}

export const POST = withRateLimit(
  RATE_LIMITS.EMAIL_VERIFICATION,
  handleResendConfirmation,
);
