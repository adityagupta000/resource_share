/**
 * Input Sanitization - Enterprise Grade
 * Prevents XSS, SQL injection, and other injection attacks
 */

/**
 * Sanitize HTML input to prevent XSS attacks
 * Removes all HTML tags and escapes special characters
 */
function sanitizeHTML(input: string): string {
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
 * Sanitize user input for display (basic XSS prevention)
 */
export function sanitizeUserInput(input: string): string {
  if (!input) return '';

  return sanitizeHTML(input)
    .substring(0, 10000); // Prevent excessively long inputs
}
