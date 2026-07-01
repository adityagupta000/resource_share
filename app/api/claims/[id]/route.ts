import { type NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      const { id: claimId } = await context.params;
      const user = await requireAuth(request);

      const { action } = await request.json();
      if (action !== "approve" && action !== "reject") {
        return NextResponse.json(
          { error: "Action must be 'approve' or 'reject'" },
          { status: 400 },
        );
      }

      // Fetch the claim along with its item, so we can confirm the
      // current user actually owns the item this claim is on.
      const claimResult = await query(
        `SELECT
          c.*,
          li.id as item_id,
          li.user_id as item_user_id,
          li.title as item_title
        FROM claims c
        JOIN lost_items li ON c.item_id = li.id
        WHERE c.id = $1`,
        [claimId]
      );

      const claim = claimResult.rows[0];

      if (!claim) {
        return NextResponse.json({ error: "Claim not found" }, { status: 404 });
      }

      if (claim.item_user_id !== user.id) {
        return NextResponse.json(
          { error: "Only the item owner can review this claim" },
          { status: 403 },
        );
      }

      const newStatus = action === "approve" ? "approved" : "rejected";

      const updateResult = await query(
        `UPDATE claims
        SET claim_status = $1, resolved_at = $2
        WHERE id = $3
        RETURNING *`,
        [newStatus, new Date().toISOString(), claimId]
      );

      const updatedClaim = updateResult.rows[0];

      // Approving a claim also marks the item itself as claimed,
      // so it stops showing up as an open "lost"/"found" listing.
      if (action === "approve") {
        await query(
          `UPDATE lost_items SET status = 'claimed' WHERE id = $1`,
          [claim.item_id]
        );
      }

      // Send a reply message back to the claimer so they see the
      // decision in the same conversation thread, not just a status
      // change they'd have to go looking for.
      const replyText =
        action === "approve"
          ? `Your claim for "${claim.item_title}" has been approved. Please coordinate pickup with the owner.`
          : `Your claim for "${claim.item_title}" was not approved.`;

      try {
        await query(
          `INSERT INTO item_messages (item_id, sender_id, receiver_id, message_text)
          VALUES ($1, $2, $3, $4)`,
          [claim.item_id, user.id, claim.claimer_id, replyText]
        );
      } catch (messageError) {
        console.error(
          "[API] Failed to send claim decision message:",
          messageError,
        );
      }

      revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
      revalidateTag(`lost-item-${claim.item_id}`, {});
      revalidateTag(CACHE_TAGS.CLAIMS, {});
      revalidateTag(`claims-${claim.claimer_id}`, {});

      return NextResponse.json(updatedClaim, { status: 200 });
    } catch (error: any) {
      console.error("[API] Claim update error:", error);
      return NextResponse.json(
        { error: error.message || "Internal server error" },
        { status: 500 },
      );
    }
  },
);

export { handlePATCH as PATCH };
