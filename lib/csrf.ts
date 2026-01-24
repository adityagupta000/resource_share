// lib/csrf.ts
/**
 * Client-side CSRF Protection utilities
 * Safe to import in Client Components
 */

const CSRF_TOKEN_NAME = "csrf_token";
const CSRF_HEADER_NAME = "x-csrf-token";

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
 * Use this instead of regular fetch for protected endpoints
 */
export async function fetchWithCSRF(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = getCSRFTokenFromCookie();

  // Only require token for state-changing methods
  const requiresToken = ["POST", "PUT", "DELETE", "PATCH"].includes(
    options.method || "GET",
  );

  if (!token && requiresToken) {
    throw new Error("CSRF token not found. Please refresh the page.");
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

/**
 * Export constants
 */
export const CSRF_CONFIG = {
  TOKEN_NAME: CSRF_TOKEN_NAME,
  HEADER_NAME: CSRF_HEADER_NAME,
} as const;
