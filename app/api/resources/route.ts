// app/api/resources/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

// ... existing GET function ...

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

  return withAuth(async (userId, supabase) => {
    const body = await request.json();

    if (!body.title || !body.category || !body.subject) {
      throw new Error("Missing required fields");
    }

    const { data, error } = await supabase
      .from("resources")
      .insert({
        ...body,
        uploaded_by: userId,
      })
      .select()
      .single();

    if (error) throw error;

    // ✅ FIX: Invalidate both tags AND paths
    revalidateTag(CACHE_TAGS.RESOURCES, {});
    revalidatePath("/resources");
    revalidatePath("/dashboard");

    return { success: true, data };
  });
}
