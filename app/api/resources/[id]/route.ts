// app/api/resources/[id]/route.ts - FIXED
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
import {
  getFileIdFromReference,
} from "@/lib/storage/assets";
import { deletePrivateFile } from "@/lib/storage/local";
import { updateResourceSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { verifyStaffActionPassword } from "@/lib/security/staff-action-password";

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
                COALESCE(p.name, 'Past user') AS profile_name,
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
      logSafeError("resource.fetch.failed", error, {
        operation: "fetch_resource",
        stage: "database_read",
        errorCategory: getSafeErrorCategory(error),
      });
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

        const parsed = updateResourceSchema.safeParse(
          await req.json().catch(() => null),
        );
        if (!parsed.success) {
          return NextResponse.json(
            {
              error:
                parsed.error.issues[0]?.message || "Invalid resource update",
              fieldErrors: parsed.error.flatten().fieldErrors,
            },
            { status: 400 },
          );
        }
        const { actionPassword, ...body } = parsed.data;

        const rateLimit = await withAccountRateLimit(
          userId,
          "resource-mutation",
          30,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        const updateOutcome = await transaction(async (client) => {
          const resourceResult = await client.query<{ uploaded_by: string }>(
            "SELECT uploaded_by FROM public.resources WHERE id = $1 FOR UPDATE",
            [id],
          );
          const resource = resourceResult.rows[0];
          if (!resource) {
            return { kind: "not_found" as const };
          }

          const profileResult = await client.query<{ role: string }>(
            "SELECT role FROM public.profiles WHERE id = $1",
            [userId],
          );
          const role = profileResult.rows[0]?.role;
          const isOwner = resource.uploaded_by === userId;
          const isStaff = role === "admin" || role === "moderator";
          if (!isOwner && !isStaff) {
            return { kind: "not_found" as const };
          }
          if (body.verified !== undefined && !isStaff) {
            return { kind: "verification_forbidden" as const };
          }

          if (isStaff && (!isOwner || body.verified !== undefined)) {
            const passwordCheck = await verifyStaffActionPassword(
              userId,
              actionPassword,
              ["admin", "moderator"],
              client,
            );
            if (!passwordCheck.ok) {
              return {
                kind: "password_failure" as const,
                response: passwordCheck.response,
              };
            }
          }

          const allowedFields = [
            "title",
            "description",
            "category",
            "subject",
            "semester",
            "branch",
            "tags",
          ] as const;
          const fields: string[] = [];
          const values: unknown[] = [];
          let paramIndex = 1;

          for (const field of allowedFields) {
            if (body[field] !== undefined) {
              fields.push(`${field} = $${paramIndex++}`);
              values.push(body[field as keyof typeof body]);
            }
          }

          if (body.verified !== undefined) {
            fields.push(`verified = $${paramIndex++}`);
            values.push(body.verified);
          }

          fields.push("updated_at = NOW()");
          values.push(id);
          const result = await client.query(
            `UPDATE resources SET ${fields.join(", ")} WHERE id = $${paramIndex} RETURNING *`,
            values,
          );
          return {
            kind: "updated" as const,
            data: result.rows[0],
          };
        });

        if (updateOutcome.kind === "password_failure") {
          return updateOutcome.response;
        }
        if (updateOutcome.kind === "verification_forbidden") {
          return NextResponse.json(
            {
              error:
                "Only administrators and moderators can change resource verification",
            },
            { status: 403 },
          );
        }
        if (updateOutcome.kind === "not_found" || !updateOutcome.data) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }

        const data = updateOutcome.data;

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

        logSafeError("resource.update.failed", error, {
          operation: "update_resource",
          stage: "database_write",
          errorCategory: getSafeErrorCategory(error),
        });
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
          "resource-mutation",
          30,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        const deletion = await transaction(async (client) => {
          const resourceResult = await client.query<{
            file_url: string;
            uploaded_by: string;
          }>(
            "SELECT file_url, uploaded_by FROM public.resources WHERE id = $1 FOR UPDATE",
            [id],
          );
          const resource = resourceResult.rows[0];
          if (!resource) {
            return null;
          }

          const profileResult = await client.query<{ role: string }>(
            "SELECT role FROM public.profiles WHERE id = $1",
            [userId],
          );
          const isOwner = resource.uploaded_by === userId;
          const isStaff =
            profileResult.rows[0]?.role === "admin" ||
            profileResult.rows[0]?.role === "moderator";
          if (!isOwner && !isStaff) {
            throw new AuthorizationError();
          }
          if (isStaff && !isOwner) {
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
        if ("passwordFailure" in deletion) {
          return deletion.passwordFailure;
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
            logSafeError("resource.private_file_cleanup.failed", cleanupError, {
              operation: "delete_resource_file",
              stage: "object_cleanup",
              errorCategory: getSafeErrorCategory(cleanupError),
            });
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

        logSafeError("resource.delete.failed", error, {
          operation: "delete_resource",
          stage: "database_or_storage",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to delete resource" },
          { status: 500 },
        );
      }
    }, request);
  },
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
