/**
 * JWT-only validation for Edge Runtime (middleware)
 * Does NOT access database - only verifies JWT signature
 */

import { jwtVerify } from 'jose';
import { getJwtSecret, JwtConfigurationError } from './jwt-secret';

export interface EdgeUser {
  id: string;
  email: string;
  iat?: number;
  exp?: number;
}

/**
 * Verify JWT token (Edge-compatible, no database access)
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
    console.error('JWT verification failed:', error);
    return null;
  }
}
