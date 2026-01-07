// lib/csrf.ts
/**
 * CSRF Protection using Double Submit Cookie pattern
 * More info: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

const CSRF_TOKEN_NAME = "csrf_token";
const CSRF_HEADER_NAME = "x-csrf-token";
const TOKEN_LENGTH = 32;

/**
 * Generate cryptographically secure random token
 */
function generateToken(): string {
  const array = new Uint8Array(TOKEN_LENGTH);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

/**
 * Server-side: Get or create CSRF token
 */
export async function getCSRFToken(): Promise<string> {
  const cookieStore = await cookies();
  let token = cookieStore.get(CSRF_TOKEN_NAME)?.value;

  if (!token) {
    token = generateToken();
  }

  return token;
}

/**
 * Server-side: Set CSRF token cookie
 */
export async function setCSRFToken(
  response: NextResponse,
  token: string
): Promise<void> {
  response.cookies.set(CSRF_TOKEN_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  });
}

/**
 * Server-side: Validate CSRF token from request
 */
export async function validateCSRFToken(
  request: NextRequest
): Promise<boolean> {
  // Get token from cookie
  const cookieToken = request.cookies.get(CSRF_TOKEN_NAME)?.value;

  // Get token from header
  const headerToken = request.headers.get(CSRF_HEADER_NAME);

  // Both must exist and match
  if (!cookieToken || !headerToken) {
    return false;
  }

  // Constant-time comparison to prevent timing attacks
  return timingSafeEqual(cookieToken, headerToken);
}

/**
 * Timing-safe string comparison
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
 * Middleware to add CSRF token to responses
 */
export function withCSRFProtection(handler: Function) {
  return async (request: NextRequest, context?: any) => {
    const method = request.method;

    // Only validate CSRF for state-changing methods
    if (["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
      const isValid = await validateCSRFToken(request);

      if (!isValid) {
        return NextResponse.json(
          { error: "Invalid CSRF token" },
          { status: 403 }
        );
      }
    }

    // Call the original handler
    const response = await handler(request, context);

    // Add CSRF token to response for next request
    if (response instanceof NextResponse) {
      const token = await getCSRFToken();
      setCSRFToken(response, token);
    }

    return response;
  };
}

/**
 * Client-side: Get CSRF token from cookie
 */
export function getCSRFTokenFromCookie(): string | null {
  if (typeof document === "undefined") return null;

  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split("=");
    if (name === CSRF_TOKEN_NAME) {
      return decodeURIComponent(value);
    }
  }

  return null;
}

/**
 * Client-side: Fetch wrapper with CSRF token
 */
export async function fetchWithCSRF(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const token = getCSRFTokenFromCookie();

  if (
    !token &&
    ["POST", "PUT", "DELETE", "PATCH"].includes(options.method || "GET")
  ) {
    throw new Error("CSRF token not found");
  }

  const headers = new Headers(options.headers);
  if (token) {
    headers.set(CSRF_HEADER_NAME, token);
  }

  return fetch(url, {
    ...options,
    headers,
    credentials: "same-origin", // Important for cookies
  });
}
