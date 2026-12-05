/**
 * Assignments API - CRUD operations for user assignments
 */
import { NextRequest, NextResponse } from "next/server";
import { withAccountRateLimit, withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { query } from "@/lib/database/client";
import { createAssignmentSchema } from "@/lib/validation";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  return withAuth(async (userId, req) => {
    try {
      const body = await req.json();
      const parsed = createAssignmentSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid assignment",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }
      const data = parsed.data;
      const rateLimit = await withAccountRateLimit(
        userId,
        "assignment-create",
        10,
      );
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      const result = await query(
        `INSERT INTO assignments (user_id, title, subject, description, due_date, priority, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
         RETURNING *`,
        [userId, data.title, data.subject, data.description, data.due_date, data.priority, data.status]
      );

      revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
      revalidateTag(`assignments-${userId}`, {});
      revalidateTag(`dashboard-${userId}`, {});

      return NextResponse.json({ assignment: result.rows[0] }, { status: 201 });
    } catch (error) {
      logSafeError("assignment.create.failed", error, {
        operation: "create_assignment",
        stage: "database_write",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json({ error: "Failed to create assignment" }, { status: 500 });
    }
  }, request);
});

export { handlePOST as POST };
