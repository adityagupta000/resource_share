// Save as: app/api/lost-items/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  const rateLimit = await withRateLimit(request, "lost-items-create", 10);
  if (!rateLimit.success) {
    return rateLimit.response!;
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      title,
      description,
      category,
      location,
      status,
      reward_offered,
      date_lost,
      item_image_url,
    } = body;

    if (!title?.trim() || !description?.trim()) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    const { data, error } = await supabase
      .from("lost_items")
      .insert({
        user_id: user.id,
        title: title.trim(),
        description: description.trim(),
        category,
        location,
        status,
        reward_offered: reward_offered || null,
        date_lost: date_lost || null,
        item_image_url: item_image_url || null,
      })
      .select()
      .single();

    if (error) throw error;

    // This is the line that was missing — without it, getCachedLostItems
    // keeps serving the old list for up to CACHE_DURATION.SHORT (60s).
    // Second argument matches the signature used elsewhere in this
    // codebase (see app/api/claims/route.ts) for your Next.js version.
    revalidateTag(CACHE_TAGS.LOST_ITEMS, {});

    return NextResponse.json(data, { status: 201 });
  } catch (error: any) {
    console.error("[API] Create lost item error:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 },
    );
  }
});

export { handlePOST as POST };
