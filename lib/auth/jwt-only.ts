/**
 * Edge JWT precheck for the Next.js proxy.
 * Does not access the database or validate a live auth.sessions row.
 */

import { jwtVerify } from 'jose';
import { getJwtSecret, JwtConfigurationError } from './jwt-secret';
import { getSafeErrorCategory, logSafeError } from '@/lib/logger';

export interface EdgeUser {
  id: string;
  email: string;
  iat?: number;
  exp?: number;
}

/**
 * Verify JWT signature and required claims without a database lookup.
 */
export async function verifyJWTOnly(token: string): Promise<EdgeUser | null> {
  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
    });
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    return {
      id: payload.sub as string,
      email: payload.email as string,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      throw error;
    }
    logSafeError('auth.jwt_verification.failed', error, {
      operation: 'verify_jwt',
      stage: 'edge_signature_verification',
      errorCategory: getSafeErrorCategory(error),
    });
    return null;
  }
}
