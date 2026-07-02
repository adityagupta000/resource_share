// lib/authorization.ts
/**
 * Authorization utilities to prevent IDOR attacks
 * Returns consistent errors regardless of resource existence
 */

import { query } from "@/lib/database/client";

export class AuthorizationError extends Error {
  constructor(message: string = "Access denied") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export class ResourceNotFoundError extends Error {
  constructor(message: string = "Resource not found") {
    super(message);
    this.name = "ResourceNotFoundError";
  }
}

/**
 * Verify user owns a resource
 * Returns consistent error for both non-existent and unauthorized
 */
export async function verifyResourceOwnership(
  userId: string,
  resourceId: string
): Promise<void> {
  const result = await query(
    "SELECT uploaded_by FROM resources WHERE id = $1",
    [resourceId]
  );

  // ✅ Consistent error message prevents resource enumeration
  if (result.rows.length === 0 || result.rows[0].uploaded_by !== userId) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user owns an assignment
 */
export async function verifyAssignmentOwnership(
  userId: string,
  assignmentId: string
): Promise<void> {
  const result = await query(
    "SELECT user_id FROM assignments WHERE id = $1",
    [assignmentId]
  );

  if (result.rows.length === 0 || result.rows[0].user_id !== userId) {
    throw new AuthorizationError("Assignment not found or access denied");
  }
}

/**
 * Verify user owns a lost item
 */
export async function verifyLostItemOwnership(
  userId: string,
  itemId: string
): Promise<void> {
  const result = await query(
    "SELECT user_id FROM lost_items WHERE id = $1",
    [itemId]
  );

  if (result.rows.length === 0 || result.rows[0].user_id !== userId) {
    throw new AuthorizationError("Item not found or access denied");
  }
}

/**
 * Verify user owns a feedback entry
 */
export async function verifyFeedbackOwnership(
  userId: string,
  feedbackId: string
): Promise<void> {
  const result = await query(
    "SELECT user_id FROM feedback WHERE id = $1",
    [feedbackId]
  );

  if (result.rows.length === 0 || result.rows[0].user_id !== userId) {
    throw new AuthorizationError("Feedback not found or access denied");
  }
}

/**
 * Check if user is admin or moderator
 */
export async function verifyAdminRole(userId: string): Promise<void> {
  const result = await query(
    "SELECT role FROM profiles WHERE id = $1",
    [userId]
  );

  if (result.rows.length === 0 || !["admin", "moderator"].includes(result.rows[0].role)) {
    throw new AuthorizationError("Administrator access required");
  }
}

/**
 * Verify user owns resource OR is admin
 */
export async function verifyResourceOwnershipOrAdmin(
  userId: string,
  resourceId: string
): Promise<void> {
  const [resourceResult, profileResult] = await Promise.all([
    query("SELECT uploaded_by FROM resources WHERE id = $1", [resourceId]),
    query("SELECT role FROM profiles WHERE id = $1", [userId]),
  ]);

  // Check if resource exists
  if (resourceResult.rows.length === 0) {
    throw new AuthorizationError("Resource not found or access denied");
  }

  const isOwner = resourceResult.rows[0]?.uploaded_by === userId;
  const isAdmin =
    profileResult.rows[0]?.role === "admin" ||
    profileResult.rows[0]?.role === "moderator";

  if (!isOwner && !isAdmin) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user can access feedback (owner or admin)
 */
export async function verifyFeedbackAccess(
  userId: string,
  feedbackId: string
): Promise<void> {
  const [feedbackResult, profileResult] = await Promise.all([
    query("SELECT user_id FROM feedback WHERE id = $1", [feedbackId]),
    query("SELECT role FROM profiles WHERE id = $1", [userId]),
  ]);

  const isOwner = feedbackResult.rows[0]?.user_id === userId;
  const isAdmin =
    profileResult.rows[0]?.role === "admin" ||
    profileResult.rows[0]?.role === "moderator";

  if (!isOwner && !isAdmin) {
    throw new AuthorizationError("Feedback not found or access denied");
  }
}

/**
 * Verify UUID format to prevent injection
 */
export function validateUUID(id: string): void {
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    throw new AuthorizationError("Invalid resource identifier");
  }
}

/**
 * Comprehensive authorization check with validation
 */
export async function authorizeResourceAccess(
  userId: string,
  resourceId: string,
  requireOwnership: boolean = true
): Promise<void> {
  // Validate UUID format first
  validateUUID(resourceId);

  if (requireOwnership) {
    await verifyResourceOwnership(userId, resourceId);
  } else {
    // Just verify resource exists if ownership not required
    const result = await query(
      "SELECT id FROM resources WHERE id = $1",
      [resourceId]
    );

    if (result.rows.length === 0) {
      throw new ResourceNotFoundError();
    }
  }
}
