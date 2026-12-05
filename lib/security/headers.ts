/**
 * Security Headers - Enterprise Grade
 * Implements OWASP recommended security headers
 */

import { NextResponse } from 'next/server';

export function createContentSecurityPolicy(
  nonce: string,
  isDevelopment = process.env.NODE_ENV !== 'production',
): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${isDevelopment ? " 'unsafe-eval'" : ""}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDevelopment ? " http://localhost:* ws://localhost:*" : ""}`,
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(!isDevelopment ? ["upgrade-insecure-requests"] : []),
  ].join('; ');
}

export function setSecurityHeaders(
  response: NextResponse,
  contentSecurityPolicy: string,
): NextResponse {
  const headers = response.headers;

  headers.set('Content-Security-Policy', contentSecurityPolicy);

  // Strict-Transport-Security - Force HTTPS
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');

  // X-Frame-Options - Prevent clickjacking
  headers.set('X-Frame-Options', 'DENY');

  // X-Content-Type-Options - Prevent MIME sniffing
  headers.set('X-Content-Type-Options', 'nosniff');

  // X-XSS-Protection - Legacy XSS protection
  headers.set('X-XSS-Protection', '1; mode=block');

  // Referrer-Policy - Control referrer information
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Permissions-Policy - Restrict browser features
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

  // X-DNS-Prefetch-Control - Control DNS prefetching
  headers.set('X-DNS-Prefetch-Control', 'off');

  // X-Download-Options - Prevent file execution in IE
  headers.set('X-Download-Options', 'noopen');

  // X-Permitted-Cross-Domain-Policies - Restrict Adobe Flash/PDF
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');

  return response;
}
