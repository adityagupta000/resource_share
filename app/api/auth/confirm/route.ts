/**
 * Email Confirmation Endpoint
 * Verifies email confirmation token and auto-logs in user
 */

import { NextRequest, NextResponse } from "next/server";
import { confirmEmail, signIn } from "@/lib/auth/self-hosted";
import { setSessionCookie } from "@/lib/auth/middleware";
import { sendWelcomeEmail } from "@/lib/email/service";
import { query } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token) {
      return NextResponse.json(
        { error: "Confirmation token is required" },
        { status: 400 },
      );
    }

    console.log("[Auth] Confirming email with token");

    // Confirm email
    const user = await confirmEmail(token);

    if (!user) {
      return NextResponse.json(
        { error: "Invalid or expired confirmation token" },
        { status: 400 },
      );
    }

    console.log("[Auth] Email confirmed for user:", user.id);

    // Get user profile for name
    const profileResult = await query(
      "SELECT name FROM profiles WHERE id = $1",
      [user.id]
    );

    const userName = profileResult.rows[0]?.name || 'User';

    // Send welcome email
    try {
      await sendWelcomeEmail(user.email, userName);
      console.log("[Auth] Welcome email sent to:", user.email);
    } catch (emailError) {
      console.error("[Auth] Failed to send welcome email:", emailError);
    }

    // Auto-login: Get password from database and sign in
    // Actually, we can't do that without the password. Let's just redirect to signin.
    // Or we can create a session directly...

    // Create session directly
    const ipAddress = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    // We need to create a session manually since we don't have the password
    const { generateJWT } = await import("@/lib/auth/self-hosted");
    const jwt = await generateJWT(user.id, user.email);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, jwt, expiresAt, ipAddress, userAgent]
    );

    // Create response with redirect
    // Use APP_URL to avoid 0.0.0.0 in redirect
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const response = NextResponse.redirect(`${appUrl}/dashboard`);

    // Set session cookie
    setSessionCookie(response, jwt);

    return response;
  } catch (error) {
    console.error("[Auth] Email confirmation failed:", error);

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Confirmation failed" },
      { status: 500 },
    );
  }
}
