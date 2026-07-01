// app/auth/callback/route.ts
// Handles email confirmation for self-hosted auth

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { confirmEmail, generateJWT } from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);

  const token = requestUrl.searchParams.get("token");
  const next = requestUrl.searchParams.get("next") ?? "/dashboard";

  console.log("🔄 Auth callback:", { hasToken: !!token });

  if (!token) {
    return NextResponse.redirect(
      `${requestUrl.origin}/auth/signin?error=missing_token`
    );
  }

  try {
    // Confirm email - returns user if successful
    const user = await confirmEmail(token);

    if (!user) {
      return NextResponse.redirect(
        `${requestUrl.origin}/auth/signin?error=invalid_token`
      );
    }

    // Create session for the user
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    // Generate JWT
    const jwt = await generateJWT(user.id, user.email);

    // Create session in database
    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at, ip_address, user_agent)
       VALUES ($1, $2, NOW() + INTERVAL '30 days', $3, $4)`,
      [user.id, jwt, ipAddress, userAgent]
    );

    // Set session cookie
    const response = NextResponse.redirect(`${requestUrl.origin}${next}`);
    setSessionCookie(response, jwt);

    return response;
  } catch (error) {
    console.error("Email confirmation error:", error);
    return NextResponse.redirect(
      `${requestUrl.origin}/auth/signin?error=confirmation_failed`
    );
  }
}
