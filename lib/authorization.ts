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
  supabaseOrUserId: unknown,
  userIdOrResourceId: string,
  resourceId?: string
): Promise<void> {
  let ownerId: unknown = null;
  let exists = false;
  if (resourceId !== undefined && typeof supabaseOrUserId === "object") {
    const client = supabaseOrUserId as {
      from: (table: string) => {
        select: (columns: string) => {
          eq: (column: string, value: string) => {
            single: () => Promise<{ data: unknown }>;
          };
        };
      };
    };
    const response = await client
      .from("resources")
      .select("uploaded_by")
      .eq("id", resourceId)
      .single();
    const data = (response as { data?: { uploaded_by?: unknown } }).data;
    ownerId = data?.uploaded_by;
    exists = data !== null && data !== undefined;
  } else {
    const result = await query(
      "SELECT uploaded_by FROM resources WHERE id = $1",
      [userIdOrResourceId],
    );
    exists = result.rows.length > 0;
    ownerId = result.rows[0]?.uploaded_by;
  }
  const userId = resourceId === undefined
    ? supabaseOrUserId as string
    : userIdOrResourceId;

  if (!exists || ownerId !== userId) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user owns an assignment
 */
export async function verifyAssignmentOwnership(
  supabaseOrUserId: unknown,
  userIdOrAssignmentId: string,
  assignmentId?: string
): Promise<void> {
  const userId = assignmentId === undefined
    ? supabaseOrUserId as string
    : userIdOrAssignmentId;
  const id = assignmentId ?? userIdOrAssignmentId;
  let ownerId: unknown;
  if (assignmentId !== undefined && typeof supabaseOrUserId === "object") {
    const response = await (supabaseOrUserId as any)
      .from("assignments")
      .select("user_id")
      .eq("id", id)
      .single();
    ownerId = (response as { data?: { user_id?: unknown } }).data?.user_id;
  } else {
    const result = await query("SELECT user_id FROM assignments WHERE id = $1", [id]);
    ownerId = result.rows[0]?.user_id;
  }

  if (!ownerId || ownerId !== userId) {
    throw new AuthorizationError("Assignment not found or access denied");
  }
}

/**
 * Verify user owns a lost item
 */
export async function verifyLostItemOwnership(
  supabaseOrUserId: unknown,
  userIdOrItemId: string,
  itemId?: string
): Promise<void> {
  const userId = itemId === undefined
    ? supabaseOrUserId as string
    : userIdOrItemId;
  const id = itemId ?? userIdOrItemId;
  let ownerId: unknown;
  if (itemId !== undefined && typeof supabaseOrUserId === "object") {
    const response = await (supabaseOrUserId as any)
      .from("lost_items")
      .select("user_id")
      .eq("id", id)
      .single();
    ownerId = (response as { data?: { user_id?: unknown } }).data?.user_id;
  } else {
    const result = await query("SELECT user_id FROM lost_items WHERE id = $1", [id]);
    ownerId = result.rows[0]?.user_id;
  }

  if (!ownerId || ownerId !== userId) {
    throw new AuthorizationError("Item not found or access denied");
  }
}

/**
 * Verify user owns a feedback entry
 */
export async function verifyFeedbackOwnership(
  supabaseOrUserId: unknown,
  userIdOrFeedbackId: string,
  feedbackId?: string
): Promise<void> {
  const userId = feedbackId === undefined
    ? supabaseOrUserId as string
    : userIdOrFeedbackId;
  const id = feedbackId ?? userIdOrFeedbackId;
  let ownerId: unknown;
  if (feedbackId !== undefined && typeof supabaseOrUserId === "object") {
    const response = await (supabaseOrUserId as any)
      .from("feedback")
      .select("user_id")
      .eq("id", id)
      .single();
    ownerId = (response as { data?: { user_id?: unknown } }).data?.user_id;
  } else {
    const result = await query("SELECT user_id FROM feedback WHERE id = $1", [id]);
    ownerId = result.rows[0]?.user_id;
  }

  if (!ownerId || ownerId !== userId) {
    throw new AuthorizationError("Feedback not found or access denied");
  }
}

/**
 * Check if user is admin or moderator
 */
export async function verifyAdminRole(
  supabaseOrUserId: unknown,
  userIdArg?: string,
): Promise<void> {
  const userId = userIdArg ?? supabaseOrUserId as string;
  let role: unknown;
  if (userIdArg !== undefined && typeof supabaseOrUserId === "object") {
    const response = await (supabaseOrUserId as any)
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .single();
    role = (response as { data?: { role?: unknown } }).data?.role;
  } else {
    const result = await query("SELECT role FROM profiles WHERE id = $1", [userId]);
    role = result.rows[0]?.role;
  }

  if (!["admin", "moderator"].includes(role as string)) {
    throw new AuthorizationError("Administrator access required");
  }
}

/**
 * Verify user owns resource OR is admin
 */
export async function verifyResourceOwnershipOrAdmin(
  supabaseOrUserId: unknown,
  userIdOrResourceId: string,
  resourceId?: string
): Promise<void> {
  const userId = resourceId === undefined
    ? supabaseOrUserId as string
    : userIdOrResourceId;
  const id = resourceId ?? userIdOrResourceId;
  let ownerId: unknown;
  let role: unknown;
  if (resourceId !== undefined && typeof supabaseOrUserId === "object") {
    const resourceResponse = await (supabaseOrUserId as any)
      .from("resources")
      .select("uploaded_by")
      .eq("id", id)
      .single();
    const profileResponse = await (supabaseOrUserId as any)
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .single();
    ownerId = (resourceResponse as { data?: { uploaded_by?: unknown } }).data?.uploaded_by;
    role = (profileResponse as { data?: { role?: unknown } }).data?.role;
  } else {
    const [resourceResult, profileResult] = await Promise.all([
      query("SELECT uploaded_by FROM resources WHERE id = $1", [id]),
      query("SELECT role FROM profiles WHERE id = $1", [userId]),
    ]);
    ownerId = resourceResult.rows[0]?.uploaded_by;
    role = profileResult.rows[0]?.role;
  }

  if (!ownerId) {
    throw new AuthorizationError("Resource not found or access denied");
  }

  const isOwner = ownerId === userId;
  const isAdmin =
    role === "admin" || role === "moderator";

  if (!isOwner && !isAdmin) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

/**
 * Verify user can access feedback (owner or admin)
 */
export async function verifyFeedbackAccess(
  supabaseOrUserId: unknown,
  userIdOrFeedbackId: string,
  feedbackId?: string
): Promise<void> {
  const userId = feedbackId === undefined
    ? supabaseOrUserId as string
    : userIdOrFeedbackId;
  const id = feedbackId ?? userIdOrFeedbackId;
  let ownerId: unknown;
  let role: unknown;
  if (feedbackId !== undefined && typeof supabaseOrUserId === "object") {
    const feedbackResponse = await (supabaseOrUserId as any)
      .from("feedback")
      .select("user_id")
      .eq("id", id)
      .single();
    const profileResponse = await (supabaseOrUserId as any)
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .single();
    ownerId = (feedbackResponse as { data?: { user_id?: unknown } }).data?.user_id;
    role = (profileResponse as { data?: { role?: unknown } }).data?.role;
  } else {
    const [feedbackResult, profileResult] = await Promise.all([
      query("SELECT user_id FROM feedback WHERE id = $1", [id]),
      query("SELECT role FROM profiles WHERE id = $1", [userId]),
    ]);
    ownerId = feedbackResult.rows[0]?.user_id;
    role = profileResult.rows[0]?.role;
  }

  const isOwner = ownerId === userId;
  const isAdmin =
    role === "admin" || role === "moderator";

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
  supabaseOrUserId: unknown,
  userIdOrResourceId: string,
  resourceIdOrRequireOwnership: string | boolean = true,
  requireOwnershipArg?: boolean,
): Promise<void> {
  const compatibility = typeof supabaseOrUserId === "object";
  const userId = compatibility
    ? userIdOrResourceId
    : supabaseOrUserId as string;
  const resourceId = compatibility
    ? resourceIdOrRequireOwnership as string
    : userIdOrResourceId;
  const requireOwnership = compatibility
    ? (requireOwnershipArg ?? true)
    : typeof resourceIdOrRequireOwnership === "boolean"
      ? resourceIdOrRequireOwnership
      : true;
  // Validate UUID format first
  validateUUID(resourceId);

  if (requireOwnership) {
    if (compatibility) {
      await verifyResourceOwnership(supabaseOrUserId, userId, resourceId);
    } else {
      await verifyResourceOwnership(userId, resourceId);
    }
  } else {
    if (compatibility) {
      const response = await (supabaseOrUserId as any)
        .from("resources")
        .select("id")
        .eq("id", resourceId)
        .single();
      if (!(response as { data?: unknown }).data) {
        throw new ResourceNotFoundError();
      }
    } else {
      const result = await query(
        "SELECT id FROM resources WHERE id = $1",
        [resourceId],
      );
      if (result.rows.length === 0) {
        throw new ResourceNotFoundError();
      }
    }
  }
}
