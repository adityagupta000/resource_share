import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);

    const itemId = request.nextUrl.searchParams.get("itemId");

    if (!itemId) {
      return NextResponse.json({ error: "Missing itemId" }, { status: 400 });
    }

    const result = await query(
      `SELECT
        im.*,
        p.name,
        p.profile_picture
      FROM item_messages im
      LEFT JOIN profiles p ON im.sender_id = p.id
      WHERE im.item_id = $1
      ORDER BY im.sent_at ASC`,
      [itemId]
    );

    return NextResponse.json({ messages: result.rows }, { status: 200 });
  } catch (error) {
    console.error("[v0] Get messages error:", error);
    return NextResponse.json(
      { error: "Failed to fetch messages" },
      { status: 500 }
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

    const result = await query(
      `INSERT INTO item_messages (item_id, sender_id, receiver_id, message_text)
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [itemId, user.id, receiverId, messageText.trim()]
    );

    // Fetch the message with profile data to return to the client
    const messageWithProfile = await query(
      `SELECT
        im.*,
        p.name,
        p.profile_picture
      FROM item_messages im
      LEFT JOIN profiles p ON im.sender_id = p.id
      WHERE im.id = $1`,
      [result.rows[0].id]
    );

    return NextResponse.json({
      message: {
        ...messageWithProfile.rows[0],
        profiles: {
          name: messageWithProfile.rows[0].name,
          profile_picture: messageWithProfile.rows[0].profile_picture
        }
      }
    }, { status: 201 });
  } catch (error) {
    console.error("[v0] Send message error:", error);
    return NextResponse.json(
      { error: "Failed to send message" },
      { status: 500 }
    );
  }
});

export { handlePOST as POST };
