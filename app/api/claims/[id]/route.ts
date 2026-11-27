import { type NextRequest, NextResponse } from "next/server";
import { requireAuth, UnauthorizedError } from "@/lib/auth/middleware";
import { transaction } from "@/lib/database/client";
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

      const updatedClaim = await transaction(async (client) => {
        const claimReference = await client.query(
          "SELECT item_id FROM public.claims WHERE id = $1",
          [claimId],
        );
        if (!claimReference.rows[0]) {
          throw new Error("CLAIM_NOT_FOUND");
        }

        const itemResult = await client.query(
          `SELECT id, user_id, title, status,
                  (expires_at IS NOT NULL AND expires_at <= NOW()) AS expired
           FROM public.lost_items
           WHERE id = $1
           FOR UPDATE`,
          [claimReference.rows[0].item_id],
        );
        const item = itemResult.rows[0];
        if (!item) {
          throw new Error("CLAIM_NOT_FOUND");
        }
        if (item.user_id !== user.id) {
          throw new Error("CLAIM_FORBIDDEN");
        }

        const claimResult = await client.query(
          `SELECT id, item_id, claimer_id, claim_status,
                  claim_description, claimed_at, resolved_at
           FROM public.claims
           WHERE id = $1 AND item_id = $2
           FOR UPDATE`,
          [claimId, item.id],
        );
        const claim = claimResult.rows[0];
        if (!claim) {
          throw new Error("CLAIM_NOT_FOUND");
        }

        const newStatus = action === "approve" ? "approved" : "rejected";
        if (claim.claim_status === newStatus) {
          return claim;
        }
        if (claim.claim_status !== "pending") {
          throw new Error("CLAIM_CONFLICT");
        }
        if (item.status === "expired" || item.expired) {
          throw new Error("ITEM_EXPIRED");
        }
        if (item.status === "claimed") {
          throw new Error("ITEM_CLAIMED");
        }
        if (action === "approve") {
          const approved = await client.query(
            `SELECT 1 FROM public.claims
             WHERE item_id = $1
               AND claim_status = 'approved'
               AND id <> $2
             LIMIT 1`,
            [item.id, claimId],
          );
          if (approved.rows[0]) {
            throw new Error("CLAIM_CONFLICT");
          }
        }

        const updateResult = await client.query(
          `UPDATE public.claims
           SET claim_status = $1, resolved_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [newStatus, claimId],
        );
        if (action === "approve") {
          await client.query(
            `UPDATE public.lost_items SET status = 'claimed' WHERE id = $1`,
            [item.id],
          );
        }
        const replyText =
          action === "approve"
            ? `Your claim for "${item.title}" has been approved.`
            : `Your claim for "${item.title}" was not approved.`;
        await client.query(
          `INSERT INTO public.item_messages
           (item_id, sender_id, receiver_id, message_text)
           VALUES ($1, $2, $3, $4)`,
          [item.id, user.id, claim.claimer_id, replyText],
        );
        return updateResult.rows[0];
      });

      revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
      revalidateTag(`lost-item-${updatedClaim.item_id}`, {});
      revalidateTag(CACHE_TAGS.CLAIMS, {});
      revalidateTag(`claims-${updatedClaim.claimer_id}`, {});

      return NextResponse.json(updatedClaim, { status: 200 });
    } catch (error: any) {
      console.error("[API] Claim update error:", error);
      if (error instanceof UnauthorizedError) {
        return NextResponse.json(
          { error: "Unauthorized" },
          { status: 401, headers: { "Cache-Control": "private, no-store" } },
        );
      }
      if (error instanceof Error) {
        if (error.message === "CLAIM_NOT_FOUND") {
          return NextResponse.json({ error: "Claim not found" }, { status: 404 });
        }
        if (error.message === "CLAIM_FORBIDDEN") {
          return NextResponse.json(
            { error: "Only the item owner can review this claim" },
            { status: 403 },
          );
        }
        if (error.message === "CLAIM_CONFLICT") {
          return NextResponse.json(
            { error: "Claim decision conflicts with the current state" },
            { status: 409 },
          );
        }
        if (error.message === "ITEM_EXPIRED") {
          return NextResponse.json({ error: "Item is expired" }, { status: 409 });
        }
        if (error.message === "ITEM_CLAIMED") {
          return NextResponse.json(
            { error: "Item has already been claimed" },
            { status: 409 },
          );
        }
      }
      return NextResponse.json(
        { error: "Failed to update claim" },
        { status: 500 },
      );
    }
  },
);

export { handlePATCH as PATCH };
