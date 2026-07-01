/**
 * Security Audit Logging - Enterprise Grade
 * Logs all security-relevant events for forensics and compliance
 */

import { query } from '@/lib/database/client';

export enum SecurityEventType {
  // Authentication events
  LOGIN_SUCCESS = 'login_success',
  LOGIN_FAILED = 'login_failed',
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
    // Log to console for immediate visibility
    const emoji = {
      [SecuritySeverity.LOW]: 'ℹ️',
      [SecuritySeverity.MEDIUM]: '⚠️',
      [SecuritySeverity.HIGH]: '🚨',
      [SecuritySeverity.CRITICAL]: '🔥',
    }[event.severity];

    console.log(`${emoji} [SECURITY] ${event.eventType}:`, {
      userId: event.userId,
      ip: event.ipAddress,
      message: event.message,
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
      // Don't fail the request if logging fails, but log the error
      console.error('[SECURITY] Failed to log security event to database:', err);
    });
  } catch (error) {
    // Never throw - logging failures shouldn't break the application
    console.error('[SECURITY] Failed to log security event:', error);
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

  loginFailed: (email: string, ipAddress?: string, reason?: string) =>
    logSecurityEvent({
      eventType: SecurityEventType.LOGIN_FAILED,
      severity: SecuritySeverity.MEDIUM,
      ipAddress,
      metadata: { email, reason },
      message: `Login failed for ${email}: ${reason || 'Invalid credentials'}`,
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
