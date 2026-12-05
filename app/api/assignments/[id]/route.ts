// app/api/assignments/[id]/route.ts
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAccountRateLimit, withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { validateUUID } from "@/lib/authorization";
import { query } from "@/lib/database/client";
import { updateAssignmentSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

// PATCH /api/assignments/:id - Update assignment (CSRF Protected)
const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async (userId, req) => {
      try {
        validateUUID(id);
      } catch {
        return NextResponse.json(
          { error: "Invalid assignment ID" },
          { status: 400 },
        );
      }

      try {
        const parsed = updateAssignmentSchema.safeParse(await req.json());
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message || "Invalid assignment" },
            { status: 400 },
          );
        }
        const body = parsed.data;

        // Build dynamic UPDATE query
        const fields: string[] = [];
        const values: any[] = [];
        let paramIndex = 1;

        if (body.title !== undefined) {
          fields.push(`title = $${paramIndex++}`);
          values.push(body.title);
        }
        if (body.subject !== undefined) {
          fields.push(`subject = $${paramIndex++}`);
          values.push(body.subject);
        }
        if (body.description !== undefined) {
          fields.push(`description = $${paramIndex++}`);
          values.push(body.description);
        }
        if (body.due_date !== undefined) {
          fields.push(`due_date = $${paramIndex++}`);
          values.push(body.due_date);
        }
        if (body.status !== undefined) {
          const statusIndex = paramIndex++;
          fields.push(`status = $${statusIndex}`);
          values.push(body.status);
          fields.push(
            `completed_at = CASE WHEN $${statusIndex} = 'completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END`,
          );
        }
        if (body.priority !== undefined) {
          fields.push(`priority = $${paramIndex++}`);
          values.push(body.priority);
        }

        if (fields.length === 0) {
          return NextResponse.json(
            { error: "No fields to update" },
            { status: 400 }
          );
        }

        const rateLimit = await withAccountRateLimit(
          userId,
          "assignment-update",
          30,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        fields.push(`updated_at = NOW()`);
        values.push(id, userId);

        const result = await query(
          `UPDATE assignments
           SET ${fields.join(', ')}
           WHERE id = $${paramIndex++} AND user_id = $${paramIndex++}
           RETURNING *`,
          values
        );

        if (result.rows.length === 0) {
          return NextResponse.json(
            { error: "Assignment not found or access denied" },
            { status: 404 },
          );
        }

        revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
        revalidateTag(`assignments-${userId}`, {});
        revalidateTag(`dashboard-${userId}`, {});

        return NextResponse.json({ success: true, data: result.rows[0] });
      } catch (error) {
        logSafeError("assignment.update.failed", error, {
          operation: "update_assignment",
          stage: "database_write",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to update assignment" },
          { status: 500 },
        );
      }
    }, request);
  },
);

export { handlePATCH as PATCH };

// DELETE /api/assignments/:id - Delete assignment (CSRF Protected)
const handleDELETE = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;

    return withAuth(async (userId) => {
      try {
        validateUUID(id);
      } catch {
        return NextResponse.json(
          { error: "Invalid assignment ID" },
          { status: 400 },
        );
      }

      const rateLimit = await withAccountRateLimit(
        userId,
        "assignment-delete",
        30,
      );
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      try {
        const result = await query(
          "DELETE FROM assignments WHERE id = $1 AND user_id = $2 RETURNING id",
          [id, userId]
        );

        if (result.rows.length === 0) {
          return NextResponse.json(
            { error: "Assignment not found or access denied" },
            { status: 404 },
          );
        }

        revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
        revalidateTag(`assignments-${userId}`, {});
        revalidateTag(`dashboard-${userId}`, {});

        return NextResponse.json({ success: true });
      } catch (error) {
        logSafeError("assignment.delete.failed", error, {
          operation: "delete_assignment",
          stage: "database_write",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to delete assignment" },
          { status: 500 },
        );
      }
    }, request);
  },
);

export { handleDELETE as DELETE };

// GET /api/assignments/:id - Get single assignment
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  return withAuth(async (userId) => {
    try {
      validateUUID(id);
    } catch {
      return NextResponse.json(
        { error: "Invalid assignment ID" },
        { status: 400 },
      );
    }

    try {
      const result = await query(
        "SELECT * FROM assignments WHERE id = $1 AND user_id = $2",
        [id, userId]
      );

      if (result.rows.length === 0) {
        return NextResponse.json(
          { error: "Assignment not found" },
          { status: 404 }
        );
      }

      return NextResponse.json({ data: result.rows[0] }, { status: 200 });
    } catch (error) {
      logSafeError("assignment.read.failed", error, {
        operation: "read_assignment",
        stage: "database_read",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json(
        { error: "Failed to fetch assignment" },
        { status: 500 },
      );
    }
  }, request);
}
