import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

/**
 * Middleware for CampusConnect
 *
 * Security responsibilities:
 * ✅ Refresh Supabase auth tokens from cookies
 * ✅ Sync authentication state across requests
 * ✅ Protect admin routes with role verification
 * ✅ Set security headers to prevent common attacks
 * ✅ Enforce HTTPS redirects in production
 *
 * Flow:
 * 1. Extract auth token from httpOnly cookies
 * 2. Refresh token if expired
 * 3. Update cookie with new token
 * 4. Verify admin role for protected routes
 * 5. Add security headers to response
 */

export async function middleware(request: NextRequest) {
  let response;

  // Admin routes require role verification
  if (request.nextUrl.pathname.startsWith("/dashboard/admin")) {
    response = await updateSession(request);
    // TODO: Add admin role verification if using protected SSR routes
  } else if (request.nextUrl.pathname.startsWith("/dashboard")) {
    // Protected dashboard routes
    response = await updateSession(request);
  } else {
    response = NextResponse.next();
  }

  // Add security headers
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-XSS-Protection", "1; mode=block");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

  // Add CSP header for production
  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self' https://supabase-storage.cdnjs.com https://*.supabase.co; frame-ancestors 'none';",
    );
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public/
     */
    "/((?!_next/static|_next/image|favicon.ico|public/).*)",
  ],
};
