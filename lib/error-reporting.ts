/**
 * Error Reporting Service
 * Centralizes error reporting to external services (Sentry, etc.)
 */

import { getSafeErrorCategory } from "@/lib/logger";

interface ErrorReportingOptions {
  userId?: string;
  context?: Record<string, any>;
  tags?: Record<string, string>;
  level?: "fatal" | "error" | "warning" | "info";
}

/**
 * Report error to external service
 * This is a wrapper that can be connected to Sentry, LogRocket, etc.
 */
async function reportError(
  error: Error | string,
  options: ErrorReportingOptions = {},
) {
  const errorCategory = getSafeErrorCategory(error);
  const component =
    typeof options.context?.component === "string" &&
    /^[A-Za-z][A-Za-z0-9_.-]{0,80}$/.test(options.context.component)
      ? options.context.component
      : undefined;
  const report = {
    errorCategory,
    ...(component ? { component } : {}),
    timestamp: new Date().toISOString(),
  };

  // Log to console in development
  if (process.env.NODE_ENV === "development") {
    console.error("Error Report:", report);
  }
  // Send to error reporting service (Sentry, LogRocket, etc.)
  // This is where you'd integrate with your error tracking service
  try {
    const response = await fetch("/api/debug/error-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    }).catch(() => {
      // Silently fail if the endpoint doesn't exist
      return null;
    });

    if (response && !response.ok) {
      console.warn("Failed to report error to service");
    }
  } catch {
    // Ignore errors in error reporting to avoid infinite loops
    console.warn("Error reporting failed");
  }
}

/**
 * Report error with context
 */
function reportErrorWithContext(
  error: Error | string,
  context: Record<string, any> = {},
) {
  return reportError(error, {
    context,
    level: "error",
  });
}
/**
 * Report component error
 */
export function reportComponentError(
  componentName: string,
  error: Error | string,
  errorInfo?: { componentStack: string },
) {
  return reportErrorWithContext(error, {
    component: componentName,
    errorInfo,
  });
}
