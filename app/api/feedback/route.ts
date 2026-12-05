import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { query } from "@/lib/database/client";
import { withCSRFProtection } from "@/lib/csrf.server";
import { createFeedbackSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

// POST /api/feedback - Create feedback
async function handlePOST(request: NextRequest) {
  const rateLimitResult = await withAuthenticatedRateLimit(
    request,
    "feedback-create",
    5,
  );

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }
  const userId = rateLimitResult.userId!;
  try {
      const parsed = createFeedbackSchema.safeParse(await request.json());
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid feedback",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }
      const body = parsed.data;
      const roleResult = await query<{ role: string }>(
        "SELECT role FROM profiles WHERE id = $1",
        [userId],
      );
      if (roleResult.rows[0]?.role === "moderator") {
        return NextResponse.json(
          { error: "Forbidden" },
          { status: 403 },
        );
      }

      const result = await query(
        `INSERT INTO feedback (type, subject, description, priority, resource_id, screenshot_url, user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, user_id, type, subject, description, priority, status,
                   resource_id, screenshot_url, created_at, updated_at, resolved_at`,
        [
          body.type,
          body.subject,
          body.description,
          body.priority,
          body.resource_id || null,
          body.screenshot_url || null,
          userId,
        ]
      );

      revalidateTag(CACHE_TAGS.FEEDBACK, {});

      return NextResponse.json({ success: true, data: result.rows[0] }, { status: 201 });
    } catch (error) {
      logSafeError("feedback.create.failed", error, {
        operation: "create_feedback",
        stage: "database_write",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json(
        { error: "Failed to create feedback" },
        { status: 500 }
      );
  }
}

export const POST = withCSRFProtection(handlePOST);
