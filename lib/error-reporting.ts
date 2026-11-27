/**
 * Error Reporting Service
 * Centralizes error reporting to external services (Sentry, etc.)
 */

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
  const message = typeof error === "string" ? error : error.message;
  const stack = error instanceof Error ? error.stack : undefined;

  // Log to console in development
  if (process.env.NODE_ENV === "development") {
    console.error("Error Report:", {
      message,
      stack,
      ...options,
    });
  }
  // Send to error reporting service (Sentry, LogRocket, etc.)
  // This is where you'd integrate with your error tracking service
  try {
    const response = await fetch("/api/debug/error-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        stack,
        url: typeof window !== "undefined" ? window.location.href : undefined,
        timestamp: new Date().toISOString(),
        ...options,
      }),
    }).catch(() => {
      // Silently fail if the endpoint doesn't exist
      return null;
    });

    if (response && !response.ok) {
      console.warn("Failed to report error to service");
    }
  } catch (err) {
    // Ignore errors in error reporting to avoid infinite loops
    console.warn("Error reporting failed:", err);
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
