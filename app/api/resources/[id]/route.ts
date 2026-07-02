// app/api/resources/[id]/route.ts - FIXED
import { type NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  verifyResourceOwnershipOrAdmin,
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";

// GET /api/resources/:id - Get single resource (public read)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  try {
    validateUUID(id);

    const result = await query(
      `SELECT r.*, p.name as profile_name, p.profile_picture, p.email as profile_email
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

    const data = result.rows[0];

    // ✅ REMOVED: View tracking is handled by page components (/resources/[id] and /resources/preview/[id])
    // This prevents duplicate view increments and ensures consistent counts
    // View tracking moved to server-side page components that can properly fetch updated data

    return NextResponse.json(data);
  } catch (error: any) {
    console.error("[API] Resource fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch resource" },
      { status: 500 },
    );
  }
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

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);

        await verifyResourceOwnershipOrAdmin(userId, id);

        // Get file path before deleting record
        const resourceResult = await query(
          "SELECT file_url, uploaded_by FROM resources WHERE id = $1",
          [id]
        );

        const resource = resourceResult.rows[0];

        // Delete database record
        const deleteResult = await query(
          "DELETE FROM resources WHERE id = $1 RETURNING id",
          [id]
        );

        if (deleteResult.rows.length === 0) {
          return NextResponse.json(
            { error: "Resource not found" },
            { status: 404 },
          );
        }

        // ✅ Delete file from storage (fire and forget) - Uses Supabase Storage
        if (resource?.file_url) {
          const { createClient } = await import("@supabase/supabase-js");
          const supabaseStorage = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
          );
          const filePath = resource.file_url.split("/").slice(-3).join("/");
          supabaseStorage.storage
            .from("resources")
            .remove([filePath])
            .catch((err: any) =>
              console.error("Failed to delete file from storage:", err),
            );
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
