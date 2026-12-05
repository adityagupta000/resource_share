// Save as: app/api/lost-items/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { UnauthorizedError } from "@/lib/auth/middleware";
import { transaction } from "@/lib/database/client";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { getFileIdFromReference } from "@/lib/storage/assets";
import { createLostItemSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

class UnattachableLostItemImageError extends Error {}

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const rateLimit = await withAuthenticatedRateLimit(request, "lost-items-create", 10);
  if (!rateLimit.success) {
    return rateLimit.response!;
  }

  try {
    const userId = rateLimit.userId!;

    const body = await request.json();
    const parsed = createLostItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid lost item",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const assetId = getFileIdFromReference(parsed.data.item_image_url ?? null);
    const data = await transaction(async (client) => {
      let asset: { id: string } | undefined;
      if (parsed.data.item_image_url) {
        const assetResult = await client.query<{ id: string }>(
          `SELECT id
           FROM public.file_assets
           WHERE id = $1 AND owner_id = $2 AND purpose = 'lost_item'
             AND status = 'temporary' AND expires_at > NOW()
             AND resource_id IS NULL AND lost_item_id IS NULL
           FOR UPDATE`,
          [assetId, userId],
        );
        asset = assetResult.rows[0];
        if (!asset) {
          throw new UnattachableLostItemImageError();
        }
      }

      const result = await client.query(
        `INSERT INTO public.lost_items
         (user_id, title, description, category, location, status,
          reward_offered, date_lost, item_image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          userId,
          parsed.data.title.trim(),
          parsed.data.description.trim(),
          parsed.data.category,
          parsed.data.location,
          parsed.data.status,
          parsed.data.reward_offered || null,
          parsed.data.date_lost || null,
          asset ? `/api/files/${asset.id}` : null,
        ],
      );

      if (asset) {
        const attached = await client.query(
          `UPDATE public.file_assets
           SET status = 'active', lost_item_id = $2, expires_at = NULL
           WHERE id = $1 AND owner_id = $3 AND purpose = 'lost_item'
             AND status = 'temporary' AND expires_at > NOW()
             AND resource_id IS NULL AND lost_item_id IS NULL`,
          [asset.id, result.rows[0].id, userId],
        );
        if (attached.rowCount !== 1) {
          throw new UnattachableLostItemImageError();
        }
      }
      return result.rows[0];
    });

    revalidateTag(CACHE_TAGS.LOST_ITEMS, {});

    return NextResponse.json(data, { status: 201 });
  } catch (error: any) {
    if (error instanceof UnattachableLostItemImageError) {
      return NextResponse.json(
        { error: "Uploaded image is unavailable or cannot be attached" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    logSafeError("lost_item.create.failed", error, {
      operation: "create_lost_item",
      stage: "database_transaction",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to create lost item" },
      { status: 500 },
    );
  }
});

export { handlePOST as POST };
