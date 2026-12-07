/**
 * Next.js Proxy: edge JWT precheck plus CSRF-cookie provisioning and headers.
 */

import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, randomUUID } from 'node:crypto';
import { verifyJWTOnly } from '@/lib/auth/jwt-only';
import { generateCSRFTokens } from '@/lib/security/csrf-tokens';
import {
  createContentSecurityPolicy,
  setSecurityHeaders,
} from '@/lib/security/headers';
import { JwtConfigurationError } from '@/lib/auth/jwt-secret';
import {
  PREVIEW_COOKIE_NAME,
  verifyPreviewToken,
} from '@/lib/preview/session';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

function continueWithSecurityHeaders(request: NextRequest, requestId: string) {
  const nonce = randomBytes(18).toString('base64');
  const contentSecurityPolicy = createContentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-request-id', requestId);
  requestHeaders.delete('x-telemetry-route');
  const previewMode = request.cookies.get(PREVIEW_COOKIE_NAME) !== undefined;
  if (!previewMode && request.method === 'GET' && request.nextUrl.pathname === '/admin') {
    requestHeaders.set('x-telemetry-route', 'admin_dashboard');
  } else if (!previewMode && request.method === 'GET' && request.nextUrl.pathname === '/resources') {
    requestHeaders.set('x-telemetry-route', 'resource_search');
  } else if (
    !previewMode &&
    request.method === 'GET' &&
    /^\/resources\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      request.nextUrl.pathname,
    )
  ) {
    requestHeaders.set('x-telemetry-route', 'resource_detail');
  } else if (
    !previewMode &&
    request.method === 'POST' &&
    /^\/api\/resources\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/view$/i.test(
      request.nextUrl.pathname,
    )
  ) {
    requestHeaders.set('x-telemetry-route', 'resource_detail_view');
  }
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);
  requestHeaders.set('x-nonce', nonce);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  generateCSRFTokens(response, request);
  setSecurityHeaders(response, contentSecurityPolicy);
  response.headers.set('x-request-id', requestId);
  return response;
}

function redirectToLogin(request: NextRequest) {
  const loginUrl = new URL('/auth/login', request.url);
  loginUrl.searchParams.set(
    'redirectTo',
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  return NextResponse.redirect(loginUrl);
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = randomUUID();
  const isUploadUrl =
    pathname === '/uploads' ||
    pathname.startsWith('/uploads/') ||
    pathname === '/api/uploads' ||
    pathname.startsWith('/api/uploads/');
  if (isUploadUrl) {
    return NextResponse.json({ error: 'Legacy public uploads are unavailable' }, { status: 404 });
  }

  // Paths that bypass the proxy JWT precheck. Handlers still enforce their
  // own authentication or link-token requirements where applicable.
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
    '/api/auth/resend-confirmation',
    '/api/auth/reset-password',
    '/api/health',
    '/api/preview/start',
    '/api/preview/exit',
  ];

  // Static files and Next.js internals
  if (
    pathname === '/pdf.worker.min.mjs' ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/_') ||
    pathname.includes('/favicon.ico') ||
    pathname.match(/\.(svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot)$/)
  ) {
    return NextResponse.next();
  }

  const previewToken = request.cookies.get(PREVIEW_COOKIE_NAME)?.value;
  if (previewToken) {
    const canReplacePreview =
      pathname === '/api/preview/start' || pathname === '/api/preview/exit';
    let preview;
    try {
      preview = await verifyPreviewToken(previewToken);
    } catch (error) {
      if (error instanceof JwtConfigurationError) {
        const response = NextResponse.json(
          { error: 'Authentication service unavailable' },
          { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
        );
        response.cookies.delete(PREVIEW_COOKIE_NAME);
        return response;
      }
      throw error;
    }

    if (!preview && !canReplacePreview) {
      const response = pathname.startsWith('/api/')
        ? NextResponse.json(
            { error: 'Invalid preview session' },
            { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
          )
        : redirectToLogin(request);
      response.cookies.delete(PREVIEW_COOKIE_NAME);
      return response;
    }

    if (preview) {
      if (pathname.startsWith('/api/auth/')) {
        return NextResponse.json(
          { error: 'Exit preview mode before using account actions.' },
          { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
        );
      }
      return continueWithSecurityHeaders(request, requestId);
    }
  }

  // Continue allowlisted paths without an edge JWT precheck.
  const isPublicRoute =
    pathname === '/' ||
    publicRoutes.some((route) =>
      pathname === route || pathname.startsWith(`${route}/`),
    );
  if (isPublicRoute) {
    return continueWithSecurityHeaders(request, requestId);
  }

  // Run an edge JWT precheck for paths not on the proxy allowlist.
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    return redirectToLogin(request);
  }

  // Verify JWT (edge-compatible, no database query)
  let user;
  try {
    user = await verifyJWTOnly(token);
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      const requestId = crypto.randomUUID();
      console.error('JWT authentication configuration error', { requestId });
      const response = NextResponse.json(
        {
          error: 'Authentication service unavailable',
          requestId,
        },
        { status: 503, headers: { 'x-request-id': requestId } },
      );
      const nonce = randomBytes(18).toString('base64');
      setSecurityHeaders(response, createContentSecurityPolicy(nonce));
      return response;
    }
    throw error;
  }

  if (!user) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    // Invalid token - redirect to login
    const response = redirectToLogin(request);
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  }

  return continueWithSecurityHeaders(request, requestId);
}

// Configure which paths are matched by the proxy.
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
