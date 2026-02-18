import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

/**
 * API endpoint for managing auth tokens in httpOnly cookies
 * This endpoint bridges client-side requests with server-side cookie management
 *
 * GET: Retrieve token from httpOnly cookie (only the value, not the cookie itself)
 * POST: Store token in httpOnly cookie
 * DELETE: Remove token cookie
 */

const AUTH_STORAGE_KEYS = [
  "sb-auth-token",
  "sb-refresh-token",
  "sb-session",
] as const;

function isValidStorageKey(key: string): boolean {
  return AUTH_STORAGE_KEYS.some((validKey) => key === validKey);
}

export async function GET(request: NextRequest) {
  try {
    const key = request.headers.get("x-storage-key");

    if (!key || !isValidStorageKey(key)) {
      return NextResponse.json(
        { error: "Invalid or missing storage key" },
        { status: 400 },
      );
    }

    const cookieStore = await cookies();
    const value = cookieStore.get(key)?.value;

    return NextResponse.json({ value: value || null });
  } catch (error) {
    console.error("[Storage GET] Error:", error);
    return NextResponse.json(
      { error: "Failed to retrieve storage item" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { key, value } = body;

    if (!key || !isValidStorageKey(key) || typeof value !== "string") {
      return NextResponse.json(
        { error: "Invalid key or value" },
        { status: 400 },
      );
    }

    const cookieStore = await cookies();

    // Store token in secure, httpOnly cookie
    cookieStore.set(key, value, {
      httpOnly: true, // ✅ Not accessible to JavaScript (prevents XSS)
      secure: process.env.NODE_ENV === "production", // ✅ Only sent over HTTPS in prod
      sameSite: "lax", // ✅ Prevents CSRF attacks
      maxAge: 60 * 60 * 24 * 365, // 1 year
      path: "/",
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Storage POST] Error:", error);
    return NextResponse.json(
      { error: "Failed to store item" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const key = request.headers.get("x-storage-key");

    if (!key || !isValidStorageKey(key)) {
      return NextResponse.json(
        { error: "Invalid or missing storage key" },
        { status: 400 },
      );
    }

    const cookieStore = await cookies();
    cookieStore.delete(key);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Storage DELETE] Error:", error);
    return NextResponse.json(
      { error: "Failed to delete item" },
      { status: 500 },
    );
  }
}
