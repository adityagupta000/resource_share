import { type NextRequest, NextResponse } from "next/server";
import { transaction } from "@/lib/database/client";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { validateUUID } from "@/lib/authorization";
import { claimDecisionSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      const { id: claimId } = await context.params;
      try {
        validateUUID(claimId);
      } catch {
        return NextResponse.json(
          { error: "Invalid claim ID" },
          { status: 400 },
        );
      }

      const parsed = claimDecisionSchema.safeParse(
        await request.json().catch(() => null),
      );
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message || "Invalid claim decision",
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
          { status: 400 },
        );
      }
      const { action } = parsed.data;

      const rateLimit = await withAuthenticatedRateLimit(
        request,
        "claim-decision",
        20,
      );
      if (!rateLimit.success) {
        return rateLimit.response!;
      }
      const userId = rateLimit.userId!;

      const decision = await transaction(async (client) => {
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
        if (item.user_id !== userId) {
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
          return { claim, rejectedClaimerIds: [] as string[] };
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

        let rejectedClaimerIds: string[] = [];
        if (action === "approve") {
          const rejectedClaims = await client.query<{ claimer_id: string }>(
            `UPDATE public.claims
             SET claim_status = 'rejected', resolved_at = NOW()
             WHERE item_id = $1
               AND id <> $2
               AND claim_status = 'pending'
             RETURNING claimer_id`,
            [item.id, claimId],
          );
          rejectedClaimerIds = rejectedClaims.rows.map(({ claimer_id }) => claimer_id);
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
            `UPDATE public.lost_items
             SET status = 'claimed',
                 claimed_at = COALESCE(claimed_at, NOW()),
                 expires_at = NOW() + INTERVAL '24 hours'
             WHERE id = $1`,
            [item.id],
          );
          for (const claimerId of rejectedClaimerIds) {
            await client.query(
              `INSERT INTO public.item_messages
               (item_id, sender_id, receiver_id, message_text)
               VALUES ($1, $2, $3, $4)`,
              [
                item.id,
                userId,
                claimerId,
                `Your claim for "${item.title}" was not approved because another claimant was selected.`,
              ],
            );
          }
        }
        const replyText =
          action === "approve"
            ? `Your claim for "${item.title}" has been approved.`
            : `Your claim for "${item.title}" was not approved.`;
        await client.query(
          `INSERT INTO public.item_messages
           (item_id, sender_id, receiver_id, message_text)
           VALUES ($1, $2, $3, $4)`,
          [item.id, userId, claim.claimer_id, replyText],
        );
        return {
          claim: updateResult.rows[0],
          rejectedClaimerIds,
        };
      });

      revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
      revalidateTag(`lost-item-${decision.claim.item_id}`, {});
      revalidateTag(CACHE_TAGS.CLAIMS, {});
      revalidateTag(`claims-${decision.claim.claimer_id}`, {});
      for (const claimerId of decision.rejectedClaimerIds) {
        revalidateTag(`claims-${claimerId}`, {});
      }

      return NextResponse.json(decision.claim, { status: 200 });
    } catch (error: any) {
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
      logSafeError("claim.decision.failed", error, {
        operation: "resolve_claim",
        stage: "database_transaction",
        errorCategory: getSafeErrorCategory(error),
      });
      return NextResponse.json(
        { error: "Failed to update claim" },
        { status: 500 },
      );
    }
  },
);

export { handlePATCH as PATCH };
