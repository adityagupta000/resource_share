import { type NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import {
  query,
  type QueryTelemetryContext,
} from "@/lib/database/client";
import { AuthorizationError, validateUUID } from "@/lib/authorization";
import {
  getSafeErrorCategory,
  isSafeRequestId,
  logSafeError,
  logger,
} from "@/lib/logger";
import { getSessionToken } from "@/lib/auth/middleware";
import { digestAuthToken } from "@/lib/auth/self-hosted";
import { performance } from "node:perf_hooks";

const handlePOST = withCSRFProtection(
  async (
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async (userId) => {
      try {
        validateUUID(id);

        const sessionToken = getSessionToken(_request);
        if (!sessionToken) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const requestId = _request.headers.get("x-request-id");
        const telemetry: QueryTelemetryContext | undefined =
          _request.headers.get("x-telemetry-route") ===
            "resource_detail_view" &&
          isSafeRequestId(requestId)
            ? {
                requestId,
                route: "resource_detail_view",
                label: "resource_view_increment",
              }
            : undefined;
        const startedAt = performance.now();
        const recordViewQuery = `WITH locked_resource AS MATERIALIZED (
             SELECT id, views
             FROM public.resources
             WHERE id = $1
             FOR UPDATE
           ),
           active_session AS MATERIALIZED (
             SELECT id
             FROM auth.sessions
             WHERE token = $2
               AND user_id = $3
               AND expires_at > NOW()
             FOR KEY SHARE
           ),
           claimed_view AS (
             INSERT INTO public.resource_view_sessions (resource_id, session_id)
             SELECT locked_resource.id, active_session.id
             FROM locked_resource
             CROSS JOIN active_session
             ON CONFLICT (resource_id, session_id) DO NOTHING
             RETURNING resource_id
           ),
           incremented_resource AS (
             UPDATE public.resources AS resource
             SET views = COALESCE(resource.views, 0) + 1
             FROM claimed_view
             WHERE resource.id = claimed_view.resource_id
             RETURNING resource.views
           )
           SELECT
             EXISTS (SELECT 1 FROM locked_resource) AS resource_found,
             EXISTS (SELECT 1 FROM active_session) AS session_found,
             COALESCE(
               (SELECT views FROM incremented_resource),
               (SELECT views FROM locked_resource)
             ) AS views`;
        const result = telemetry
          ? await query<{
              resource_found: boolean;
              session_found: boolean;
              views: number | null;
            }>(
              recordViewQuery,
              [id, digestAuthToken(sessionToken), userId],
              telemetry,
            )
          : await query<{
              resource_found: boolean;
              session_found: boolean;
              views: number | null;
            }>(recordViewQuery, [
              id,
              digestAuthToken(sessionToken),
              userId,
            ]);

        const view = result.rows[0];
        if (!view?.resource_found) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }
        if (!view.session_found || view.views === null) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        if (telemetry) {
          logger.info("performance.resource_detail_view.complete", {
            requestId: telemetry.requestId,
            route: telemetry.route,
            serverElapsedMs: Number(
              (performance.now() - startedAt).toFixed(3),
            ),
          });
        }

        return NextResponse.json({ views: view.views });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }

        logSafeError("resource.view_record.failed", error, {
          operation: "record_resource_detail_view",
          stage: "database_write",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to record resource view" },
          { status: 500 },
        );
      }
    }, _request);
  },
);

export { handlePOST as POST };
