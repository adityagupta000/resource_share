import { type NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  verifyLostItemOwnership,
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";

// GET /api/lost-items/:id - Get single lost item
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    validateUUID(id);

    const result = await query(
      `SELECT li.*, p.name, p.profile_picture, p.email, p.reputation_score
       FROM lost_items li
       LEFT JOIN profiles p ON li.user_id = p.id
       WHERE li.id = $1`,
      [id]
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

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);

        // Check if user is owner or admin
        const [itemResult, profileResult] = await Promise.all([
          query("SELECT user_id, item_image_url FROM lost_items WHERE id = $1", [id]),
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

        // Delete from database
        await query("DELETE FROM lost_items WHERE id = $1", [id]);

        // Delete image file if exists (fire and forget)
        if (itemResult.rows[0].item_image_url) {
          const { deleteFile } = await import("@/lib/storage/local");
          const filePath = itemResult.rows[0].item_image_url.replace("/uploads/", "");
          deleteFile(filePath).catch((err) =>
            console.error("Failed to delete image file:", err)
          );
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
