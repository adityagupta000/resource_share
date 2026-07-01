// app/api/cron/cleanup-expired-items/route.ts
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";

export async function POST(request: NextRequest) {
  try {
    // Verify cron secret
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET || "changeme";

    if (!authHeader || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    console.log("[Cron] Running cleanup_expired_items...");

    // Call the cleanup function
    const result = await query("SELECT cleanup_expired_items()");

    console.log("[Cron] Cleanup completed:", result.rows[0]);

    return NextResponse.json({
      success: true,
      result: result.rows[0],
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[Cron] Error running cleanup:", error);
    return NextResponse.json(
      {
        error: "Cleanup failed",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

// Alternative: Allow GET for testing (remove in production)
export async function GET(request: NextRequest) {
  // For testing purposes only
  if (process.env.NODE_ENV !== "production") {
    return POST(request);
  }

  return NextResponse.json(
    { error: "Use POST method" },
    { status: 405 }
  );
}
