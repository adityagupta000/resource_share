// app/auth/callback/route.ts - FIXED FOR EMAIL CONFIRMATION
import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const token_hash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
  const next = requestUrl.searchParams.get("next") ?? "/dashboard";
  const error = requestUrl.searchParams.get("error");
  const errorDescription = requestUrl.searchParams.get("error_description");

  console.log("🔄 Callback received:", {
    token_hash: token_hash ? "present" : "missing",
    type,
    error,
  });

  // Handle errors from Supabase
  if (error) {
    console.error("❌ OAuth error:", error, errorDescription);
    return NextResponse.redirect(
      `${requestUrl.origin}/auth/error?error=${encodeURIComponent(
        errorDescription || error,
      )}`,
    );
  }

  // Handle email confirmation with token_hash
  if (token_hash && type) {
    try {
      const supabase = await createClient();

      console.log("🔐 Attempting to verify OTP token...");

      // Verify the OTP token
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        token_hash,
        type: type as "email" | "signup" | "recovery" | "invite" | "magiclink",
      });

      if (verifyError) {
        console.error("❌ Token verification error:", verifyError);
        return NextResponse.redirect(
          `${requestUrl.origin}/auth/error?error=${encodeURIComponent(
            verifyError.message,
          )}`,
        );
      }

      if (!data.session || !data.user) {
        console.error("❌ No session after verification");
        return NextResponse.redirect(
          `${requestUrl.origin}/auth/error?error=Email verification failed - no session created`,
        );
      }

      console.log("✅ Email verified successfully for user:", data.user.email);

      // Update last login timestamp
      try {
        await supabase
          .from("profiles")
          .update({ last_login: new Date().toISOString() })
          .eq("id", data.user.id);
        console.log("✅ Profile last_login updated");
      } catch (profileError) {
        console.warn("⚠️ Could not update profile:", profileError);
        // Don't fail the entire flow if profile update fails
      }

      // Validate and redirect
      const redirectTo =
        next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

      console.log("🚀 Redirecting to:", redirectTo);

      return NextResponse.redirect(`${requestUrl.origin}${redirectTo}`);
    } catch (error) {
      console.error("❌ Unexpected error in email verification:", error);
      return NextResponse.redirect(
        `${requestUrl.origin}/auth/error?error=Verification failed - unexpected error`,
      );
    }
  }

  // No valid parameters
  console.warn("No valid authentication parameters in callback");
  return NextResponse.redirect(`${requestUrl.origin}/auth/login`);
}
