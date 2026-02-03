import { NextResponse } from "next/server";

/**
 * Health Check API Route
 * Used by Docker healthcheck and monitoring systems
 * Returns 200 if the application is healthy
 */
export async function GET() {
  try {
    // Basic health check - could be extended to check:
    // - Database connectivity
    // - External service availability
    // - Memory usage
    // - Response time metrics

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
