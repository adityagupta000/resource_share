import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { query } from "@/lib/database/client";

// POST /api/feedback - Create feedback
export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for") || "unknown";
  const rateLimitResult = await withRateLimit(
    request,
    `feedback-create-${ip}`,
    5,
  );

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }

  return withAuth(async (userId, req) => {
    try {
      const body = await req.json();

      if (!body.type || !body.title || !body.description) {
        return NextResponse.json(
          { error: "Missing required fields" },
          { status: 400 }
        );
      }

      const result = await query(
        `INSERT INTO feedback (type, title, description, user_id)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [body.type, body.title, body.description, userId]
      );

      revalidateTag(CACHE_TAGS.FEEDBACK, {});

      return NextResponse.json({ success: true, data: result.rows[0] });
    } catch (error) {
      console.error("[API] Feedback creation error:", error);
      return NextResponse.json(
        { error: "Failed to create feedback" },
        { status: 500 }
      );
    }
  }, request);
}
