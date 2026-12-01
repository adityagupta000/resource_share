/**
 * Server-side Authentication Helpers
 * Replacement for Supabase server client
 */

import { cookies } from 'next/headers';
import { cache } from 'react';
import { query } from '../database/client';
import { getUserFromToken } from './self-hosted';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

/**
 * Get current user from session cookie (server-side)
 *
 * Usage in Server Components:
 * const user = await getUser();
 * if (!user) redirect('/auth/login');
 */
export const getUser = cache(async function getUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return { user: null, error: new Error('No session token') };
  }

  try {
    const user = await getUserFromToken(token);

    if (!user) {
      return { user: null, error: new Error('Invalid session') };
    }

    return { user, error: null };
  } catch (error) {
    return { user: null, error: error instanceof Error ? error : new Error('Auth error') };
  }
});

export const getDashboardProfile = cache(
  async function getDashboardProfile(userId: string) {
    const result = await query(
      'SELECT id, name, branch, semester, role FROM profiles WHERE id = $1',
      [userId],
    );
    return result.rows[0] ?? null;
  },
);

/**
 * Legacy compatibility: createClient() that returns auth helper
 * Mimics Supabase client structure for easier migration
 */
export async function createClient() {
  return {
    auth: {
      getUser: async () => {
        return await getUser();
      },
    },
    // Query builder placeholder - actual queries should use lib/database/client.ts
    from: (table: string) => {
      console.warn(`⚠️  supabase.from('${table}') is deprecated. Use query() from @/lib/database/client instead.`);
      throw new Error('Use query() from @/lib/database/client for database queries');
    },
  };
}
