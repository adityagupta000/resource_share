/**
 * JWT-only validation for Edge Runtime (middleware)
 * Does NOT access database - only verifies JWT signature
 */

import { jwtVerify } from 'jose';

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || 'changeme_in_production'
);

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
    const { payload } = await jwtVerify(token, JWT_SECRET, {
      algorithms: ['HS256'],
    });

    return {
      id: payload.sub as string,
      email: payload.email as string,
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch (error) {
    console.error('JWT verification failed:', error);
    return null;
  }
}
