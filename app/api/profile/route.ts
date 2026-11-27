import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { query } from "@/lib/database/client";
import { updateProfileSchema } from "@/lib/validation";

// PATCH /api/profile - Update user profile (CSRF Protected)
const handlePATCH = withCSRFProtection(async (request: NextRequest) => {
  return withAuth(async (userId, req) => {
    try {
      const parsed = updateProfileSchema.safeParse(await req.json());
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid profile" },
          { status: 400 },
        );
      }
      const body = parsed.data;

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

      if (fields.length === 0) {
        return NextResponse.json(
          { error: "No fields to update" },
          { status: 400 }
        );
      }

      fields.push(`updated_at = NOW()`);
      values.push(userId);

      const result = await query(
        `UPDATE profiles
         SET ${fields.join(', ')}
         WHERE id = $${paramIndex}
         RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        return NextResponse.json(
          { error: "Profile not found" },
          { status: 404 }
        );
      }

      // Revalidate cache
      revalidateTag(CACHE_TAGS.PROFILES, {});
      revalidatePath("/profile", "page");
      revalidatePath("/dashboard", "page");

      return NextResponse.json({ success: true, data: result.rows[0] });
    } catch (error) {
      console.error("[API] Profile update error:", error);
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
      return NextResponse.json(
        { error: "Failed to update profile" },
        { status: 500 }
      );
    }
  }, request);
});

export { handlePATCH as PATCH };
