import { NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import {
  createPreviewToken,
  isPreviewRole,
  PREVIEW_COOKIE_NAME,
} from "@/lib/preview/session";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const body: unknown = await request.json().catch(() => null);
  const role =
    typeof body === "object" && body !== null && "role" in body
      ? body.role
      : null;
  if (!isPreviewRole(role)) {
    return NextResponse.json({ error: "Invalid preview role" }, { status: 400 });
  }

  const token = await createPreviewToken(role);
  const response = NextResponse.json({ success: true });
  response.cookies.set(PREVIEW_COOKIE_NAME, token, {
    httpOnly: true,
    secure:
      process.env.SESSION_COOKIE_SECURE === "true" ||
      (process.env.SESSION_COOKIE_SECURE !== "false" &&
        process.env.NODE_ENV === "production"),
    sameSite: "lax",
    path: "/",
    maxAge: 2 * 60 * 60,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
});

export { handlePOST as POST };
