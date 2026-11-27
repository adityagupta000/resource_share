import { type NextRequest, NextResponse } from "next/server";
import { query, transaction } from "@/lib/database/client";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";
import { getFileIdFromReference } from "@/lib/storage/assets";
import { deletePrivateFile } from "@/lib/storage/local";

// GET /api/lost-items/:id - Get single lost item
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  return withAuth(async (userId) => {
    try {
      validateUUID(id);

      const result = await query(
        `SELECT li.id, li.title, li.description, li.category, li.location,
                li.status, li.reward_offered, li.date_lost, li.item_image_url,
                li.created_at, li.updated_at,
                p.name, p.profile_picture, p.reputation_score
         FROM lost_items li
         LEFT JOIN profiles p ON li.user_id = p.id
         WHERE li.id = $1
           AND (
             li.expires_at IS NULL
             OR li.expires_at > NOW()
             OR li.user_id = $2
           )`,
        [id, userId]
      );

      if (result.rows.length === 0) {
        return NextResponse.json(
          { error: "Item not found" },
          { status: 404 }
        );
      }

      return NextResponse.json(result.rows[0]);
    } catch (error: any) {
      console.error("[API] Lost item fetch error:", error);
      return NextResponse.json(
        { error: "Failed to fetch item" },
        { status: 500 }
      );
    }
  }, request);
}

// PATCH /api/lost-items/:id - Update lost item (owner or admin)
const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);

        // Check if user is owner or admin
        const [itemResult, profileResult] = await Promise.all([
          query("SELECT user_id FROM lost_items WHERE id = $1", [id]),
          query("SELECT role FROM profiles WHERE id = $1", [userId]),
        ]);

        if (itemResult.rows.length === 0) {
          return NextResponse.json(
            { error: "Item not found" },
            { status: 404 }
          );
        }

        const isOwner = itemResult.rows[0].user_id === userId;
        const isAdmin =
          profileResult.rows[0]?.role === "admin" ||
          profileResult.rows[0]?.role === "moderator";

        if (!isOwner && !isAdmin) {
          return NextResponse.json(
            { error: "Access denied" },
            { status: 403 }
          );
        }

        const body = await req.json();

        // Allowed fields for update
        const allowedFields = [
          "title",
          "description",
          "category",
          "location",
          "status",
          "reward_offered",
          "date_lost",
          "item_image_url",
        ];

        const fields: string[] = [];
        const values: any[] = [];
        let paramIndex = 1;

        for (const field of allowedFields) {
          if (body[field] !== undefined) {
            fields.push(`${field} = $${paramIndex++}`);
            values.push(body[field]);
          }
        }

        if (fields.length === 0) {
          return NextResponse.json(
            { error: "No valid fields to update" },
            { status: 400 }
          );
        }

        fields.push(`updated_at = NOW()`);
        values.push(id);

        const result = await query(
          `UPDATE lost_items SET ${fields.join(", ")} WHERE id = $${paramIndex} RETURNING *`,
          values
        );

        revalidateTag(CACHE_TAGS.LOST_ITEMS, {});

        return NextResponse.json({ success: true, data: result.rows[0] });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Access denied" },
            { status: 403 }
          );
        }

        console.error("[API] Lost item update error:", error);
        return NextResponse.json(
          { error: "Failed to update item" },
          { status: 500 }
        );
      }
    }, request);
  }
);

// DELETE /api/lost-items/:id - Delete lost item (owner or admin)
const handleDELETE = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, _req) => {
      try {
        validateUUID(id);

        const deletion = await transaction(async (client) => {
          const itemResult = await client.query<{
            user_id: string;
            item_image_url: string | null;
          }>(
            "SELECT user_id, item_image_url FROM public.lost_items WHERE id = $1 FOR UPDATE",
            [id],
          );
          const item = itemResult.rows[0];
          if (!item) {
            return null;
          }

          const profileResult = await client.query<{ role: string }>(
            "SELECT role FROM public.profiles WHERE id = $1",
            [userId],
          );
          const isOwner = item.user_id === userId;
          const isAdmin =
            profileResult.rows[0]?.role === "admin" ||
            profileResult.rows[0]?.role === "moderator";

          if (!isOwner && !isAdmin) {
            throw new AuthorizationError();
          }

          const assetId = getFileIdFromReference(item.item_image_url);
          let storageKey: string | null = null;
          if (assetId) {
            const assetResult = await client.query<{ storage_key: string }>(
              `SELECT storage_key FROM public.file_assets
               WHERE id = $1 AND lost_item_id = $2 AND status = 'active'
               FOR UPDATE`,
              [assetId, id],
            );
            storageKey = assetResult.rows[0]?.storage_key ?? null;
            if (storageKey) {
              await client.query(
                `UPDATE public.file_assets
                 SET status = 'pending_deletion', expires_at = NULL
                 WHERE id = $1 AND lost_item_id = $2 AND status = 'active'`,
                [assetId, id],
              );
            }
          }

          await client.query("DELETE FROM public.lost_items WHERE id = $1", [id]);
          return { storageKey };
        });

        if (!deletion) {
          return NextResponse.json(
            { error: "Item not found" },
            { status: 404 }
          );
        }

        if (deletion.storageKey) {
          try {
            await deletePrivateFile(deletion.storageKey);
            await query(
              `DELETE FROM public.file_assets
               WHERE storage_key = $1 AND status = 'pending_deletion'
                 AND lost_item_id IS NULL`,
              [deletion.storageKey],
            );
          } catch (cleanupError) {
            console.error(
              "[API] Lost-item private file cleanup failed:",
              cleanupError,
            );
            return NextResponse.json(
              { success: true, cleanupPending: true },
              { status: 202 },
            );
          }
        }

        revalidateTag(CACHE_TAGS.LOST_ITEMS, {});

        return NextResponse.json({ success: true });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Access denied" },
            { status: 403 }
          );
        }

        console.error("[API] Lost item delete error:", error);
        return NextResponse.json(
          { error: "Failed to delete item" },
          { status: 500 }
        );
      }
    }, request);
  }
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
