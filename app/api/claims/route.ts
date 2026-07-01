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

    // Fetch item to verify user is not the owner, and to get the
    // owner's id so we know who the opening message goes to.
    const { data: item, error: itemError } = await supabase
      .from("lost_items")
      .select("user_id")
      .eq("id", item_id)
      .single();

    if (itemError || !item) {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    // Prevent users from claiming their own items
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

    // ============================================
    // NEW: auto-send an opening message from the claimer to the
    // item owner, so the claim shows up in the Messages thread
    // immediately instead of sitting invisibly in the claims table.
    // If this insert fails for some reason, we don't fail the whole
    // request — the claim itself already succeeded, so we just log
    // it and move on rather than rolling back a successful claim.
    // ============================================
    const { error: messageError } = await supabase
      .from("item_messages")
      .insert({
        item_id,
        sender_id: user.id,
        receiver_id: item.user_id,
        message_text: `Claim submitted: "${claim_description.trim()}"`,
      });

    if (messageError) {
      console.error(
        "[API] Failed to create opening message for claim:",
        messageError,
      );
    }

    // Revalidate cache
    revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
    revalidateTag(`lost-item-${item_id}`, {});
    revalidateTag(CACHE_TAGS.CLAIMS, {});
    revalidateTag(`claims-${user.id}`, {});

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
