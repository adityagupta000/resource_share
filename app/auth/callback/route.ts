// app/auth/callback/route.ts
// Handles email confirmation (token_hash) and PKCE code exchange.
// CRITICAL: Session cookies must be set on the REDIRECT response object directly.
// Using cookieStore.set() does NOT propagate to NextResponse.redirect() objects.

import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);

  // Fix Docker standalone bind address: Next.js inside Docker binds to 0.0.0.0
  // which appears as the origin in request.url but is unreachable from browsers.
  const origin =
    requestUrl.hostname === "0.0.0.0"
      ? `${requestUrl.protocol}//localhost${requestUrl.port ? `:${requestUrl.port}` : ""}`
      : requestUrl.origin;

  const token_hash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type");
  const code = requestUrl.searchParams.get("code");
  const next = requestUrl.searchParams.get("next") ?? "/dashboard";
  const error = requestUrl.searchParams.get("error");
  const errorDescription = requestUrl.searchParams.get("error_description");

  console.log("🔄 Auth callback:", { token_hash: !!token_hash, code: !!code, type, origin });

  // Handle errors from Supabase
  if (error) {
    console.error("❌ Auth error:", error, errorDescription);
    return NextResponse.redirect(
      `${origin}/auth/error?error=${encodeURIComponent(errorDescription || error)}`,
    );
  }

  // ── token_hash flow (OTP / custom email template) ──────────────────────────
  // This is the primary flow used by our custom email templates.
  // No PKCE verifier needed — stateless.
  if (token_hash && type) {
    const safeNext =
      next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
    const finalPath =
      type === "recovery" ? "/auth/reset-password" : safeNext;

    // Create the redirect response FIRST so we can set cookies on it directly.
    const redirectResponse = NextResponse.redirect(`${origin}${finalPath}`);

    // Build Supabase client inline — cookies must go onto redirectResponse, not
    // into a separate cookieStore, or they'll be lost in the redirect.
    const supabase = createServerClient(
      process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          // MUST match client.ts and server.ts so all three read/write the same cookie.
          storageKey: "sb-campusconnect-auth",
        },
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              // Set cookies on the redirect response so the browser receives them.
              redirectResponse.cookies.set(name, value, options);
            });
          },
        },
      },
    );

    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      token_hash,
      type: type as "email" | "signup" | "recovery" | "invite" | "magiclink",
    });

    if (verifyError) {
      console.error("❌ OTP verify error:", verifyError.message);
      return NextResponse.redirect(
        `${origin}/auth/error?error=${encodeURIComponent(verifyError.message)}`,
      );
    }

    if (!data.session || !data.user) {
      console.error("❌ No session after OTP verification");
      return NextResponse.redirect(
        `${origin}/auth/error?error=Email+verification+failed`,
      );
    }

    console.log("✅ OTP verified:", data.user.email, "→", finalPath);
    return redirectResponse; // ← carries Set-Cookie headers for the session
  }

  // ── PKCE code exchange (fallback for any flow still using redirectTo) ───────
  if (code) {
    const safeNext =
      next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
    const finalPath = type === "recovery" ? "/auth/reset-password" : safeNext;
    const redirectResponse = NextResponse.redirect(`${origin}${finalPath}`);

    const supabase = createServerClient(
      process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              redirectResponse.cookies.set(name, value, options);
            });
          },
        },
      },
    );

    const { error: exchangeError } =
      await supabase.auth.exchangeCodeForSession(code);

    if (exchangeError) {
      console.error("❌ Code exchange error:", exchangeError.message);
      return NextResponse.redirect(
        `${origin}/auth/error?error=${encodeURIComponent(exchangeError.message)}`,
      );
    }

    console.log("✅ Code exchanged → ", finalPath);
    return redirectResponse;
  }

  // No valid parameters — send to login
  console.warn("⚠️ No valid auth parameters in callback");
  return NextResponse.redirect(`${origin}/auth/login`);
}
