import { NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { verifyJWTOnly } from "@/lib/auth/jwt-only";
import {
  PREVIEW_COOKIE_NAME,
  verifyPreviewToken,
} from "@/lib/preview/session";

const SESSION_COOKIE_NAME =
  process.env.SESSION_COOKIE_NAME || "campusconnect_session";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const response = NextResponse.json({
    destination: await getWorkspaceDestination(request),
  });
  response.cookies.set(PREVIEW_COOKIE_NAME, "", {
    httpOnly: true,
    secure:
      process.env.SESSION_COOKIE_SECURE === "true" ||
      (process.env.SESSION_COOKIE_SECURE !== "false" &&
        process.env.NODE_ENV === "production"),
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
    maxAge: 0,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
});

async function getWorkspaceDestination(
  request: NextRequest,
): Promise<string> {
  const previewCookie = request.cookies.get(PREVIEW_COOKIE_NAME)?.value;
  if (previewCookie && !(await verifyPreviewToken(previewCookie))) {
    return "/auth/login";
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return "/auth/login";
  try {
    return (await verifyJWTOnly(token)) ? "/dashboard" : "/auth/login";
  } catch {
    return "/auth/login";
  }
}

export { handlePOST as POST };
