import { NextResponse } from "next/server";
import { query } from "@/lib/database/client";

export async function GET() {
  try {
    // Test database connection
    const start = Date.now();
    await query("SELECT 1");
    const latency = Date.now() - start;

    return NextResponse.json(
      {
        status: "healthy",
        database: "connected",
        latency_ms: latency,
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Health check failed:", error);
    return NextResponse.json(
      {
        status: "unhealthy",
        database: "disconnected",
        error: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
