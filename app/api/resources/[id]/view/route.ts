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
import { performance } from "node:perf_hooks";

const handlePOST = withCSRFProtection(
  async (
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async () => {
      try {
        validateUUID(id);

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
        const updateQuery = `UPDATE public.resources
           SET views = COALESCE(views, 0) + 1
           WHERE id = $1
           RETURNING views`;
        const result = telemetry
          ? await query<{ views: number }>(updateQuery, [id], telemetry)
          : await query<{ views: number }>(updateQuery, [id]);

        if (!result.rows[0]) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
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

        return NextResponse.json({ views: result.rows[0].views });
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
