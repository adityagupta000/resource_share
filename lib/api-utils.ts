// lib/api-utils.ts - WITH LOGGING
import { createClient } from "@/lib/supabase/server";
import { type NextRequest, NextResponse } from "next/server";
import { apiLimiter } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

/**
 * Authentication wrapper with logging
 */
export async function withAuth<T>(
  handler: (userId: string, supabase: any) => Promise<T>
): Promise<NextResponse> {
  const startTime = Date.now();

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      logger.securityEvent("Unauthorized API access attempt");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await handler(user.id, supabase);
    const duration = Date.now() - startTime;

    // Log successful API call
    logger.performanceMetric("api_request_duration", duration, "ms", {
      userId: user.id,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    const duration = Date.now() - startTime;

    logger.error("API handler error", error, {
      errorType: error.name,
      duration,
    });

    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * Rate limiting wrapper with logging
 */
export async function withRateLimit(
  request: NextRequest,
  identifier: string,
  limit = 100
): Promise<{ success: boolean; response?: NextResponse }> {
  const result = await apiLimiter.check(identifier, limit);

  if (!result.success) {
    const ip = request.headers.get("x-forwarded-for") || "unknown";

    // Log rate limit violation
    logger.securityEvent("Rate limit exceeded", {
      identifier,
      ip,
      limit,
      path: request.nextUrl.pathname,
    });

    return {
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        {
          status: 429,
          headers: {
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": "0",
            "Retry-After": "60",
          },
        }
      ),
    };
  }

  return { success: true };
}

/**
 * Admin authentication wrapper with logging
 */
export async function withAdminAuth<T>(
  handler: (userId: string, supabase: any) => Promise<T>
): Promise<NextResponse> {
  const startTime = Date.now();

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      logger.securityEvent("Unauthorized admin access attempt");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Check if user is admin/moderator
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (
      !profile ||
      (profile.role !== "admin" && profile.role !== "moderator")
    ) {
      logger.securityEvent("Forbidden admin access attempt", {
        userId: user.id,
        role: profile?.role,
      });

      return NextResponse.json(
        { error: "Forbidden: Admin access required" },
        { status: 403 }
      );
    }

    const result = await handler(user.id, supabase);
    const duration = Date.now() - startTime;

    logger.info("Admin action completed", {
      userId: user.id,
      role: profile.role,
      duration,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    const duration = Date.now() - startTime;

    logger.error("Admin API handler error", error, {
      errorType: error.name,
      duration,
    });

    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * Request logging middleware
 */
export function withRequestLogging(handler: Function) {
  return async (request: NextRequest, context?: any) => {
    const startTime = Date.now();
    const method = request.method;
    const path = request.nextUrl.pathname;

    logger.debug(`API ${method} ${path} - Started`);

    try {
      const response = await handler(request, context);
      const duration = Date.now() - startTime;
      const status = response instanceof NextResponse ? response.status : 200;

      logger.apiRequest(method, path, status, duration);

      return response;
    } catch (error: any) {
      const duration = Date.now() - startTime;

      logger.error(`API ${method} ${path} - Failed`, error, {
        duration,
        method,
        path,
      });

      throw error;
    }
  };
}
