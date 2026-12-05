import { UnauthorizedError } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { type NextRequest, NextResponse } from "next/server";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { validateUUID } from "@/lib/authorization";
import { getFileIdFromReference, getResourceFileAsset } from "@/lib/storage/assets";
import { servePrivateFile } from "@/lib/storage/server";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const rateLimit = await withAuthenticatedRateLimit(request, "resource-preview", 60);
    if (!rateLimit.success) {
      return rateLimit.response!;
    }

    const { id } = await params;
    validateUUID(id);


    const resourceResult = await query<{ file_url: string }>(
      `SELECT file_url FROM public.resources WHERE id = $1`,
      [id]
    );

    const resource = resourceResult.rows[0];

    if (!resource) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 },
      );
    }

    const fileId = getFileIdFromReference(resource.file_url);
    if (!fileId) {
      return NextResponse.json(
        { error: "Resource file not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const asset = await getResourceFileAsset(fileId, id);
    if (!asset) {
      return NextResponse.json(
        { error: "Resource file not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    // Only allow PDF previews
    if (asset.content_type !== "application/pdf") {
      return NextResponse.json(
        { error: "Preview is only available for PDF files" },
        { status: 415 },
      );
    }

    return await servePrivateFile(asset, request);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    logSafeError("resource.preview.failed", error, {
      operation: "preview_resource_file",
      stage: "database_or_storage",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to load preview" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
