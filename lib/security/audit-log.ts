/**
 * Persistence helpers for selected security audit events.
 */

import { query } from '@/lib/database/client';
import { getSafeErrorCategory, logSafeError, logger } from '@/lib/logger';

export enum SecurityEventType {
  // Authentication events
  LOGIN_SUCCESS = 'login_success',
  LOGIN_FAILED = 'login_failed',
  LOGIN_DATABASE_FAILURE = 'login_database_failure',
  LOGIN_REQUEST_INVALID = 'login_request_invalid',
  LOGIN_SERVICE_FAILURE = 'login_service_failure',
  LOGOUT = 'logout',
  SIGNUP = 'signup',
  EMAIL_CONFIRMED = 'email_confirmed',
  PASSWORD_RESET_REQUESTED = 'password_reset_requested',
  PASSWORD_RESET_COMPLETED = 'password_reset_completed',

  // Authorization events
  UNAUTHORIZED_ACCESS = 'unauthorized_access',
  PERMISSION_DENIED = 'permission_denied',

  // Security violations
  RATE_LIMIT_EXCEEDED = 'rate_limit_exceeded',
  CSRF_TOKEN_INVALID = 'csrf_token_invalid',
  INVALID_SESSION = 'invalid_session',
  BRUTE_FORCE_DETECTED = 'brute_force_detected',

  // Data access
  SENSITIVE_DATA_ACCESS = 'sensitive_data_access',
  ADMIN_ACTION = 'admin_action',

  // Account changes
  PROFILE_UPDATED = 'profile_updated',
  PASSWORD_CHANGED = 'password_changed',
  EMAIL_CHANGED = 'email_changed',
}

export enum SecuritySeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

interface SecurityEvent {
  eventType: SecurityEventType;
  severity: SecuritySeverity;
  userId?: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
  message?: string;
}

/**
 * Log security event to database
 */
export async function logSecurityEvent(event: SecurityEvent): Promise<void> {
  try {
    logger.info('security.audit_event', {
      operation: 'write_audit_event',
      eventType: event.eventType,
      severity: event.severity,
    });

    // Store in database for audit trail
    await query(
      `INSERT INTO security_audit_log
       (event_type, severity, user_id, ip_address, user_agent, metadata, message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [
        event.eventType,
        event.severity,
        event.userId || null,
        event.ipAddress || null,
        event.userAgent || null,
        event.metadata ? JSON.stringify(event.metadata) : null,
        event.message || null,
      ]
    ).catch(err => {
      logSafeError('security.audit_persistence_failed', err, {
        operation: 'insert_audit_event',
        eventType: event.eventType,
        errorCategory: getSafeErrorCategory(err),
      });
    });
  } catch (error) {
    logSafeError('security.audit_write_failed', error, {
      operation: 'write_audit_event',
      eventType: event.eventType,
      errorCategory: getSafeErrorCategory(error),
    });
  }
}

/**
 * Helper functions for common security events
 */
export const SecurityLog = {
  loginSuccess: (userId: string, ipAddress?: string, userAgent?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_SUCCESS,
      severity: SecuritySeverity.LOW,
      userId,
      ipAddress,
      userAgent,
      message: 'User logged in successfully',
    }),

  loginFailed: (email?: string, ipAddress?: string, reason?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_FAILED,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: {
        ...(email ? { email } : {}),
        ...(reason ? { reason } : {}),
      },
      message: email
        ? `Login failed for ${email}: ${reason || 'Invalid credentials'}`
        : `Login failed: ${reason || 'Invalid credentials'}`,
    }),

  loginDatabaseFailure: (email?: string, ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_DATABASE_FAILURE,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: email ? { email } : undefined,
      message: 'Authentication database unavailable during login',
    }),

  loginRequestInvalid: (ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_REQUEST_INVALID,
      severity: SecuritySeverity.LOW,
      ipAddress,
      metadata: { reason: 'malformed_json' },
      message: 'Login request body could not be parsed',
    }),

  loginServiceFailure: (
    email?: string,
    ipAddress?: string,
    errorType?: string,
  ) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_SERVICE_FAILURE,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: {
        ...(email ? { email } : {}),
        ...(errorType ? { errorType } : {}),
      },
      message: 'Login failed because the authentication service was unavailable',
    }),

  rateLimitExceeded: (endpoint: string, ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.RATE_LIMIT_EXCEEDED,
      severity: SecuritySeverity.HIGH,
      ipAddress,
      metadata: { endpoint },
      message: `Rate limit exceeded on ${endpoint}`,
    }),

  csrfInvalid: (endpoint: string, userId?: string, ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.CSRF_TOKEN_INVALID,
      severity: SecuritySeverity.HIGH,
      userId,
      ipAddress,
      metadata: { endpoint },
      message: `Invalid CSRF token on ${endpoint}`,
    }),

  unauthorizedAccess: (endpoint: string, userId?: string, ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.UNAUTHORIZED_ACCESS,
      severity: SecuritySeverity.HIGH,
      userId,
      ipAddress,
      metadata: { endpoint },
      message: `Unauthorized access attempt on ${endpoint}`,
    }),

  adminAction: (userId: string, action: string, target?: string, ipAddress?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.ADMIN_ACTION,
      severity: SecuritySeverity.MEDIUM,
      userId,
      ipAddress,
      metadata: { action, target },
      message: `Admin action: ${action} ${target ? `on ${target}` : ''}`,
    }),
};
