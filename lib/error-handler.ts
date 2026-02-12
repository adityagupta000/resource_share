/**
 * Standardized API Error Handler
 * Provides consistent error responses and logging across all API routes
 */

import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";

export enum ErrorCode {
  VALIDATION_ERROR = "VALIDATION_ERROR",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  RATE_LIMIT = "RATE_LIMIT",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE",
}

export interface ApiErrorContext {
  userId?: string;
  endpoint?: string;
  method?: string;
  details?: Record<string, any>;
}

/**
 * Standardized API Error Class
 */
export class ApiError extends Error {
  constructor(
    public code: ErrorCode,
    public statusCode: number,
    message: string,
    public context?: ApiErrorContext,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Handle and format API errors consistently
 */
export function handleApiError(
  error: unknown,
  context: ApiErrorContext = {},
): NextResponse {
  let apiError: ApiError;

  // Categorize the error
  if (error instanceof ApiError) {
    apiError = error;
  } else if (error instanceof SyntaxError) {
    apiError = new ApiError(
      ErrorCode.VALIDATION_ERROR,
      400,
      "Invalid JSON in request body",
      context,
    );
  } else if (error instanceof TypeError) {
    apiError = new ApiError(
      ErrorCode.VALIDATION_ERROR,
      400,
      "Invalid request format",
      context,
    );
  } else if (error instanceof Error && error.message.includes("Unauthorized")) {
    apiError = new ApiError(
      ErrorCode.UNAUTHORIZED,
      401,
      "Authentication required",
      context,
    );
  } else {
    apiError = new ApiError(
      ErrorCode.INTERNAL_ERROR,
      500,
      error instanceof Error ? error.message : "Internal server error",
      context,
    );
  }

  // Log the error
  const logMessage = `[${context.method || "UNKNOWN"}] ${context.endpoint || "unknown"} - ${apiError.code}`;
  const logContext = {
    code: apiError.code,
    statusCode: apiError.statusCode,
    userId: context.userId,
    ...context.details,
  };

  if (apiError.statusCode >= 500) {
    logger.error(logMessage, apiError, logContext);
  } else {
    logger.debug(logMessage, logContext);
  }

  // Return standardized error response
  return NextResponse.json(
    {
      error: {
        code: apiError.code,
        message: apiError.message,
        statusCode: apiError.statusCode,
        timestamp: new Date().toISOString(),
      },
    },
    { status: apiError.statusCode },
  );
}

/**
 * Create validation error response
 */
export function validationError(message: string, context?: ApiErrorContext) {
  return new ApiError(ErrorCode.VALIDATION_ERROR, 400, message, context);
}

/**
 * Create unauthorized error response
 */
export function unauthorizedError(
  message: string = "Unauthorized",
  context?: ApiErrorContext,
) {
  return new ApiError(ErrorCode.UNAUTHORIZED, 401, message, context);
}

/**
 * Create forbidden error response
 */
export function forbiddenError(
  message: string = "Forbidden",
  context?: ApiErrorContext,
) {
  return new ApiError(ErrorCode.FORBIDDEN, 403, message, context);
}

/**
 * Create not found error response
 */
export function notFoundError(
  resource: string = "Resource",
  context?: ApiErrorContext,
) {
  return new ApiError(
    ErrorCode.NOT_FOUND,
    404,
    `${resource} not found`,
    context,
  );
}

/**
 * Create conflict error response
 */
export function conflictError(
  message: string = "Resource already exists",
  context?: ApiErrorContext,
) {
  return new ApiError(ErrorCode.CONFLICT, 409, message, context);
}

/**
 * Create rate limit error response
 */
export function rateLimitError(context?: ApiErrorContext) {
  return NextResponse.json(
    {
      error: {
        code: ErrorCode.RATE_LIMIT,
        message: "Too many requests. Please try again later.",
        statusCode: 429,
        timestamp: new Date().toISOString(),
      },
    },
    {
      status: 429,
      headers: {
        "Retry-After": "60",
      },
    },
  );
}
