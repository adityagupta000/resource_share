import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { UnauthorizedError } from "@/lib/auth/middleware";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { query, transaction } from "@/lib/database/client";
import { createLostItemMessageSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { validateUUID } from "@/lib/authorization";

export async function GET(request: NextRequest) {
  try {
    const itemId = request.nextUrl.searchParams.get("itemId");

    if (!itemId) {
      return NextResponse.json(
        { error: "Missing itemId" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    try {
      validateUUID(itemId);
    } catch {
      return NextResponse.json(
        { error: "Invalid itemId" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const rateLimit = await withAuthenticatedRateLimit(
      request,
      "lost-item-messages-read",
      60,
    );
    if (!rateLimit.success) {
      return rateLimit.response!;
    }
    const userId = rateLimit.userId!;

    const access = await query<{
      owner_id: string;
      has_claim: boolean;
      expired: boolean;
      status: string;
    }>(
      `SELECT li.user_id AS owner_id, li.status,
              (li.expires_at IS NOT NULL AND li.expires_at <= NOW()) AS expired,
              EXISTS (
                SELECT 1 FROM public.claims c
                WHERE c.item_id = li.id AND c.claimer_id = $2
              ) AS has_claim
       FROM public.lost_items li
       WHERE li.id = $1`,
      [itemId, userId],
    );
    const participant = access.rows[0];
    if (!participant) {
      return NextResponse.json(
        { error: "Item not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (
      (participant.expired || participant.status === "expired") &&
      participant.owner_id !== userId
    ) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (
      participant.owner_id !== userId &&
      !participant.has_claim
    ) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const result = await query(
      participant.owner_id === userId
        ? `SELECT im.id, im.item_id, im.sender_id, im.receiver_id, im.message_text,
                  im.sent_at, p.name, p.profile_picture
           FROM public.item_messages im
           LEFT JOIN public.profiles p ON p.id = im.sender_id
           WHERE im.item_id = $1
           ORDER BY im.sent_at ASC`
        : `SELECT im.id, im.item_id, im.sender_id, im.receiver_id, im.message_text,
                  im.sent_at, p.name, p.profile_picture
           FROM public.item_messages im
           LEFT JOIN public.profiles p ON p.id = im.sender_id
           WHERE im.item_id = $1
             AND (im.sender_id = $2 OR im.receiver_id = $2)
           ORDER BY im.sent_at ASC`,
      participant.owner_id === userId ? [itemId] : [itemId, userId],
    );

    return NextResponse.json(
      { messages: result.rows },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    logSafeError("lost_item.messages_read.failed", error, {
      operation: "read_item_messages",
      stage: "database_read",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to fetch messages" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  try {
    const parsed = createLostItemMessageSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid message",
          fieldErrors: parsed.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const rateLimit = await withAuthenticatedRateLimit(
      request,
      "lost-item-message-send",
      30,
    );
    if (!rateLimit.success) {
      return rateLimit.response!;
    }
    const userId = rateLimit.userId!;
    const { itemId, receiverId, messageText } = parsed.data;

    const messageWithProfile = await transaction(async (client) => {
      const itemResult = await client.query(
        `SELECT user_id, status,
                (expires_at IS NOT NULL AND expires_at <= NOW()) AS expired
         FROM public.lost_items
         WHERE id = $1
         FOR UPDATE`,
        [itemId],
      );
      const item = itemResult.rows[0];
      if (!item) {
        throw new Error("ITEM_NOT_FOUND");
      }
      if (item.expired || item.status === "expired") {
        throw new Error("CONVERSATION_EXPIRED");
      }

      const isOwner = item.user_id === userId;
      const claimerId = isOwner
        ? receiverId
        : receiverId === item.user_id
          ? userId
          : null;
      if (!claimerId) {
        throw new Error("CONVERSATION_FORBIDDEN");
      }

      const claimResult = await client.query<{
        claim_status: string;
        conversation_opened_at: string | null;
      }>(
        `SELECT claim_status, conversation_opened_at
         FROM public.claims
         WHERE item_id = $1 AND claimer_id = $2
         FOR UPDATE`,
        [itemId, claimerId],
      );
      const claim = claimResult.rows[0];
      if (!claim) {
        throw new Error("CONVERSATION_FORBIDDEN");
      }
      const isPendingOnOpenItem =
        claim.claim_status === "pending" &&
        (item.status === "lost" || item.status === "found");
      const isApprovedConversation =
        claim.claim_status === "approved" && item.status === "claimed";
      if (!isPendingOnOpenItem && !isApprovedConversation) {
        throw new Error("CONVERSATION_CLOSED");
      }
      if (!isOwner && !claim.conversation_opened_at) {
        throw new Error("CONVERSATION_NOT_OPEN");
      }

      const result = await client.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)
         RETURNING id, item_id, sender_id, receiver_id, message_text, sent_at`,
        [itemId, userId, receiverId, messageText],
      );
      const profile = await client.query(
        `SELECT im.id, im.item_id, im.sender_id, im.receiver_id,
                im.message_text, im.sent_at, p.name, p.profile_picture
         FROM public.item_messages im
         LEFT JOIN public.profiles p ON p.id = im.sender_id
         WHERE im.id = $1`,
        [result.rows[0].id],
      );
      return profile;
    });

    return NextResponse.json({
      message: {
        ...messageWithProfile.rows[0],
        profiles: {
          name: messageWithProfile.rows[0].name,
          profile_picture: messageWithProfile.rows[0].profile_picture
        }
      }
    }, {
      status: 201,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof Error && error.message === "ITEM_NOT_FOUND") {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }
    if (error instanceof Error && error.message === "CONVERSATION_EXPIRED") {
      return NextResponse.json({ error: "Conversation has expired" }, { status: 409 });
    }
    if (error instanceof Error && error.message === "CONVERSATION_CLOSED") {
      return NextResponse.json(
        { error: "This conversation is closed for new messages" },
        { status: 409, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof Error && error.message === "CONVERSATION_NOT_OPEN") {
      return NextResponse.json(
        { error: "Wait for the item poster to reply before messaging" },
        { status: 409, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (error instanceof Error && error.message === "CONVERSATION_FORBIDDEN") {
      return NextResponse.json(
        { error: "Receiver is not a participant in this conversation" },
        { status: 404 },
      );
    }
    logSafeError("lost_item.message_send.failed", error, {
      operation: "send_item_message",
      stage: "database_transaction",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 }
    );
  }
});

export { handlePOST as POST };
