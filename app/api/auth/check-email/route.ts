import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";

export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get("email");

  if (!email) {
    return NextResponse.json({ error: "Email required" }, { status: 400 });
  }

  try {
    const result = await query(
      "SELECT email FROM profiles WHERE email = $1",
      [email.toLowerCase()]
    );

    return NextResponse.json({ exists: result.rows.length > 0 });
  } catch (error) {
    console.error("Error checking email:", error);
    return NextResponse.json({ exists: false });
  }
}
