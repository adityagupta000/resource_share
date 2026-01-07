// lib/authorization.ts
/**
 * Authorization utilities to prevent IDOR attacks
 * Returns consistent errors regardless of resource existence
 */

import { SupabaseClient } from "@supabase/supabase-js";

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
  supabase: SupabaseClient,
  userId: string,
  resourceId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("resources")
    .select("uploaded_by")
    .eq("id", resourceId)
    .single();

  // ✅ Consistent error message prevents resource enumeration
  if (error || !data || data.uploaded_by !== userId) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user owns an assignment
 */
export async function verifyAssignmentOwnership(
  supabase: SupabaseClient,
  userId: string,
  assignmentId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("assignments")
    .select("user_id")
    .eq("id", assignmentId)
    .single();

  if (error || !data || data.user_id !== userId) {
    throw new AuthorizationError("Assignment not found or access denied");
  }
}

/**
 * Verify user owns a lost item
 */
export async function verifyLostItemOwnership(
  supabase: SupabaseClient,
  userId: string,
  itemId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("lost_items")
    .select("user_id")
    .eq("id", itemId)
    .single();

  if (error || !data || data.user_id !== userId) {
    throw new AuthorizationError("Item not found or access denied");
  }
}

/**
 * Verify user owns a feedback entry
 */
export async function verifyFeedbackOwnership(
  supabase: SupabaseClient,
  userId: string,
  feedbackId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("feedback")
    .select("user_id")
    .eq("id", feedbackId)
    .single();

  if (error || !data || data.user_id !== userId) {
    throw new AuthorizationError("Feedback not found or access denied");
  }
}

/**
 * Check if user is admin or moderator
 */
export async function verifyAdminRole(
  supabase: SupabaseClient,
  userId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (error || !data || !["admin", "moderator"].includes(data.role)) {
    throw new AuthorizationError("Administrator access required");
  }
}

/**
 * Verify user owns resource OR is admin
 */
export async function verifyResourceOwnershipOrAdmin(
  supabase: SupabaseClient,
  userId: string,
  resourceId: string
): Promise<void> {
  const [resourceResult, profileResult] = await Promise.all([
    supabase
      .from("resources")
      .select("uploaded_by")
      .eq("id", resourceId)
      .single(),
    supabase.from("profiles").select("role").eq("id", userId).single(),
  ]);

  const isOwner = resourceResult.data?.uploaded_by === userId;
  const isAdmin =
    profileResult.data?.role === "admin" ||
    profileResult.data?.role === "moderator";

  if (!isOwner && !isAdmin) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user can access feedback (owner or admin)
 */
export async function verifyFeedbackAccess(
  supabase: SupabaseClient,
  userId: string,
  feedbackId: string
): Promise<void> {
  const [feedbackResult, profileResult] = await Promise.all([
    supabase.from("feedback").select("user_id").eq("id", feedbackId).single(),
    supabase.from("profiles").select("role").eq("id", userId).single(),
  ]);

  const isOwner = feedbackResult.data?.user_id === userId;
  const isAdmin =
    profileResult.data?.role === "admin" ||
    profileResult.data?.role === "moderator";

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
  supabase: SupabaseClient,
  userId: string,
  resourceId: string,
  requireOwnership: boolean = true
): Promise<void> {
  // Validate UUID format first
  validateUUID(resourceId);

  if (requireOwnership) {
    await verifyResourceOwnership(supabase, userId, resourceId);
  } else {
    // Just verify resource exists if ownership not required
    const { data, error } = await supabase
      .from("resources")
      .select("id")
      .eq("id", resourceId)
      .single();

    if (error || !data) {
      throw new ResourceNotFoundError();
    }
  }
}
