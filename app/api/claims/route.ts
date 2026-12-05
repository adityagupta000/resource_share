import { type NextRequest, NextResponse } from "next/server";
import { UnauthorizedError } from "@/lib/auth/middleware";
import { transaction } from "@/lib/database/client";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { createClaimSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  try {
    const parsed = createClaimSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid claim",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    // Rate limiting - 20 claims per minute per user
    const rateLimit = await withAuthenticatedRateLimit(request, "claims", 20);
    if (!rateLimit.success) {
      return rateLimit.response!;
    }
    const userId = rateLimit.userId!;
    const { item_id, claim_description } = parsed.data;

    const claim = await transaction(async (client) => {
      const itemResult = await client.query(
        `SELECT user_id, status,
                (expires_at IS NOT NULL AND expires_at <= NOW()) AS expired
         FROM public.lost_items
         WHERE id = $1
         FOR UPDATE`,
        [item_id],
      );
      const item = itemResult.rows[0];
      if (!item) {
        throw new Error("ITEM_NOT_FOUND");
      }
      if (item.user_id === userId) {
        throw new Error("SELF_CLAIM");
      }
      const existing = await client.query(
        `SELECT * FROM public.claims
         WHERE item_id = $1 AND claimer_id = $2
         FOR UPDATE`,
        [item_id, userId],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].claim_description === claim_description.trim()) {
          return { ...existing.rows[0], _retry: true };
        }
        throw new Error("CLAIM_CONFLICT");
      }
      if (item.status === "expired" || item.expired) {
        throw new Error("ITEM_EXPIRED");
      }
      if (item.status === "claimed") {
        throw new Error("ITEM_CLAIMED");
      }

      const claimResult = await client.query(
        `INSERT INTO public.claims
         (item_id, claimer_id, claim_description, claim_status)
         VALUES ($1, $2, $3, 'pending')
         RETURNING *`,
        [item_id, userId, claim_description],
      );
      await client.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)`,
        [
          item_id,
          userId,
          item.user_id,
          `Claim submitted: "${claim_description}"`,
        ],
      );
      return claimResult.rows[0];
    });

    // Revalidate cache
    revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
    revalidateTag(`lost-item-${item_id}`, {});
    revalidateTag(CACHE_TAGS.CLAIMS, {});
    revalidateTag(`claims-${userId}`, {});

    const { _retry, ...claimBody } = claim as typeof claim & { _retry?: boolean };
    return NextResponse.json(claimBody, { status: _retry ? 200 : 201 });
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof Error) {
      if (error.message === "ITEM_NOT_FOUND") {
        return NextResponse.json({ error: "Item not found" }, { status: 404 });
      }
      if (error.message === "SELF_CLAIM") {
        return NextResponse.json(
          { error: "You cannot claim your own item" },
          { status: 403 },
        );
      }
      if (error.message === "ITEM_EXPIRED") {
        return NextResponse.json({ error: "Item is expired" }, { status: 409 });
      }
      if (error.message === "ITEM_CLAIMED") {
        return NextResponse.json({ error: "Item has already been claimed" }, { status: 409 });
      }
      if (error.message === "CLAIM_CONFLICT") {
        return NextResponse.json(
          { error: "A conflicting claim already exists" },
          { status: 409 },
        );
      }
    }
    logSafeError("claim.create.failed", error, {
      operation: "create_claim",
      stage: "database_transaction",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to submit claim" },
      { status: 500 },
    );
  }
});

export { handlePOST as POST };
