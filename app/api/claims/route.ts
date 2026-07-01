import { type NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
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
    const user = await requireAuth(request);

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
    const itemResult = await query(
      `SELECT user_id FROM lost_items WHERE id = $1`,
      [item_id]
    );

    const item = itemResult.rows[0];

    if (!item) {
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
    const claimResult = await query(
      `INSERT INTO claims (item_id, claimer_id, claim_description, claim_status)
      VALUES ($1, $2, $3, 'pending')
      RETURNING *`,
      [item_id, user.id, claim_description.trim()]
    );

    const claim = claimResult.rows[0];

    // ============================================
    // NEW: auto-send an opening message from the claimer to the
    // item owner, so the claim shows up in the Messages thread
    // immediately instead of sitting invisibly in the claims table.
    // If this insert fails for some reason, we don't fail the whole
    // request — the claim itself already succeeded, so we just log
    // it and move on rather than rolling back a successful claim.
    // ============================================
    try {
      await query(
        `INSERT INTO item_messages (item_id, sender_id, receiver_id, message_text)
        VALUES ($1, $2, $3, $4)`,
        [item_id, user.id, item.user_id, `Claim submitted: "${claim_description.trim()}"`]
      );
    } catch (messageError) {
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
