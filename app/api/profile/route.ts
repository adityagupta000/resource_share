import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAccountRateLimit, withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { query, transaction } from "@/lib/database/client";
import { getFileIdFromReference } from "@/lib/storage/assets";
import { updateProfileSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

class UnattachableProfilePictureError extends Error {}

// PATCH /api/profile - Update user profile (CSRF Protected)
const handlePATCH = withCSRFProtection(async (request: NextRequest) => {
  return withAuth(async (userId, req) => {
    try {
      const parsed = updateProfileSchema.safeParse(
        await req.json().catch(() => null),
      );
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid profile",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }
      const body = parsed.data;
      const { profile_picture_asset_id: profilePictureAssetId } = body;

      // Build dynamic UPDATE query
      const fields: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      if (body.name !== undefined) {
        fields.push(`name = $${paramIndex++}`);
        values.push(body.name);
      }
      if (body.roll_number !== undefined) {
        fields.push(`roll_number = $${paramIndex++}`);
        values.push(body.roll_number);
      }
      if (body.semester !== undefined) {
        fields.push(`semester = $${paramIndex++}`);
        values.push(body.semester);
      }
      if (body.branch !== undefined) {
        fields.push(`branch = $${paramIndex++}`);
        values.push(body.branch);
      }
      if (profilePictureAssetId) {
        fields.push(`profile_picture = $${paramIndex++}`);
        values.push(`/api/files/${profilePictureAssetId}`);
      }

      if (fields.length === 0) {
        return NextResponse.json(
          { error: "No fields to update" },
          { status: 400 }
        );
      }

      const rateLimit = await withAccountRateLimit(userId, "profile-update", 30);
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      fields.push(`updated_at = NOW()`);
      values.push(userId);

      const updateSql = `UPDATE public.profiles
         SET ${fields.join(', ')}
         WHERE id = $${paramIndex}
         RETURNING *`;
      const profile = profilePictureAssetId
        ? await transaction(async (client) => {
        let previousPictureId: string | null = null;
        const currentProfile = await client.query<{ profile_picture: string | null }>(
          "SELECT profile_picture FROM public.profiles WHERE id = $1 FOR UPDATE",
          [userId],
        );
        if (!currentProfile.rows[0]) {
          return null;
        }
        previousPictureId = getFileIdFromReference(
          currentProfile.rows[0].profile_picture,
        );

        const asset = await client.query(
          `SELECT id FROM public.file_assets
             WHERE id = $1 AND owner_id = $2 AND purpose = 'profile'
               AND status = 'temporary' AND expires_at > NOW()
               AND resource_id IS NULL AND lost_item_id IS NULL
             FOR UPDATE`,
          [profilePictureAssetId, userId],
        );
        if (asset.rowCount !== 1) {
          throw new UnattachableProfilePictureError();
        }

        const result = await client.query(updateSql, values);
        if (result.rows.length === 0) {
          return null;
        }

        const attached = await client.query(
          `UPDATE public.file_assets
             SET status = 'active', expires_at = NULL
             WHERE id = $1 AND owner_id = $2 AND purpose = 'profile'
               AND status = 'temporary' AND expires_at > NOW()
               AND resource_id IS NULL AND lost_item_id IS NULL`,
          [profilePictureAssetId, userId],
        );
        if (attached.rowCount !== 1) {
          throw new UnattachableProfilePictureError();
        }

        if (previousPictureId && previousPictureId !== profilePictureAssetId) {
          await client.query(
            `UPDATE public.file_assets
               SET status = 'pending_deletion', expires_at = NULL
               WHERE id = $1 AND owner_id = $2 AND purpose = 'profile'
                 AND status = 'active'`,
            [previousPictureId, userId],
          );
        }

        return result.rows[0];
      })
        : (await query(updateSql, values)).rows[0] ?? null;

      if (!profile) {
        return NextResponse.json(
          { error: "Profile not found" },
          { status: 404 }
        );
      }

      // Revalidate cache
      revalidateTag(CACHE_TAGS.PROFILES, {});
      revalidatePath("/profile", "page");
      revalidatePath("/dashboard", "page");

      return NextResponse.json({ success: true, data: profile });
    } catch (error) {
      if (error instanceof UnattachableProfilePictureError) {
        return NextResponse.json(
          { error: "Uploaded profile picture is unavailable" },
          { status: 404, headers: { "Cache-Control": "private, no-store" } },
        );
      }
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        return NextResponse.json(
          { error: "Roll number is already in use" },
          { status: 409 },
        );
      }
      logSafeError("profile.update.failed", error, {
        operation: "update_profile",
        stage: "database_write",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json(
        { error: "Failed to update profile" },
        { status: 500 }
      );
    }
  }, request);
});

export { handlePATCH as PATCH };
