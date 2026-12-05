// lib/csrf.server.ts
/**
 * INDUSTRY-STANDARD Server-side CSRF Protection
 * CRITICAL: Only import in Server Components and API routes
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

const CSRF_TOKEN_NAME = "csrf_token"; // httpOnly cookie
const CSRF_HEADER_NAME = "x-csrf-token"; // header from client

/**
 * Validate CSRF token (Double Submit Cookie pattern)
 *
 * Security checks:
 * 1. Token exists in httpOnly cookie
 * 2. Token exists in request header
 * 3. Both tokens match (timing-safe comparison)
 */
export async function validateCSRFToken(
  request: NextRequest,
): Promise<boolean> {
  // Get token from the httpOnly cookie provisioned by the proxy.
  const cookieToken = request.cookies.get(CSRF_TOKEN_NAME)?.value;

  // Get token from request header (sent by client)
  const headerToken = request.headers.get(CSRF_HEADER_NAME);

  // Both must exist
  if (!cookieToken || !headerToken) {
    return false;
  }

  // Timing-safe comparison to prevent timing attacks
  return timingSafeEqual(cookieToken, headerToken);
}

/**
 * Constant-time string comparison
 * Prevents timing attacks that could leak token information
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }

  return result === 0;
}

/**
 * Get CSRF token for rendering in pages
 */
export async function getCSRFToken(): Promise<string> {
  const cookieStore = await cookies();
  const token = cookieStore.get(CSRF_TOKEN_NAME)?.value;

  if (!token) {
    throw new Error("CSRF token not found. User may not be authenticated.");
  }

  return token;
}

/**
 * API Route wrapper with CSRF protection
 *
 * @example
 * ```typescript
 * export const POST = withCSRFProtection(async (request) => {
 *   // Your handler code here
 *   return NextResponse.json({ success: true });
 * });
 * ```
 */
export function withCSRFProtection(
  handler: (
    request: NextRequest,
    context?: any,
  ) => Promise<Response | NextResponse>,
) {
  return async (request: NextRequest, context?: any) => {
    const method = request.method.toUpperCase();

    // Only validate CSRF for state-changing methods
    if (["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
      const isValid = await validateCSRFToken(request);

      if (!isValid) {
        console.warn(
          `[CSRF] Invalid token for ${method} ${request.nextUrl.pathname}`,
        );

        return NextResponse.json(
          {
            error: "Invalid or missing CSRF token",
            message:
              "This request could not be verified. Please refresh and try again.",
          },
          { status: 403 },
        );
      }
    }

    // Call the original handler
    return handler(request, context);
  };
}

export const CSRF_CONFIG = {
  TOKEN_NAME: CSRF_TOKEN_NAME,
  HEADER_NAME: CSRF_HEADER_NAME,
} as const;
