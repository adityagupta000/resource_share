// app/api/resources/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { transaction } from "@/lib/database/client";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { withCSRFProtection } from "@/lib/csrf.server";
import { getFileIdFromReference } from "@/lib/storage/assets";
import { createResourceSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

class UnattachableResourceFileError extends Error {}

// POST /api/resources - Create resource (with rate limiting)
async function handlePOST(request: NextRequest) {
  const rateLimitResult = await withAuthenticatedRateLimit(
    request,
    "resource-create",
    10,
  );

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }
  const userId = rateLimitResult.userId!;
  try {
      const body = await request.json();
      const parsed = createResourceSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid resource",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }

      const assetId = getFileIdFromReference(parsed.data.file_url);
      if (!assetId) {
        return NextResponse.json(
          { error: "A private uploaded file is required" },
          { status: 400 },
        );
      }

      const resource = await transaction(async (client) => {
        const assetResult = await client.query<{
          id: string;
          original_name: string;
          size_bytes: number;
          content_type: string;
        }>(
          `SELECT id, original_name, size_bytes::integer AS size_bytes, content_type
           FROM public.file_assets
           WHERE id = $1 AND owner_id = $2 AND purpose = 'resource'
             AND status = 'temporary' AND expires_at > NOW()
             AND resource_id IS NULL AND lost_item_id IS NULL
           FOR UPDATE`,
          [assetId, userId],
        );
        const asset = assetResult.rows[0];
        if (!asset) {
          throw new UnattachableResourceFileError();
        }

        const result = await client.query(
          `INSERT INTO public.resources (
            title, description, category, subject, semester, branch,
            file_url, file_name, file_size, file_type, tags,
            downloads, views, uploaded_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, 0, $12)
          RETURNING *`,
          [
            parsed.data.title,
            parsed.data.description || null,
            parsed.data.category,
            parsed.data.subject,
            parsed.data.semester || null,
            parsed.data.branch || null,
            `/api/files/${asset.id}`,
            asset.original_name,
            asset.size_bytes,
            asset.content_type,
            parsed.data.tags || [],
            userId,
          ],
        );

        const attached = await client.query(
          `UPDATE public.file_assets
           SET status = 'active', resource_id = $2, expires_at = NULL
           WHERE id = $1 AND owner_id = $3 AND purpose = 'resource'
             AND status = 'temporary' AND expires_at > NOW()
             AND resource_id IS NULL AND lost_item_id IS NULL`,
          [asset.id, result.rows[0].id, userId],
        );
        if (attached.rowCount !== 1) {
          throw new UnattachableResourceFileError();
        }
        return result.rows[0];
      });

      revalidateTag(CACHE_TAGS.RESOURCES, {});
      revalidatePath("/resources");
      revalidatePath("/dashboard");

      return NextResponse.json({ success: true, data: resource }, { status: 201 });
  } catch (error) {
    if (error instanceof UnattachableResourceFileError) {
      return NextResponse.json(
        { error: "Uploaded file is unavailable or cannot be attached" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    logSafeError("resource.create.failed", error, {
      operation: "create_resource",
      stage: "database_transaction",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to create resource" },
      { status: 500 }
    );
  }
}

export const POST = withCSRFProtection(handlePOST);
