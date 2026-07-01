import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  const usn = request.nextUrl.searchParams.get("usn");

  if (!usn) {
    return NextResponse.json({ error: "USN required" }, { status: 400 });
  }

  try {
    const result = await query(
      "SELECT roll_number FROM profiles WHERE roll_number = $1",
      [usn.trim()]
    );

    return NextResponse.json({ exists: result.rows.length > 0 });
  } catch (error) {
    console.error("Error checking USN:", error);
    return NextResponse.json({ exists: false });
  }
}
