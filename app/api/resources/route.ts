// app/api/resources/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

// POST /api/resources - Create resource (with rate limiting)
export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for") || "unknown";
  const rateLimitResult = await withRateLimit(
    request,
    `resource-create-${ip}`,
    10,
  );

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }

  return withAuth(async (userId, req) => {
    try {
      const body = await req.json();

      if (!body.title || !body.category || !body.subject) {
        return NextResponse.json(
          { error: "Missing required fields" },
          { status: 400 }
        );
      }

      const result = await query(
        `INSERT INTO resources (
          title, description, category, subject, semester, branch,
          file_url, file_name, file_size, file_type, tags,
          downloads, views, uploaded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *`,
        [
          body.title,
          body.description || null,
          body.category,
          body.subject,
          body.semester || null,
          body.branch || null,
          body.file_url,
          body.file_name,
          body.file_size || 0,
          body.file_type || "application/pdf",
          body.tags || [],
          body.downloads || 0,
          body.views || 0,
          userId,
        ]
      );

      // ✅ FIX: Invalidate both tags AND paths
      revalidateTag(CACHE_TAGS.RESOURCES, {});
      revalidatePath("/resources");
      revalidatePath("/dashboard");

      return NextResponse.json({ success: true, data: result.rows[0] });
    } catch (error) {
      console.error("[API] Resource create error:", error);
      return NextResponse.json(
        { error: "Failed to create resource" },
        { status: 500 }
      );
    }
  }, request);
}
