/**
 * Client-side Authentication Helpers
 * Replacement for Supabase client
 */
import { fetchWithCSRF } from "@/lib/csrf";
import { clearFormDrafts } from "@/lib/form-drafts";

/**
 * Get current user from session API
 *
 * Usage in Client Components:
 * const { user } = await getUser();
 */
export async function getUser() {
  try {
    const response = await fetch('/api/auth/session', {
      credentials: 'include', // Include cookies
    });

    if (!response.ok) {
      return { user: null, error: new Error('Not authenticated') };
    }

    const data = await response.json();
    return { user: data.user, error: null };
  } catch (error) {
    return { user: null, error: error instanceof Error ? error : new Error('Auth error') };
  }
}

/**
 * Sign out current user
 */
export async function signOut() {
  try {
    const response = await fetchWithCSRF('/api/auth/signout', {
      method: 'POST',
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error('Sign out failed');
    }

    clearFormDrafts();
    // Redirect to login page
    window.location.href = '/auth/login';
  } catch (error) {
    console.error('Sign out error:', error);
    throw error;
  }
}

/**
 * Legacy compatibility: createClient() that returns auth helper
 * Mimics Supabase client structure for easier migration
 */
export function createClient() {
  return {
    auth: {
      getUser: async () => {
        return await getUser();
      },
      signOut: async () => {
        await signOut();
        return { error: null };
      },
    },
    // Query builder placeholder - actual queries should use API routes
    from: (table: string) => {
      console.warn(`⚠️  supabase.from('${table}') is deprecated. Use API routes or query() from @/lib/database/client instead.`);
      throw new Error('Use API routes for database queries from client components');
    },
  };
}
