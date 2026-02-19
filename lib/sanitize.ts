// lib/sanitize.ts
/**
 * Security utilities for input sanitization
 */

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcards to prevent injection
 * Escapes: % _ \ (backslash must be escaped first)
 */
export function escapeLikePattern(input: string): string {
  if (!input || typeof input !== "string") {
    return "";
  }

  return input
    .replace(/\\/g, "\\\\") // Escape backslashes first
    .replace(/%/g, "\\%") // Escape % wildcard
    .replace(/_/g, "\\_"); // Escape _ wildcard
}

/**
 * Validates and sanitizes search query
 * Max length: 100 chars, alphanumeric + spaces + common punctuation
 */
export function sanitizeSearchQuery(
  query: string | undefined | null,
): string | null {
  if (!query) return null;

  // Trim and limit length
  let sanitized = query.trim().slice(0, 100);

  // Strip common XSS keywords and event handlers FIRST (case-insensitive)
  // Do this before removing special chars to preserve word boundaries
  const dangerousPatterns = [
    /javascript:/gi,
    /\bjavascript\b/gi,
    /\bscript\b/gi,
    /\beval\b/gi,
    /\balert\b/gi,
    /\bon\w+/gi, // Matches onerror, onclick, onload, etc.
    /\bimg\b/gi,
    /\bsvg\b/gi,
    /\biframe\b/gi,
    /\bbody\b/gi,
    /\binput\b/gi,
    /\bobject\b/gi,
    /\bembed\b/gi,
  ];

  for (const pattern of dangerousPatterns) {
    sanitized = sanitized.replace(pattern, "");
  }

  // Remove potentially dangerous characters
  sanitized = sanitized.replace(/[^\w\s\-.,()]/g, "");

  // Clean up multiple spaces
  sanitized = sanitized.replace(/\s+/g, " ").trim();

  // Return null if empty after sanitization
  return sanitized.length > 0 ? sanitized : null;
}

/**
 * Validates category against whitelist
 */
export function validateCategory(
  category: string | undefined,
  allowedCategories: readonly string[],
): string | null {
  if (!category) return null;
  return allowedCategories.includes(category) ? category : null;
}

/**
 * Validates and sanitizes integer input
 */
export function sanitizeInteger(
  value: string | undefined,
  min?: number,
  max?: number,
): number | null {
  if (!value) return null;

  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) return null;

  if (min !== undefined && parsed < min) return null;
  if (max !== undefined && parsed > max) return null;

  return parsed;
}

/**
 * Validates enum value against allowed values
 */
export function validateEnum<T extends string>(
  value: string | undefined,
  allowedValues: readonly T[],
): T | null {
  if (!value) return null;
  return allowedValues.includes(value as T) ? (value as T) : null;
}

/**
 * Sanitizes file name to prevent path traversal
 */
export function sanitizeFileName(fileName: string): string {
  return fileName
    .replace(/[^a-zA-Z0-9._-]/g, "_") // Only allow safe chars
    .replace(/\.{2,}/g, ".") // Prevent ../
    .replace(/^\.+/, "") // Remove leading dots
    .slice(0, 255); // Limit length
}

/**
 * Validates URL to prevent open redirects
 */
export function isValidInternalRedirect(url: string): boolean {
  try {
    // Must start with / but not //
    if (!url.startsWith("/") || url.startsWith("//")) {
      return false;
    }

    // Check for common bypass attempts
    const decoded = decodeURIComponent(url);
    if (
      decoded.includes("//") ||
      decoded.includes("\\\\") ||
      decoded.includes("@")
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Constants for validation
 */
export const RESOURCE_CATEGORIES = [
  "notes",
  "pyq",
  "assignment",
  "books",
] as const;

export const ASSIGNMENT_PRIORITIES = ["low", "medium", "high"] as const;

export const ASSIGNMENT_STATUSES = [
  "pending",
  "in-progress",
  "completed",
] as const;

export const FEEDBACK_TYPES = ["bug", "feature", "report", "other"] as const;

export const FEEDBACK_STATUSES = [
  "open",
  "in-progress",
  "resolved",
  "closed",
] as const;

export const LOST_ITEM_STATUSES = ["lost", "found", "claimed"] as const;

export const BRANCHES = [
  "CSE",
  "ECE",
  "EEE",
  "ME",
  "CE",
  "IT",
  "AI/ML",
  "Data Science",
] as const;
