// app/api/assignments/route.ts - CSRF PROTECTED
import type { NextRequest } from "next/server";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const ip = request.headers.get("x-forwarded-for") || "unknown";
  const rateLimitResult = await withRateLimit(
    request,
    `assignment-create-${ip}`,
    20
  );

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }

  return withAuth(async (userId, supabase) => {
    const body = await request.json();

    if (!body.title || !body.due_date) {
      throw new Error("Missing required fields");
    }

    const { data, error } = await supabase
      .from("assignments")
      .insert({
        ...body,
        user_id: userId,
      })
      .select()
      .single();

    if (error) throw error;

    revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
    revalidateTag(`assignments-${userId}`, {});
    revalidateTag(`dashboard-${userId}`, {});

    return { success: true, data };
  });
});

export { handlePOST as POST };
