import { query } from "@/lib/database/client";
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  sanitizeInteger,
  validateCategory,
  RESOURCE_CATEGORIES,
  LOST_ITEM_STATUSES,
} from "@/lib/sanitize";

// ============================================
// NOTE:
// This file has been migrated from Supabase to PostgreSQL.
// All functions now use the query() helper from database/client.
// Sanitization/validation logic is kept 100% intact.
// ============================================

export const CACHE_DURATION = {
  SHORT: 60,
  MEDIUM: 300,
  LONG: 3600,
  VERY_LONG: 86400,
};

export const CACHE_TAGS = {
  RESOURCES: "resources",
  ASSIGNMENTS: "assignments",
  FEEDBACK: "feedback",
  PROFILES: "profiles",
  RATINGS: "ratings",
  LOST_ITEMS: "lost_items",
  CLAIMS: "claims",
  MESSAGES: "messages",
};

export const CACHE_TAGS_EXTENDED = {
  ...CACHE_TAGS,
  LOST_ITEMS: "lost_items",
  CLAIMS: "claims",
  MESSAGES: "messages",
};

// ============================================
// Resources
// ============================================

export const getCachedResources = async (
  filters: {
    category?: string;
    semester?: string;
    branch?: string;
    search?: string;
  },
) => {
  const sanitizedFilters = {
    category: validateCategory(filters.category, RESOURCE_CATEGORIES),
    semester: sanitizeInteger(filters.semester, 1, 8),
    branch: filters.branch?.trim().slice(0, 50),
    search: sanitizeSearchQuery(filters.search),
  };

  const conditions: string[] = [];
  const values: any[] = [];
  let paramIndex = 1;

  if (sanitizedFilters.category) {
    conditions.push(`r.category = $${paramIndex++}`);
    values.push(sanitizedFilters.category);
  }
  if (sanitizedFilters.semester) {
    conditions.push(`r.semester = $${paramIndex++}`);
    values.push(sanitizedFilters.semester);
  }
  if (sanitizedFilters.branch) {
    conditions.push(`r.branch = $${paramIndex++}`);
    values.push(sanitizedFilters.branch);
  }
  if (sanitizedFilters.search) {
    const escaped = escapeLikePattern(sanitizedFilters.search);
    conditions.push(`(r.title ILIKE $${paramIndex} OR r.subject ILIKE $${paramIndex} OR r.description ILIKE $${paramIndex})`);
    values.push(`%${escaped}%`);
    paramIndex++;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await query(
    `SELECT r.*, p.name as profile_name, p.profile_picture
     FROM resources r
     LEFT JOIN profiles p ON r.uploaded_by = p.id
     ${whereClause}
     ORDER BY r.created_at DESC
     LIMIT 50`,
    values
  );

  return result.rows;
};

export const getCachedResourceById = async (id: string) => {
  // Validate UUID format
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    throw new Error("Invalid resource ID format");
  }

  const result = await query(
    `SELECT r.*, p.name as profile_name, p.profile_picture, p.email as profile_email
     FROM resources r
     LEFT JOIN profiles p ON r.uploaded_by = p.id
     WHERE r.id = $1`,
    [id]
  );

  if (result.rows.length === 0) {
    throw new Error("Resource not found");
  }

  return result.rows[0];
};

// ============================================
// Assignments
// ============================================

export const getCachedUserAssignments = async (
  userId: string,
  filters: {
    status?: string;
    priority?: string;
  },
) => {
  const conditions: string[] = ["user_id = $1"];
  const values: any[] = [userId];
  let paramIndex = 2;

  if (filters.status) {
    conditions.push(`status = $${paramIndex++}`);
    values.push(filters.status);
  }
  if (filters.priority) {
    conditions.push(`priority = $${paramIndex++}`);
    values.push(filters.priority);
  }

  const result = await query(
    `SELECT * FROM assignments
     WHERE ${conditions.join(' AND ')}
     ORDER BY due_date ASC`,
    values
  );

  return result.rows;
};

// ============================================
// Profile
// ============================================

export const getCachedProfile = async (userId: string) => {
  const result = await query(
    "SELECT * FROM profiles WHERE id = $1",
    [userId]
  );

  if (result.rows.length === 0) {
    throw new Error("Profile not found");
  }

  return result.rows[0];
};

// ============================================
// Dashboard stats
// ============================================

export const getCachedDashboardStats = async (userId: string) => {
  const [resourceResult, assignmentsResult] = await Promise.all([
    query("SELECT COUNT(*) as count FROM resources WHERE uploaded_by = $1", [userId]),
    query("SELECT status FROM assignments WHERE user_id = $1", [userId]),
  ]);

  const totalResources = parseInt(resourceResult.rows[0]?.count || '0');
  const assignments = assignmentsResult.rows;

  const pendingAssignments = assignments.filter((a) => a.status !== "completed").length;
  const completedAssignments = assignments.filter((a) => a.status === "completed").length;

  return {
    totalResources,
    pendingAssignments,
    completedAssignments,
  };
};

// ============================================
// Lost items
// ============================================

export const getCachedLostItems = async (
  filters: {
    status?: string;
    category?: string;
    location?: string;
    search?: string;
  } = {},
) => {
  // Sanitize all inputs
  const sanitizedFilters = {
    status: validateCategory(filters.status, LOST_ITEM_STATUSES),
    category: filters.category?.trim().slice(0, 100),
    location: filters.location?.trim().slice(0, 255),
    search: sanitizeSearchQuery(filters.search),
  };

  const conditions: string[] = [];
  const values: any[] = [];
  let paramIndex = 1;

  if (sanitizedFilters.status) {
    conditions.push(`l.status = $${paramIndex++}`);
    values.push(sanitizedFilters.status);
  }
  if (sanitizedFilters.category) {
    conditions.push(`l.category = $${paramIndex++}`);
    values.push(sanitizedFilters.category);
  }
  if (sanitizedFilters.location) {
    const escaped = escapeLikePattern(sanitizedFilters.location);
    conditions.push(`l.location ILIKE $${paramIndex++}`);
    values.push(`%${escaped}%`);
  }
  if (sanitizedFilters.search) {
    const escaped = escapeLikePattern(sanitizedFilters.search);
    conditions.push(`(l.title ILIKE $${paramIndex} OR l.description ILIKE $${paramIndex})`);
    values.push(`%${escaped}%`);
    paramIndex++;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await query(
    `SELECT l.*, p.name as profile_name, p.profile_picture, p.reputation_score
     FROM lost_items l
     LEFT JOIN profiles p ON l.user_id = p.id
     ${whereClause}
     ORDER BY l.created_at DESC
     LIMIT 100`,
    values
  );

  return result.rows;
};

export const getCachedLostItemById = async (id: string) => {
  const result = await query(
    `SELECT l.*, p.name as profile_name, p.email as profile_email,
            p.profile_picture, p.reputation_score
     FROM lost_items l
     LEFT JOIN profiles p ON l.user_id = p.id
     WHERE l.id = $1`,
    [id]
  );

  if (result.rows.length === 0) {
    throw new Error("Lost item not found");
  }

  return result.rows[0];
};

export const getCachedUserLostItems = async (userId: string) => {
  const result = await query(
    "SELECT * FROM lost_items WHERE user_id = $1 ORDER BY created_at DESC",
    [userId]
  );

  return result.rows;
};

// ============================================
// Claims
// ============================================

export const getCachedUserClaims = async (userId: string) => {
  const result = await query(
    `SELECT c.*,
            l.title as lost_item_title, l.location as lost_item_location,
            p.name as profile_name, p.profile_picture
     FROM claims c
     LEFT JOIN lost_items l ON c.item_id = l.id
     LEFT JOIN profiles p ON c.claimer_id = p.id
     WHERE c.claimer_id = $1
     ORDER BY c.claimed_at DESC`,
    [userId]
  );

  return result.rows;
};

// ============================================
// Messages
// ============================================

export const getCachedItemMessages = async (
  itemId: string,
  userId: string,
) => {
  const result = await query(
    `SELECT m.*, p.name as profile_name, p.profile_picture
     FROM item_messages m
     LEFT JOIN profiles p ON m.sender_id = p.id
     WHERE m.item_id = $1 AND (m.sender_id = $2 OR m.receiver_id = $2)
     ORDER BY m.sent_at ASC`,
    [itemId, userId]
  );

  return result.rows;
};
