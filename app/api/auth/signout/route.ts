/**
 * Sign Out Endpoint
 * Revokes session and clears cookie
 */

import { NextRequest, NextResponse } from "next/server";
import { signOut } from "@/lib/auth/self-hosted";
import { getSessionToken, deleteSessionCookie } from "@/lib/auth/middleware";
import { withCSRFProtection } from "@/lib/csrf.server";

async function handlePOST(request: NextRequest) {
  try {
    // Get session token from cookie
    const token = getSessionToken(request);

    if (!token) {
      return NextResponse.json(
        { error: "No active session" },
        { status: 400 },
      );
    }
    console.log("[Auth] Signing out user");

    // Revoke session in database
    await signOut(token);

    console.log("[Auth] Session revoked");

    // Create response
    const response = NextResponse.json(
      {
        success: true,
        message: "Signed out successfully",
      },
      { status: 200 },
    );

    // Delete session cookie
    deleteSessionCookie(response);

    return response;
  } catch (error) {
    console.error("[Auth] Sign out failed:", error);
    const response = NextResponse.json(
      { error: "Session revocation failed" },
      { status: 503 },
    );
    deleteSessionCookie(response);
    return response;
  }
}

export const POST = withCSRFProtection(handlePOST);
