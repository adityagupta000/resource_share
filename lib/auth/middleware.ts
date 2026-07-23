import { NextRequest, NextResponse } from 'next/server';
import { getUserFromToken } from './self-hosted';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

/**
 * Get session token from request cookies
 */
export function getSessionToken(request: NextRequest): string | null {
  return request.cookies.get(SESSION_COOKIE_NAME)?.value || null;
}

/**
 * Set session cookie in response
 */
export function setSessionCookie(response: NextResponse, token: string, maxAge: number = 30 * 24 * 60 * 60): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || process.env.SESSION_COOKIE_SECURE === 'true',
    sameSite: (process.env.SESSION_COOKIE_SAMESITE as 'lax' | 'strict' | 'none') || 'lax',
    maxAge, // 30 days in seconds
    path: '/',
  });
}

/**
 * Delete session cookie
 */
export function deleteSessionCookie(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE_NAME);
}

/**
 * Get current user from request headers (set by middleware)
 */
export function getUserFromRequest(request: NextRequest): { id: string; email: string } | null {
  const userId = request.headers.get('x-user-id');
  const userEmail = request.headers.get('x-user-email');

  if (!userId || !userEmail) {
    return null;
  }

  return { id: userId, email: userEmail };
}

/**
 * Require authentication in API routes
 *
 * Usage:
 * export async function GET(request: NextRequest) {
 *   const user = await requireAuth(request);
 *   // user is guaranteed to exist or an error response is returned
 * }
 */
export async function requireAuth(request: NextRequest): Promise<{ id: string; email: string }> {
  // Try to get user from headers first (set by middleware)
  const userFromHeaders = getUserFromRequest(request);

  if (userFromHeaders) {
    return userFromHeaders;
  }

  // Fallback: get token from cookie and verify
  const token = getSessionToken(request);

  if (!token) {
    throw new Error('Unauthorized');
  }

  const user = await getUserFromToken(token);

  if (!user) {
    throw new Error('Unauthorized');
  }

  return { id: user.id, email: user.email };
}

/**
 * Optional authentication - returns user if authenticated, null otherwise
 */
export async function optionalAuth(request: NextRequest): Promise<{ id: string; email: string } | null> {
  try {
    return await requireAuth(request);
  } catch {
    return null;
  }
}
