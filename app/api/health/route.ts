import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Health Check API Route
 * Used by Docker healthcheck and monitoring systems
 * Returns 200 if the application is healthy
 */
export async function GET() {
  try {
    // Check database connectivity
    const supabase = await createClient();
    const { error: dbError } = await supabase
      .from("profiles")
      .select("id")
      .limit(1)
      .maybeSingle();

    if (dbError && dbError.code !== "PGRST116") {
      // PGRST116 = no rows returned, which is fine
      return NextResponse.json(
        {
          status: "unhealthy",
          reason: "database_connection_failed",
          timestamp: new Date().toISOString(),
          error: dbError.message,
        },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        memory: {
          used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
          total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        },
        environment: process.env.NODE_ENV,
        database: "connected",
      },
      { status: 200 },
    );
  } catch (error) {
    // Return 503 Service Unavailable if health check fails
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 503 },
    );
  }
}
