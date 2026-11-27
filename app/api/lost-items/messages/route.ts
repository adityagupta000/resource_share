import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { requireAuth, UnauthorizedError } from "@/lib/auth/middleware";
import { query, transaction } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);

    const itemId = request.nextUrl.searchParams.get("itemId");

    if (!itemId) {
      return NextResponse.json(
        { error: "Missing itemId" },
        { status: 400, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const access = await query<{
      owner_id: string;
      has_claim: boolean;
      expired: boolean;
    }>(
      `SELECT li.user_id AS owner_id,
              (li.expires_at IS NOT NULL AND li.expires_at <= NOW()) AS expired,
              EXISTS (
                SELECT 1 FROM public.claims c
                WHERE c.item_id = li.id AND c.claimer_id = $2
              ) AS has_claim
       FROM public.lost_items li
       WHERE li.id = $1`,
      [itemId, user.id],
    );
    const participant = access.rows[0];
    if (!participant) {
      return NextResponse.json(
        { error: "Item not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (participant.expired && participant.owner_id !== user.id) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    if (
      participant.owner_id !== user.id &&
      !participant.has_claim
    ) {
      return NextResponse.json(
        { error: "Conversation not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const result = await query(
      participant.owner_id === user.id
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
      participant.owner_id === user.id ? [itemId] : [itemId, user.id],
    );

    return NextResponse.json(
      { messages: result.rows },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("[v0] Get messages error:", error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Failed to fetch messages" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

const handlePOST = withCSRFProtection(async (request: NextRequest) => {
  try {
    const user = await requireAuth(request);

    const { itemId, receiverId, messageText } = await request.json();

    if (!itemId || !receiverId || !messageText) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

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

      const isParticipantPair =
        item.user_id === user.id
          ? await client.query(
              `SELECT 1 FROM public.claims
               WHERE item_id = $1 AND claimer_id = $2`,
              [itemId, receiverId],
            )
          : receiverId === item.user_id
            ? await client.query(
                `SELECT 1 FROM public.claims
                 WHERE item_id = $1 AND claimer_id = $2`,
                [itemId, user.id],
              )
            : { rows: [] };
      if (!isParticipantPair.rows[0]) {
        throw new Error("CONVERSATION_FORBIDDEN");
      }

      const result = await client.query(
        `INSERT INTO public.item_messages
         (item_id, sender_id, receiver_id, message_text)
         VALUES ($1, $2, $3, $4)
         RETURNING id, item_id, sender_id, receiver_id, message_text, sent_at`,
        [itemId, user.id, receiverId, messageText.trim()],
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
    console.error("[v0] Send message error:", error);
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
    if (error instanceof Error && error.message === "CONVERSATION_FORBIDDEN") {
      return NextResponse.json(
        { error: "Receiver is not a participant in this conversation" },
        { status: 404 },
      );
    }
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 }
    );
  }
});

export { handlePOST as POST };
