import { NextRequest, NextResponse } from 'next/server';
import { getUserFromToken } from './self-hosted';
import { query } from '@/lib/database/client';
import { JwtConfigurationError } from './jwt-secret';
import { PREVIEW_COOKIE_NAME, verifyPreviewToken } from '@/lib/preview/session';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure:
      process.env.SESSION_COOKIE_SECURE === "true" ||
      (process.env.SESSION_COOKIE_SECURE !== "false" &&
        process.env.NODE_ENV === "production"),
    sameSite: (process.env.SESSION_COOKIE_SAMESITE as 'lax' | 'strict' | 'none') || 'lax',
    path: '/',
  };
}

/**
 * Get session token from request cookies
 */
export function getSessionToken(request: NextRequest): string | null {
  return request.cookies.get(SESSION_COOKIE_NAME)?.value || null;
}

/**
 * Set session cookie in response
 */
export function setSessionCookie(
  response: NextResponse,
  token: string,
  maxAge?: number,
): void {
  let effectiveMaxAge = maxAge;
  if (effectiveMaxAge === undefined) {
    try {
      const segments = token.split('.');
      if (segments.length === 3) {
        const payload = JSON.parse(
          Buffer.from(segments[1], 'base64url').toString('utf8'),
        ) as { exp?: unknown };
        if (typeof payload.exp === 'number') {
          effectiveMaxAge = Math.max(0, Math.floor(payload.exp - Date.now() / 1000));
        }
      }
    } catch {
      effectiveMaxAge = undefined;
    }
  }
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    ...getSessionCookieOptions(),
    maxAge: effectiveMaxAge ?? 30 * 24 * 60 * 60,
  });
}

/**
 * Delete session cookie
 */
export function deleteSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    ...getSessionCookieOptions(),
    expires: new Date(0),
    maxAge: 0,
  });
}

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  constructor(
    public readonly userId: string,
    public readonly role: string | null,
  ) {
    super('Forbidden');
    this.name = 'ForbiddenError';
  }
}

export class AuthenticationServiceError extends Error {
  constructor() {
    super('Authentication service unavailable');
    this.name = 'AuthenticationServiceError';
  }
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
  const previewToken = request.cookies.get(PREVIEW_COOKIE_NAME)?.value;
  if (previewToken) {
    if (await verifyPreviewToken(previewToken)) {
      throw new ForbiddenError('preview', null);
    }
    throw new UnauthorizedError();
  }
  const token = getSessionToken(request);
  if (!token) {
    throw new UnauthorizedError();
  }
  let user;
  try {
    user = await getUserFromToken(token);
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      throw new AuthenticationServiceError();
    }
    throw error;
  }
  if (!user) {
    throw new UnauthorizedError();
  }
  return { id: user.id, email: user.email };
}

export async function requireRole(
  request: NextRequest,
  allowedRoles: string[],
): Promise<{ id: string; email: string; role: string }> {
  const user = await requireAuth(request);
  const profile = await query<{ role: string }>(
    'SELECT role FROM public.profiles WHERE id = $1',
    [user.id],
  );
  const role = profile.rows[0]?.role;
  if (!role || !allowedRoles.includes(role)) {
    throw new ForbiddenError(user.id, role || null);
  }
  return { ...user, role };
}
