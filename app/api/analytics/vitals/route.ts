import { NextRequest, NextResponse } from "next/server";

/**
 * ✅ PERFORMANCE: Web Vitals Analytics Endpoint
 * Collects Core Web Vitals data (LCP, CLS, INP) for performance monitoring
 *
 * POST /api/analytics/vitals
 */

export async function POST(request: NextRequest) {
  try {
    const metric = await request.json();

    // ✅ PERFORMANCE: Log metrics to console in development
    if (process.env.NODE_ENV === "development") {
      console.log("📊 Web Vitals:", {
        type: metric.type,
        value: metric.value,
        rating: metric.rating,
        timestamp: new Date(metric.timestamp).toISOString(),
      });
    }

    // ✅ PERFORMANCE: In production, send to external analytics service
    // Example: Send to your analytics dashboard, DataDog, Sentry, etc.
    if (process.env.NEXT_PUBLIC_ANALYTICS_URL) {
      await fetch(process.env.NEXT_PUBLIC_ANALYTICS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.ANALYTICS_API_KEY}`,
        },
        body: JSON.stringify({
          ...metric,
          url: request.url,
          userAgent: request.headers.get("user-agent"),
          timestamp: Date.now(),
        }),
      }).catch((err) => {
        console.error("Failed to send analytics:", err);
      });
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Analytics endpoint error:", error);
    return NextResponse.json(
      { error: "Failed to process metrics" },
      { status: 400 },
    );
  }
}

// ✅ PERFORMANCE: Allow keepalive requests for non-critical metrics
export async function OPTIONS() {
  return NextResponse.json(
    {},
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    },
  );
}
