/**
 * Sign Out Endpoint
 * Revokes session and clears cookie
 */

import { NextRequest, NextResponse } from "next/server";
import { signOut } from "@/lib/auth/self-hosted";
import { getSessionToken, deleteSessionCookie } from "@/lib/auth/middleware";
import { withCSRFProtection } from "@/lib/csrf.server";
import { randomUUID } from "node:crypto";
import {
  getSafeErrorCategory,
  logSafeError,
  logger,
} from "@/lib/logger";

async function handlePOST(request: NextRequest) {
  const requestId = randomUUID();
  let stage = "session_lookup";

  try {
    // Get session token from cookie
    const token = getSessionToken(request);

    if (!token) {
      return NextResponse.json(
        { error: "No active session" },
        { status: 400 },
      );
    }
    // Revoke session in database
    stage = "session_revocation";
    await signOut(token);

    logger.info("auth.signout.completed", {
      requestId,
      operation: "signout",
      stage: "complete",
    });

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
    logSafeError("auth.signout.failed", error, {
      requestId,
      operation: "signout",
      stage,
      errorCategory: getSafeErrorCategory(error),
    });
    const response = NextResponse.json(
      { error: "Session revocation failed" },
      { status: 503 },
    );
    deleteSessionCookie(response);
    return response;
  }
}

export const POST = withCSRFProtection(handlePOST);
