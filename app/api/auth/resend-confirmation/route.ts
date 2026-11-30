import { NextRequest, NextResponse } from "next/server";
import { resendConfirmation } from "@/lib/auth/self-hosted";
import {
  sendConfirmationEmail,
  validateConfirmationEmailConfiguration,
} from "@/lib/email/service";
import { withRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { z } from "zod";

const resendSchema = z.object({
  email: z.string().email(),
});

async function handleResendConfirmation(request: NextRequest) {
  try {
    const body = await request.json();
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

    validateConfirmationEmailConfiguration();
    const pending = await resendConfirmation(parsed.data.email);
    if (pending) {
      const name =
        pending.user.raw_user_meta_data.name || pending.user.email;
      await sendConfirmationEmail(
        pending.user.email,
        name,
        pending.confirmation_token,
      );
    }

    return NextResponse.json({
      success: true,
      message:
        "If an unconfirmed account exists for that address, a confirmation email has been sent.",
    });
  } catch (error) {
    console.error("[Auth] Confirmation resend failed:", error);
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
