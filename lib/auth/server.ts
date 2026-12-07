/**
 * Server-side Authentication Helpers
 * Replacement for Supabase server client
 */

import { cookies } from 'next/headers';
import { cache } from 'react';
import { query, type QueryTelemetryContext } from '../database/client';
import { getUserFromToken } from './self-hosted';
import {
  PREVIEW_COOKIE_NAME,
  verifyPreviewToken,
} from '@/lib/preview/session';
import { previewProfiles } from '@/lib/preview/fixtures';

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'campusconnect_session';

/**
 * Get current user from session cookie (server-side)
 *
 * Usage in Server Components:
 * const user = await getUser();
 * if (!user) redirect('/auth/login');
 */
export const getUser = cache(async function getUser(
  requestId?: string,
  route: QueryTelemetryContext['route'] = 'resource_search',
) {
  const cookieStore = await cookies();
  const previewToken = cookieStore.get(PREVIEW_COOKIE_NAME)?.value;
  if (previewToken) {
    const preview = await verifyPreviewToken(previewToken);
    if (!preview) {
      return { user: null, error: new Error('Invalid preview session') };
    }
    const profile = previewProfiles[preview.role];
    return {
      user: {
        id: preview.id,
        email: profile.email,
        email_confirmed_at: null,
        created_at: new Date(profile.created_at),
        updated_at: new Date(profile.last_login),
        last_sign_in_at: new Date(profile.last_login),
        raw_user_meta_data: {
          name: profile.name,
          branch: profile.branch ?? undefined,
          semester: profile.semester ?? undefined,
          role: preview.role,
        },
        isPreview: true,
        previewRole: preview.role,
      },
      error: null,
    };
  }
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return { user: null, error: new Error('No session token') };
  }

  try {
    const user = requestId
      ? await getUserFromToken(token, {
          requestId,
          route,
          label: 'session_auth',
        })
      : await getUserFromToken(token);

    if (!user) {
      return { user: null, error: new Error('Invalid session') };
    }

    return { user, error: null };
  } catch (error) {
    return { user: null, error: error instanceof Error ? error : new Error('Auth error') };
  }
});

export const getDashboardProfile = cache(
  async function getDashboardProfile(
    userId: string,
    requestId?: string,
    route: QueryTelemetryContext['route'] = 'resource_search',
  ) {
    const cookieStore = await cookies();
    const previewToken = cookieStore.get(PREVIEW_COOKIE_NAME)?.value;
    if (previewToken) {
      const preview = await verifyPreviewToken(previewToken);
      if (!preview || preview.id !== userId) return null;
      return previewProfiles[preview.role];
    }
    const queryText =
      'SELECT id, name, branch, semester, role FROM profiles WHERE id = $1';
    const params = [userId];
    const telemetry: QueryTelemetryContext | undefined = requestId
      ? { requestId, route, label: 'dashboard_profile' }
      : undefined;
    const result = telemetry
      ? await query(queryText, params, telemetry)
      : await query(queryText, params);
    return result.rows[0] ?? null;
  },
);
