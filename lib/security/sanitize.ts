/**
 * Input Sanitization - Enterprise Grade
 * Prevents XSS, SQL injection, and other injection attacks
 */

/**
 * Sanitize HTML input to prevent XSS attacks
 * Removes all HTML tags and escapes special characters
 */
export function sanitizeHTML(input: string): string {
  if (!input) return '';

  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Sanitize string for use in SQL queries
 * Note: Always use parameterized queries instead when possible
 */
export function sanitizeSQL(input: string): string {
  if (!input) return '';

  // Remove common SQL injection patterns
  return input
    .replace(/;/g, '')
    .replace(/--/g, '')
    .replace(/\/\*/g, '')
    .replace(/\*\//g, '')
    .replace(/xp_/gi, '')
    .replace(/sp_/gi, '')
    .replace(/EXEC/gi, '')
    .replace(/EXECUTE/gi, '')
    .replace(/DROP/gi, '')
    .replace(/TRUNCATE/gi, '')
    .replace(/ALTER/gi, '')
    .trim();
}

/**
 * Sanitize filename to prevent path traversal attacks
 */
export function sanitizeFilename(filename: string): string {
  if (!filename) return 'unnamed';

  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_') // Allow only alphanumeric, dot, underscore, hyphen
    .replace(/\.{2,}/g, '.') // Prevent directory traversal (..)
    .replace(/^\.+/, '') // Remove leading dots
    .substring(0, 255); // Limit length
}

/**
 * Sanitize URL to prevent open redirect attacks
 */
export function sanitizeURL(url: string, allowedDomains: string[] = []): string | null {
  if (!url) return null;

  try {
    const parsed = new URL(url);

    // Only allow http/https protocols
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }

    // If allowedDomains specified, check domain
    if (allowedDomains.length > 0) {
      const isAllowed = allowedDomains.some(
        domain => parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`)
      );

      if (!isAllowed) {
        return null;
      }
    }

    return parsed.toString();
  } catch {
    // Invalid URL
    return null;
  }
}

/**
 * Sanitize email address
 */
export function sanitizeEmail(email: string): string {
  if (!email) return '';

  return email
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9.@_+-]/g, '');
}

/**
 * Sanitize phone number to digits only
 */
export function sanitizePhone(phone: string): string {
  if (!phone) return '';

  return phone.replace(/\D/g, '');
}

/**
 * Sanitize user input for display (basic XSS prevention)
 */
export function sanitizeUserInput(input: string): string {
  if (!input) return '';

  return sanitizeHTML(input)
    .substring(0, 10000); // Prevent excessively long inputs
}

/**
 * Validate and sanitize object keys to prevent prototype pollution
 */
export function sanitizeObjectKeys<T extends Record<string, any>>(obj: T): Partial<T> {
  const sanitized: any = {};

  // Dangerous keys that can lead to prototype pollution
  const dangerousKeys = ['__proto__', 'constructor', 'prototype'];

  for (const [key, value] of Object.entries(obj)) {
    // Skip dangerous keys
    if (dangerousKeys.includes(key)) {
      console.warn(`[SECURITY] Blocked dangerous object key: ${key}`);
      continue;
    }

    // Recursively sanitize nested objects
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      sanitized[key] = sanitizeObjectKeys(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

/**
 * Remove null bytes from string (can cause issues in C-based systems)
 */
export function removeNullBytes(input: string): string {
  if (!input) return '';

  return input.replace(/\0/g, '');
}

/**
 * Comprehensive input sanitization for user-generated content
 */
export function sanitizeUserContent(content: string, maxLength: number = 10000): string {
  if (!content) return '';

  return sanitizeHTML(removeNullBytes(content))
    .substring(0, maxLength)
    .trim();
}
