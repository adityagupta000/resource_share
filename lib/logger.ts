// lib/logger.ts
/**
 * Production-ready logging system
 * Structured logging with different levels and contexts
 */

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4,
}

export interface LogContext {
  userId?: string;
  requestId?: string;
  ip?: string;
  userAgent?: string;
  path?: string;
  method?: string;
  [key: string]: any;
}

export interface LogEntry {
  timestamp: string;
  level: keyof typeof LogLevel;
  message: string;
  context?: LogContext;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

class Logger {
  private minLevel: LogLevel;
  private environment: string;

  constructor() {
    this.environment = process.env.NODE_ENV || "development";
    this.minLevel =
      this.environment === "production" ? LogLevel.INFO : LogLevel.DEBUG;
  }

  private shouldLog(level: LogLevel): boolean {
    return level >= this.minLevel;
  }

  private formatLog(
    level: keyof typeof LogLevel,
    message: string,
    context?: LogContext,
    error?: Error
  ): LogEntry {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
    };

    if (context && Object.keys(context).length > 0) {
      entry.context = context;
    }

    if (error) {
      entry.error = {
        name: error.name,
        message: error.message,
        stack: this.environment === "development" ? error.stack : undefined,
      };
    }

    return entry;
  }

  private output(entry: LogEntry): void {
    const logString = JSON.stringify(entry);

    // In production, send to logging service (e.g., Datadog, LogRocket, Sentry)
    if (this.environment === "production") {
      // TODO: Send to external logging service
      // await fetch('/api/logs', { method: 'POST', body: logString })
    }

    // Console output
    switch (entry.level) {
      case "DEBUG":
        console.debug(logString);
        break;
      case "INFO":
        console.info(logString);
        break;
      case "WARN":
        console.warn(logString);
        break;
      case "ERROR":
      case "FATAL":
        console.error(logString);
        break;
    }
  }

  debug(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.DEBUG)) return;
    this.output(this.formatLog("DEBUG", message, context));
  }

  info(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.INFO)) return;
    this.output(this.formatLog("INFO", message, context));
  }

  warn(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.WARN)) return;
    this.output(this.formatLog("WARN", message, context));
  }

  error(message: string, error?: Error, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.ERROR)) return;
    this.output(this.formatLog("ERROR", message, context, error));
  }

  fatal(message: string, error?: Error, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.FATAL)) return;
    this.output(this.formatLog("FATAL", message, context, error));

    // In production, trigger alerts
    if (this.environment === "production") {
      // TODO: Trigger PagerDuty, Slack alert, etc.
    }
  }

  // Specialized logging methods

  apiRequest(
    method: string,
    path: string,
    statusCode: number,
    duration: number,
    context?: LogContext
  ): void {
    this.info(`API ${method} ${path} - ${statusCode}`, {
      ...context,
      method,
      path,
      statusCode,
      duration,
    });
  }

  securityEvent(event: string, context?: LogContext): void {
    this.warn(`Security Event: ${event}`, {
      ...context,
      type: "security",
    });
  }

  authEvent(
    event: "login" | "logout" | "signup" | "failed_login",
    userId?: string,
    context?: LogContext
  ): void {
    this.info(`Auth Event: ${event}`, {
      ...context,
      userId,
      event,
      type: "auth",
    });
  }

  performanceMetric(
    metric: string,
    value: number,
    unit: string,
    context?: LogContext
  ): void {
    this.debug(`Performance: ${metric}`, {
      ...context,
      metric,
      value,
      unit,
    });
  }
}

// Export singleton instance
export const logger = new Logger();

export function logSafeError(
  message: string,
  error: unknown,
  context?: LogContext,
): void {
  const safeContext: LogContext = {};
  if (context) {
    for (const [key, value] of Object.entries(context)) {
      if (!["sql", "params", "query", "binds"].includes(key)) {
        safeContext[key] = value;
      }
    }
  }
  logger.error(
    message,
    new Error("Internal error"),
    Object.keys(safeContext).length > 0 ? safeContext : undefined,
  );
}

/**
 * Usage Examples:
 *
 * // Basic logging
 * logger.info("User logged in", { userId: "123" })
 * logger.error("Database connection failed", error)
 *
 * // API logging
 * logger.apiRequest("POST", "/api/resources", 201, 145, { userId: "123" })
 *
 * // Security logging
 * logger.securityEvent("Failed login attempt", { ip: "1.2.3.4" })
 *
 * // Auth events
 * logger.authEvent("login", userId, { ip: request.ip })
 *
 * // Performance
 * logger.performanceMetric("query_duration", 45, "ms", { query: "resources" })
 */
