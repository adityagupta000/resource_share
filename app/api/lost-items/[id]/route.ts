import { type NextRequest, NextResponse } from "next/server";
import { query, transaction } from "@/lib/database/client";
import { withAccountRateLimit, withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";
import { getFileIdFromReference } from "@/lib/storage/assets";
import { deletePrivateFile } from "@/lib/storage/local";
import { updateLostItemSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { verifyStaffActionPassword } from "@/lib/security/staff-action-password";

class UnattachableLostItemImageError extends Error {}
class InvalidLostItemImageReferenceError extends Error {}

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
      logSafeError("lost_item.fetch.failed", error, {
        operation: "fetch_lost_item",
        stage: "database_read",
        errorCategory: getSafeErrorCategory(error),
      });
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

        const parsed = updateLostItemSchema.safeParse(
          await req.json().catch(() => null),
        );
        if (!parsed.success) {
          return NextResponse.json(
            {
              error:
                parsed.error.issues[0]?.message || "Invalid lost item update",
              fieldErrors: parsed.error.flatten().fieldErrors,
            },
            { status: 400 },
          );
        }
        const { actionPassword, ...body } = parsed.data;
        const rateLimit = await withAccountRateLimit(
          userId,
          "lost-item-mutation",
          30,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        const allowedFields = [
          "title",
          "description",
          "category",
          "location",
          "status",
          "reward_offered",
          "date_lost",
        ] as const;
        const hasImageUpdate = Object.prototype.hasOwnProperty.call(
          body,
          "item_image_url",
        );

        const update = await transaction(async (client) => {
          const itemResult = await client.query<{
            id: string;
            user_id: string;
            item_image_url: string | null;
            [key: string]: unknown;
          }>(
            "SELECT * FROM public.lost_items WHERE id = $1 FOR UPDATE",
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
          if (isAdmin && !isOwner) {
            const passwordCheck = await verifyStaffActionPassword(
              userId,
              actionPassword,
              ["admin", "moderator"],
              client,
            );
            if (!passwordCheck.ok) {
              return { passwordFailure: passwordCheck.response };
            }
          }

          const fields: string[] = [];
          const values: unknown[] = [];
          let paramIndex = 1;
          for (const field of allowedFields) {
            if (body[field] !== undefined) {
              fields.push(`${field} = $${paramIndex++}`);
              values.push(body[field]);
            }
          }

          let replacementAsset:
            | { id: string; storage_key: string }
            | undefined;
          let retiredAsset:
            | { id: string; storage_key: string }
            | undefined;

          if (hasImageUpdate) {
            const requestedReference = body.item_image_url;
            if (
              requestedReference !== null &&
              typeof requestedReference !== "string"
            ) {
              throw new InvalidLostItemImageReferenceError();
            }

            if (requestedReference !== item.item_image_url) {
              const replacementId =
                typeof requestedReference === "string"
                  ? getFileIdFromReference(requestedReference)
                  : null;
              if (requestedReference !== null && !replacementId) {
                throw new InvalidLostItemImageReferenceError();
              }

              if (replacementId) {
                const assetResult = await client.query<{
                  id: string;
                  storage_key: string;
                }>(
                  `SELECT id, storage_key
                   FROM public.file_assets
                   WHERE id = $1 AND owner_id = $2 AND purpose = 'lost_item'
                     AND status = 'temporary' AND expires_at > NOW()
                     AND resource_id IS NULL AND lost_item_id IS NULL
                   FOR UPDATE`,
                  [replacementId, userId],
                );
                replacementAsset = assetResult.rows[0];
                if (!replacementAsset) {
                  throw new UnattachableLostItemImageError();
                }
              }

              const currentImageId = getFileIdFromReference(
                item.item_image_url,
              );
              if (currentImageId) {
                const currentAssetResult = await client.query<{
                  id: string;
                  storage_key: string;
                }>(
                  `SELECT id, storage_key
                   FROM public.file_assets
                   WHERE id = $1 AND lost_item_id = $2
                     AND purpose = 'lost_item' AND status = 'active'
                   FOR UPDATE`,
                  [currentImageId, id],
                );
                retiredAsset = currentAssetResult.rows[0];
              }

              fields.push(`item_image_url = $${paramIndex++}`);
              values.push(
                replacementAsset
                  ? `/api/files/${replacementAsset.id}`
                  : null,
              );
            }
          }

          if (fields.length === 0) {
            return { item, retiredAsset: undefined };
          }

          fields.push("updated_at = NOW()");
          values.push(id);
          const result = await client.query(
            `UPDATE public.lost_items
             SET ${fields.join(", ")}
             WHERE id = $${paramIndex}
             RETURNING *`,
            values,
          );

          if (retiredAsset) {
            const stillReferenced = await client.query<{ referenced: boolean }>(
              `SELECT EXISTS (
                 SELECT 1
                 FROM public.lost_items
                 WHERE item_image_url = $1
               ) AS referenced`,
              [`/api/files/${retiredAsset.id}`],
            );
            await client.query(
              stillReferenced.rows[0]?.referenced
                ? `UPDATE public.file_assets
                   SET lost_item_id = NULL
                   WHERE id = $1 AND lost_item_id = $2
                     AND purpose = 'lost_item' AND status = 'active'`
                : `UPDATE public.file_assets
                   SET status = 'pending_deletion', expires_at = NULL,
                       lost_item_id = NULL
                   WHERE id = $1 AND lost_item_id = $2
                     AND purpose = 'lost_item' AND status = 'active'`,
              [retiredAsset.id, id],
            );
            if (stillReferenced.rows[0]?.referenced) {
              retiredAsset = undefined;
            }
          }

          if (replacementAsset) {
            const attached = await client.query(
              `UPDATE public.file_assets
               SET status = 'active', lost_item_id = $2, expires_at = NULL
               WHERE id = $1 AND owner_id = $3 AND purpose = 'lost_item'
                 AND status = 'temporary' AND expires_at > NOW()
                 AND resource_id IS NULL AND lost_item_id IS NULL`,
              [replacementAsset.id, id, userId],
            );
            if (attached.rowCount !== 1) {
              throw new UnattachableLostItemImageError();
            }
          }

          return {
            item: result.rows[0],
            retiredAsset,
          };
        });

        if (!update) {
          return NextResponse.json(
            { error: "Item not found" },
            { status: 404 },
          );
        }
        if ("passwordFailure" in update) {
          return update.passwordFailure;
        }

        revalidateTag(CACHE_TAGS.LOST_ITEMS, {});

        if (update.retiredAsset) {
          try {
            await deletePrivateFile(update.retiredAsset.storage_key);
            await query(
              `DELETE FROM public.file_assets
               WHERE id = $1 AND status = 'pending_deletion'
                 AND lost_item_id IS NULL`,
              [update.retiredAsset.id],
            );
          } catch (cleanupError) {
            logSafeError("lost_item.image_cleanup.failed", cleanupError, {
              operation: "retire_lost_item_image",
              stage: "object_cleanup",
              errorCategory: getSafeErrorCategory(cleanupError),
            });
            return NextResponse.json(
              { success: true, cleanupPending: true, data: update.item },
              { status: 202 },
            );
          }
        }

        return NextResponse.json({
          success: true,
          data: update.item,
        });
      } catch (error) {
        if (error instanceof InvalidLostItemImageReferenceError) {
          return NextResponse.json(
            { error: "Invalid lost-item image reference" },
            { status: 400 },
          );
        }
        if (error instanceof UnattachableLostItemImageError) {
          return NextResponse.json(
            { error: "Uploaded image is unavailable or cannot be attached" },
            { status: 404, headers: { "Cache-Control": "private, no-store" } },
          );
        }
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Access denied" },
            { status: 403 }
          );
        }

        logSafeError("lost_item.update.failed", error, {
          operation: "update_lost_item",
          stage: "database_or_storage",
          errorCategory: getSafeErrorCategory(error),
        });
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

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);
        const requestBody = await req.json().catch(() => null);
        const actionPassword =
          requestBody &&
          typeof requestBody === "object" &&
          "actionPassword" in requestBody &&
          typeof requestBody.actionPassword === "string"
            ? requestBody.actionPassword
            : undefined;

        const rateLimit = await withAccountRateLimit(
          userId,
          "lost-item-mutation",
          30,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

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
          if (isAdmin && !isOwner) {
            const passwordCheck = await verifyStaffActionPassword(
              userId,
              actionPassword,
              ["admin", "moderator"],
              client,
            );
            if (!passwordCheck.ok) {
              return { passwordFailure: passwordCheck.response };
            }
          }

          const assetId = getFileIdFromReference(item.item_image_url);
          let storageKey: string | null = null;
          let assetIdToDelete: string | null = null;
          if (assetId) {
            const assetResult = await client.query<{
              id: string;
              storage_key: string;
            }>(
              `SELECT id, storage_key FROM public.file_assets
               WHERE id = $1 AND lost_item_id = $2 AND status = 'active'
               FOR UPDATE`,
              [assetId, id],
            );
            storageKey = assetResult.rows[0]?.storage_key ?? null;
            assetIdToDelete = storageKey ? assetId : null;
          }

          await client.query("DELETE FROM public.lost_items WHERE id = $1", [id]);

          if (assetIdToDelete) {
            const stillReferenced = await client.query<{ referenced: boolean }>(
              `SELECT EXISTS (
                 SELECT 1
                 FROM public.lost_items
                 WHERE item_image_url = $1
               ) AS referenced`,
              [`/api/files/${assetIdToDelete}`],
            );
            if (stillReferenced.rows[0]?.referenced) {
              storageKey = null;
            } else {
              const queued = await client.query(
                `UPDATE public.file_assets
                 SET status = 'pending_deletion', expires_at = NULL
                 WHERE id = $1 AND lost_item_id IS NULL AND status = 'active'`,
                [assetIdToDelete],
              );
              if (queued.rowCount !== 1) {
                storageKey = null;
              }
            }
          }
          return { storageKey };
        });

        if (!deletion) {
          return NextResponse.json(
            { error: "Item not found" },
            { status: 404 }
          );
        }
        if ("passwordFailure" in deletion) {
          return deletion.passwordFailure;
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
            logSafeError("lost_item.private_file_cleanup.failed", cleanupError, {
              operation: "delete_lost_item_file",
              stage: "object_cleanup",
              errorCategory: getSafeErrorCategory(cleanupError),
            });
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

        logSafeError("lost_item.delete.failed", error, {
          operation: "delete_lost_item",
          stage: "database_or_storage",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to delete item" },
          { status: 500 }
        );
      }
    }, request);
  }
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
