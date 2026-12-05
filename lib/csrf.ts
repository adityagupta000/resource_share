// lib/csrf.ts
/**
 * INDUSTRY-STANDARD Client-side CSRF Protection
 *
 * Security Model:
 * 1. Token stored in TWO cookies:
 *    - csrf_token (httpOnly) - Server validates this
 *    - csrf_token_value (readable) - Client reads and sends in header
 * 2. Both must match for validation to succeed
 * 3. SameSite=Lax is defense in depth; route handlers still validate the token
 * 4. Secure flag in production ensures HTTPS-only
 */

const CSRF_TOKEN_VALUE_NAME = "csrf_token_value";
const CSRF_HEADER_NAME = "x-csrf-token";

/**
 * Get CSRF token from client-accessible cookie
 */
export function getCSRFTokenFromCookie(): string | null {
  if (typeof document === "undefined") return null;

  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split("=");
    if (name === CSRF_TOKEN_VALUE_NAME) {
      return decodeURIComponent(value);
    }
  }

  return null;
}

/**
 * Fetch wrapper with CSRF protection
 *
 * @example
 * ```typescript
 * const response = await fetchWithCSRF('/api/resources', {
 *   method: 'POST',
 *   body: JSON.stringify(data)
 * });
 * ```
 */
export async function fetchWithCSRF(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = getCSRFTokenFromCookie();
  const method = (options.method || "GET").toUpperCase();
  const requiresToken = ["POST", "PUT", "DELETE", "PATCH"].includes(method);
  let isSameOrigin = true;
  try {
    if (/^https?:\/\//i.test(url)) {
      isSameOrigin = new URL(url).origin === window.location.origin;
    }
  } catch {
    isSameOrigin = false;
  }

  if (requiresToken && (!token || !isSameOrigin)) {
    if (!isSameOrigin) {
      throw new Error("Cross-origin mutations are not allowed");
    }
    throw new Error("CSRF token not found. Please refresh the page and try again.");
  }

  const headers = new Headers(options.headers);

  // Only add CSRF header if token exists
  if (token && requiresToken) {
    headers.set(CSRF_HEADER_NAME, token);
  }

  // Ensure Content-Type is set for JSON requests
  if (
    options.body &&
    typeof options.body === "string" &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  return fetch(url, {
    ...options,
    headers,
    credentials: "same-origin",
  });
}

/**
 * React Hook for CSRF-protected mutations
 */
export function useCSRFFetch() {
  return {
    post: (url: string, data?: any) =>
      fetchWithCSRF(url, {
        method: "POST",
        body: data ? JSON.stringify(data) : undefined,
      }),
    put: (url: string, data?: any) =>
      fetchWithCSRF(url, {
        method: "PUT",
        body: data ? JSON.stringify(data) : undefined,
      }),
    delete: (url: string) =>
      fetchWithCSRF(url, {
        method: "DELETE",
      }),
    patch: (url: string, data?: any) =>
      fetchWithCSRF(url, {
        method: "PATCH",
        body: data ? JSON.stringify(data) : undefined,
      }),
  };
}

export const CSRF_CONFIG = {
  TOKEN_VALUE_NAME: CSRF_TOKEN_VALUE_NAME,
  HEADER_NAME: CSRF_HEADER_NAME,
} as const;
