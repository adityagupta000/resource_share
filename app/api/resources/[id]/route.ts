// app/api/resources/[id]/route.ts - FIXED
import { type NextRequest, NextResponse } from "next/server";
import { query, transaction } from "@/lib/database/client";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  verifyResourceOwnershipOrAdmin,
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";
import {
  getFileIdFromReference,
} from "@/lib/storage/assets";
import { deletePrivateFile } from "@/lib/storage/local";

// GET /api/resources/:id - Get single resource (public read)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return withAuth(async () => {
    try {
      validateUUID(id);

      const result = await query(
        `SELECT r.id, r.title, r.description, r.category, r.subject, r.semester,
                r.branch, r.file_url, r.file_name, r.file_size, r.file_type,
                r.tags, r.downloads, r.views, r.average_rating, r.verified,
                r.created_at, r.updated_at,
                CASE
                  WHEN r.uploaded_by IS NULL THEN 'Past user'
                  ELSE p.name
                END as profile_name,
                p.profile_picture
         FROM resources r
         LEFT JOIN profiles p ON r.uploaded_by = p.id
         WHERE r.id = $1`,
        [id]
      );

      if (result.rows.length === 0) {
        return NextResponse.json(
          { error: "Resource not found" },
          { status: 404 },
        );
      }

      return NextResponse.json(result.rows[0]);
    } catch (error: any) {
      console.error("[API] Resource fetch error:", error);
      return NextResponse.json(
        { error: "Failed to fetch resource" },
        { status: 500 },
      );
    }
  }, request);
}

const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);

        await verifyResourceOwnershipOrAdmin(userId, id);

        const body = await req.json();

        // Check if user is admin
        const profileResult = await query(
          "SELECT role FROM profiles WHERE id = $1",
          [userId]
        );
        const isAdmin = profileResult.rows[0]?.role === "admin" || profileResult.rows[0]?.role === "moderator";

        // Validate allowed fields for update
        const allowedFields = [
          "title",
          "description",
          "category",
          "subject",
          "semester",
          "branch",
          "tags",
        ];

        // Admin can also update verified status
        if (isAdmin && body.verified !== undefined) {
          allowedFields.push("verified");
        }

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
            { status: 400 },
          );
        }

        fields.push(`updated_at = NOW()`);
        values.push(id);

        const result = await query(
          `UPDATE resources SET ${fields.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
          values
        );

        if (result.rows.length === 0) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }

        const data = result.rows[0];

        revalidateTag(CACHE_TAGS.RESOURCES, "default");
        revalidateTag(`resource-${id}`, "default");

        return NextResponse.json({ success: true, data });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Resource not found or access denied" },
            { status: 404 },
          );
        }

        console.error("[API] Resource update error:", error);
        return NextResponse.json(
          { error: "Failed to update resource" },
          { status: 500 },
        );
      }
    }, request);
  },
);

// ✅ DELETE /api/resources/:id - Delete resource (CSRF Protected)
const handleDELETE = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async (userId, _req) => {
      try {
        validateUUID(id);

        await verifyResourceOwnershipOrAdmin(userId, id);

        const deletion = await transaction(async (client) => {
          const resourceResult = await client.query<{ file_url: string }>(
            "SELECT file_url FROM public.resources WHERE id = $1 FOR UPDATE",
            [id],
          );
          const resource = resourceResult.rows[0];
          if (!resource) {
            return null;
          }

          const fileId = getFileIdFromReference(resource.file_url);
          let storageKey: string | null = null;
          if (fileId) {
            const assetResult = await client.query<{ storage_key: string }>(
              `SELECT storage_key FROM public.file_assets
               WHERE id = $1 AND resource_id = $2 AND status = 'active'
               FOR UPDATE`,
              [fileId, id],
            );
            storageKey = assetResult.rows[0]?.storage_key ?? null;
            if (storageKey) {
              await client.query(
                `UPDATE public.file_assets
                 SET status = 'pending_deletion', expires_at = NULL
                 WHERE id = $1 AND resource_id = $2 AND status = 'active'`,
                [fileId, id],
              );
            }
          }

          await client.query(
            "DELETE FROM public.resources WHERE id = $1",
            [id],
          );
          return { storageKey };
        });

        if (!deletion) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }

        if (deletion.storageKey) {
          try {
            await deletePrivateFile(deletion.storageKey);
            await query(
              `DELETE FROM public.file_assets
               WHERE storage_key = $1 AND status = 'pending_deletion'
                 AND resource_id IS NULL`,
              [deletion.storageKey],
            );
          } catch (cleanupError) {
            console.error(
              "[API] Resource private file cleanup failed:",
              cleanupError,
            );
            return NextResponse.json(
              { success: true, cleanupPending: true },
              { status: 202 },
            );
          }
        }

        revalidateTag(CACHE_TAGS.RESOURCES, {});
        revalidateTag(`resource-${id}`, {});

        return NextResponse.json({ success: true });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Resource not found or access denied" },
            { status: 404 },
          );
        }

        console.error("[API] Resource delete error:", error);
        return NextResponse.json(
          { error: "Failed to delete resource" },
          { status: 500 },
        );
      }
    }, request);
  },
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
