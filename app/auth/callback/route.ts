// app/auth/callback/route.ts
// Handles email confirmation for self-hosted auth

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getCanonicalAppUrl } from "@/lib/email/service";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const appUrl = getCanonicalAppUrl();

  console.log("🔄 Auth callback:", { hasToken: !!token });

  if (!token) {
    return NextResponse.redirect(
      new URL("/auth/login?error=missing_token", appUrl)
    );
  }

  // Mail scanners must not be able to create a session. Require an explicit
  // confirmation POST from the sign-up success step.
  const confirmationUrl = new URL("/auth/sign-up-success", appUrl);
  confirmationUrl.searchParams.set("token", token);
  return NextResponse.redirect(
    confirmationUrl,
  );
}
