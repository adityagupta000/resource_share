/**
 * CSRF Token Generation - Enterprise Grade
 * Implements Double Submit Cookie pattern with cryptographic tokens
 */

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';

const CSRF_TOKEN_NAME = 'csrf_token'; // httpOnly cookie
const CSRF_TOKEN_VALUE_NAME = 'csrf_token_value'; // readable cookie for client
const TOKEN_LENGTH = 32; // 256 bits

/**
 * Generate cryptographically secure random token
 */
function generateSecureToken(): string {
  // Use Web Crypto API for secure random generation
  const array = new Uint8Array(TOKEN_LENGTH);
  crypto.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Generate and set CSRF token cookies for the Next.js proxy response.
 */
export function generateCSRFTokens(
  response: NextResponse,
  request?: NextRequest,
): NextResponse {
  if (request) {
    const httpToken = request.cookies.get(CSRF_TOKEN_NAME)?.value;
    const readableToken = request.cookies.get(CSRF_TOKEN_VALUE_NAME)?.value;
    if (httpToken && readableToken && httpToken === readableToken) {
      return response;
    }
  }
  const token = generateSecureToken();

  const cookieOptions = {
    path: '/',
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24, // 24 hours
  };

  // HttpOnly cookie - server validates this
  response.cookies.set({
    name: CSRF_TOKEN_NAME,
    value: token,
    ...cookieOptions,
    httpOnly: true,
  });

  // Readable cookie - client sends this in header
  response.cookies.set({
    name: CSRF_TOKEN_VALUE_NAME,
    value: token,
    ...cookieOptions,
    httpOnly: false, // Client needs to read this
  });

  return response;
}

/**
 * Validate CSRF token (Double Submit Cookie pattern)
 */
export function validateCSRFToken(request: NextRequest): boolean {
  const cookieToken = request.cookies.get(CSRF_TOKEN_NAME)?.value;
  const headerToken = request.headers.get('x-csrf-token');

  if (!cookieToken || !headerToken) {
    return false;
  }

  // Timing-safe comparison
  return timingSafeEqual(cookieToken, headerToken);
}

/**
 * Constant-time string comparison (prevents timing attacks)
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
 * Get current CSRF token (for rendering in forms)
 */
export async function getCSRFToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(CSRF_TOKEN_VALUE_NAME)?.value || null;
}

export const CSRF_CONFIG = {
  TOKEN_NAME: CSRF_TOKEN_NAME,
  TOKEN_VALUE_NAME: CSRF_TOKEN_VALUE_NAME,
  HEADER_NAME: 'x-csrf-token',
} as const;
