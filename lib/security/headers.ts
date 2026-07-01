/**
 * Security Headers - Enterprise Grade
 * Implements OWASP recommended security headers
 */

import { NextResponse } from 'next/server';

export function setSecurityHeaders(response: NextResponse): NextResponse {
  const headers = response.headers;

  // Content Security Policy - Prevents XSS attacks
  // Relaxed for development (localhost)
  const isProduction = process.env.NODE_ENV === 'production';

  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net blob:", // Allow PDF.js worker from CDN and blob URLs
    "worker-src 'self' blob:", // Allow Web Workers from blob URLs (PDF.js)
    "style-src 'self' 'unsafe-inline'", // Tailwind requires unsafe-inline
    "img-src 'self' data: https: http: blob:",
    "font-src 'self' data:",
    "connect-src 'self' http://localhost:* ws://localhost:* https://cdn.jsdelivr.net", // Allow localhost and CDN
    "frame-ancestors 'none'", // Prevent clickjacking
    "base-uri 'self'",
    "form-action 'self'",
    ...(isProduction ? ["upgrade-insecure-requests"] : []) // Only upgrade in production
  ].join('; ');

  headers.set('Content-Security-Policy', csp);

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

export const SECURITY_HEADERS = {
  CSP: 'Content-Security-Policy',
  HSTS: 'Strict-Transport-Security',
  FRAME_OPTIONS: 'X-Frame-Options',
  CONTENT_TYPE_OPTIONS: 'X-Content-Type-Options',
  XSS_PROTECTION: 'X-XSS-Protection',
  REFERRER_POLICY: 'Referrer-Policy',
  PERMISSIONS_POLICY: 'Permissions-Policy',
} as const;
