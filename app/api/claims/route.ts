import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  // Rate limiting - 20 claims per minute per user
  const rateLimit = await withRateLimit(request, "claims", 20);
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
    const { item_id, claim_description } = body;

    if (!item_id || !claim_description?.trim()) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    // ✅ Fetch item to verify user is not the owner
    const { data: item, error: itemError } = await supabase
      .from("lost_items")
      .select("user_id")
      .eq("id", item_id)
      .single();

    if (itemError || !item) {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    // ✅ Prevent users from claiming their own items
    if (item.user_id === user.id) {
      return NextResponse.json(
        { error: "You cannot claim your own item" },
        { status: 403 },
      );
    }

    // Insert claim
    const { error: claimError, data: claim } = await supabase
      .from("claims")
      .insert({
        item_id,
        claimer_id: user.id,
        claim_description: claim_description.trim(),
        claim_status: "pending",
      })
      .select()
      .single();

    if (claimError) throw claimError;

    // Revalidate cache
    revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
    revalidateTag(`lost-item-${item_id}`, {});

    return NextResponse.json(claim, { status: 201 });
  } catch (error: any) {
    console.error("[API] Claim error:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 },
    );
  }
});

export { handlePOST as POST };
