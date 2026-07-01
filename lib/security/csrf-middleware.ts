/**
 * CSRF Middleware for API Routes - Enterprise Grade
 * Validates CSRF tokens using Double Submit Cookie pattern
 */

import { NextRequest, NextResponse } from 'next/server';
import { validateCSRFToken } from './csrf-tokens';
import { SecurityLog } from './audit-log';

/**
 * Wrapper to add CSRF protection to API route handlers
 * Validates CSRF token for state-changing methods (POST, PUT, DELETE, PATCH)
 */
export function withCSRFProtection(
  handler: (request: NextRequest, context?: any) => Promise<Response>
) {
  return async (request: NextRequest, context?: any) => {
    const method = request.method.toUpperCase();

    // Only validate CSRF for state-changing methods
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
      const isValid = validateCSRFToken(request);

      if (!isValid) {
        // Get IP and user info for audit log
        const ipAddress = request.headers.get('x-forwarded-for')
          || request.headers.get('x-real-ip')
          || undefined;
        const url = new URL(request.url);

        // Log security event
        await SecurityLog.csrfInvalid(url.pathname, undefined, ipAddress);

        console.warn('[SECURITY] CSRF token validation failed:', {
          method,
          path: url.pathname,
          ip: ipAddress,
        });

        return NextResponse.json(
          {
            error: 'Invalid CSRF token',
            message: 'CSRF token validation failed. Please refresh the page and try again.',
          },
          { status: 403 }
        );
      }
    }

    // CSRF token valid or not required - proceed with handler
    return handler(request, context);
  };
}

/**
 * Check if request has valid CSRF token (without enforcing)
 * Useful for conditional logic
 */
export function hasValidCSRFToken(request: NextRequest): boolean {
  const method = request.method.toUpperCase();

  // GET/HEAD/OPTIONS don't require CSRF
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    return true;
  }

  return validateCSRFToken(request);
}
