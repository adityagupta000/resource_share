// lib/api-utils.ts - WITH LOGGING
import {
  AuthenticationServiceError,
  ForbiddenError,
  requireAuth,
  requireRole,
  UnauthorizedError,
} from "@/lib/auth/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { apiLimiter } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";

/**
 * Authentication wrapper with logging
 */
export async function withAuth<T>(
  handler: (userId: string, request: NextRequest) => Promise<T>,
  request: NextRequest
): Promise<NextResponse> {
  const startTime = Date.now();

  try {
    const user = await requireAuth(request);
    const result = await handler(user.id, request);
    const duration = Date.now() - startTime;
    logger.performanceMetric("api_request_duration", duration, "ms", {
      userId: user.id,
    });
    return serializeProtectedResult(result);
  } catch (error: unknown) {
    const duration = Date.now() - startTime;
    logger.error("API handler error", error instanceof Error ? error : new Error(String(error)), {
      errorType: error instanceof Error ? error.name : "Error",
      duration,
    });
    return mapAuthError(error);
  }
}
export function internalServerErrorResponse(
  code: string,
  _error?: unknown,
): NextResponse {
  const requestId = crypto.randomUUID();
  logger.error(code, new Error("Internal error"), {
    requestId,
  });
  return NextResponse.json(
    { error: "Internal server error", code, requestId },
    {
      status: 500,
      headers: {
        "Cache-Control": "private, no-store",
        "x-request-id": requestId,
      },
    },
  );
}

function serializeProtectedResult(result: unknown): NextResponse {
  if (result instanceof Response) {
    const response = new NextResponse(result.body, {
      status: result.status,
      statusText: result.statusText,
      headers: result.headers,
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return NextResponse.json(result, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function mapAuthError(error: unknown): NextResponse {
  if (typeof UnauthorizedError !== "undefined" && error instanceof UnauthorizedError) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (typeof ForbiddenError !== "undefined" && error instanceof ForbiddenError) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (
    typeof AuthenticationServiceError !== "undefined" &&
    error instanceof AuthenticationServiceError
  ) {
    const requestId = crypto.randomUUID();
    return NextResponse.json(
      { error: "Authentication service unavailable", requestId },
      { status: 503, headers: { "x-request-id": requestId } },
    );
  }
  return internalServerErrorResponse("api.internal_error", error);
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
 * Authenticate once and apply the existing API quota per verified user.
 */
export async function withAuthenticatedRateLimit(
  request: NextRequest,
  operation: string,
  limit: number,
): Promise<{ success: boolean; response?: NextResponse; userId?: string }> {
  try {
    const user = await requireAuth(request);
    const result = await apiLimiter.check(
      `operation:${operation}:user:${user.id}`,
      limit,
    );
    if (!result.success) {
      logger.securityEvent("Rate limit exceeded", {
        identifier: `${operation}:${user.id}`,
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
          },
        ),
      };
    }
    return { success: true, userId: user.id };
  } catch (error) {
    return {
      success: false,
      response: mapAuthError(error),
    };
  }
}

export async function withAccountRateLimit(
  userId: string,
  operation: string,
  limit: number,
): Promise<
  | { success: true }
  | { success: false; response: NextResponse }
> {
  const result = await apiLimiter.check(
    `operation:${operation}:user:${userId}`,
    limit,
  );
  if (result.success) {
    return { success: true };
  }

  logger.securityEvent("Rate limit exceeded", { operation, limit });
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
      },
    ),
  };
}
/**
 * Admin authentication wrapper with logging
 */
export async function withAdminAuth<T>(
  handler: (userId: string, request: NextRequest) => Promise<T>,
  request: NextRequest
): Promise<NextResponse> {
  const startTime = Date.now();
  try {
    const user = await requireRole(request, ["admin", "moderator"]);
    const result = await handler(user.id, request);
    const duration = Date.now() - startTime;
    logger.info("Admin action completed", {
      userId: user.id,
      role: user.role,
      duration,
    });
    return serializeProtectedResult(result);
  } catch (error: unknown) {
    const duration = Date.now() - startTime;
    logger.error("Admin API handler error", error instanceof Error ? error : new Error(String(error)), {
      errorType: error instanceof Error ? error.name : "Error",
      duration,
    });
    return mapAuthError(error);
  }
}
