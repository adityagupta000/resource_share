/**
 * Next.js Edge Middleware - Enterprise Grade Security
 * Runs on every request with authentication, CSRF tokens, and security headers
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyJWTOnly } from '@/lib/auth/jwt-only';
import { generateCSRFTokens } from '@/lib/security/csrf-tokens';
import { setSecurityHeaders } from '@/lib/security/headers';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Public routes that don't require authentication
  const publicRoutes = [
    '/auth/login',
    '/auth/sign-up',
    '/auth/callback',
    '/auth/reset-password',
    '/auth/forgot-password',
    '/auth/error',
    '/auth/sign-up-success',
    '/api/auth/signin',
    '/api/auth/signup',
    '/api/auth/confirm',
    '/api/auth/reset-password',
    '/api/auth/check-email',
    '/api/auth/check-usn',
    '/api/health',
  ];

  // Static files and Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/_') ||
    pathname.includes('/favicon.ico') ||
    pathname.match(/\.(svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot)$/)
  ) {
    return NextResponse.next();
  }

  // Allow public routes
  if (publicRoutes.some(route => pathname.startsWith(route))) {
    const response = NextResponse.next();

    // Generate CSRF tokens for public routes too (needed for signup/login forms)
    generateCSRFTokens(response);

    // Apply security headers
    setSecurityHeaders(response);

    return response;
  }

  // Check authentication for protected routes
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    // Redirect to login page
    return NextResponse.redirect(new URL('/auth/login', request.url));
  }

  // Verify JWT (edge-compatible, no database query)
  const user = await verifyJWTOnly(token);

  if (!user) {
    // Invalid token - redirect to login
    const response = NextResponse.redirect(new URL('/auth/login', request.url));
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  }

  // User is authenticated - continue with security enhancements
  const response = NextResponse.next();

  // Generate/refresh CSRF tokens
  generateCSRFTokens(response);

  // Apply security headers
  setSecurityHeaders(response);

  // Note: Full session validation (including database check) happens in API routes
  return response;
}

// Configure which routes use this middleware
export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
