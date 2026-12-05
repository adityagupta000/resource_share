/**
 * Session Validation Endpoint
 * Returns current user if session is valid
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserFromToken, getUserProfile } from "@/lib/auth/self-hosted";
import { getSessionToken } from "@/lib/auth/middleware";
import { randomUUID } from "node:crypto";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

export async function GET(request: NextRequest) {
  const requestId = randomUUID();

  try {
    // Get session token from cookie
    const token = getSessionToken(request);

    if (!token) {
      return NextResponse.json(
        { error: "No active session" },
        { status: 401 },
      );
    }

    // Verify token and get user
    const user = await getUserFromToken(token);

    if (!user) {
      return NextResponse.json(
        { error: "Invalid or expired session" },
        { status: 401 },
      );
    }

    // Get full user profile
    const profile = await getUserProfile(user.id);

    if (!profile) {
      return NextResponse.json(
        { error: "User profile not found" },
        { status: 404 },
      );
    }

    // Return user data
    return NextResponse.json(
      {
        user: {
          id: profile.id,
          email: profile.email,
          name: profile.name,
          roll_number: profile.roll_number,
          semester: profile.semester,
          branch: profile.branch,
          role: profile.role,
          profile_picture: profile.profile_picture,
          reputation_score: profile.reputation_score,
          email_confirmed: !!profile.email_confirmed_at,
          created_at: profile.created_at,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    logSafeError("auth.session_validation.failed", error, {
      requestId,
      operation: "validate_session",
      stage: "session_lookup",
      errorCategory: getSafeErrorCategory(error),
    });

    return NextResponse.json(
      { error: "Session validation failed" },
      { status: 500 },
    );
  }
}
