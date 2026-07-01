import type { SupabaseClient } from "@supabase/supabase-js";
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
// unstable_cache has been removed from every function below.
// Each call now hits Supabase directly, so the UI always shows
// the latest data immediately after a mutation — no stale window,
// no revalidate delay. All sanitization/validation logic is kept
// 100% intact so this stays just as secure as before.
//
// CACHE_DURATION / CACHE_TAGS constants are kept exported in case
// other files still import them, but they are no longer used here.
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
  supabase: SupabaseClient,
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

  let query = supabase
    .from("resources")
    .select("*, profiles(name, profile_picture)")
    .order("created_at", { ascending: false });

  if (sanitizedFilters.category) {
    query = query.eq("category", sanitizedFilters.category);
  }
  if (sanitizedFilters.semester) {
    query = query.eq("semester", sanitizedFilters.semester);
  }
  if (sanitizedFilters.branch) {
    query = query.eq("branch", sanitizedFilters.branch);
  }
  if (sanitizedFilters.search) {
    const escaped = escapeLikePattern(sanitizedFilters.search);
    query = query.or(
      `title.ilike.%${escaped}%,subject.ilike.%${escaped}%,description.ilike.%${escaped}%`,
    );
  }

  const { data, error } = await query.limit(50);
  if (error) throw error;
  return data;
};

export const getCachedResourceById = async (
  supabase: SupabaseClient,
  id: string,
) => {
  // Validate UUID format
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    throw new Error("Invalid resource ID format");
  }

  const { data, error } = await supabase
    .from("resources")
    .select("*, profiles(name, profile_picture, email)")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
};

// ============================================
// Assignments
// ============================================

export const getCachedUserAssignments = async (
  supabase: SupabaseClient,
  userId: string,
  filters: {
    status?: string;
    priority?: string;
  },
) => {
  let query = supabase
    .from("assignments")
    .select("*")
    .eq("user_id", userId)
    .order("due_date", { ascending: true });

  if (filters.status) query = query.eq("status", filters.status);
  if (filters.priority) query = query.eq("priority", filters.priority);

  const { data, error } = await query;

  if (error) throw error;
  return data;
};

// ============================================
// Profile
// ============================================

export const getCachedProfile = async (
  supabase: SupabaseClient,
  userId: string,
) => {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();

  if (error) throw error;
  return data;
};

// ============================================
// Dashboard stats
// ============================================

export const getCachedDashboardStats = async (
  supabase: SupabaseClient,
  userId: string,
) => {
  const [{ count: resourceCount }, { data: assignments }] = await Promise.all([
    supabase
      .from("resources")
      .select("*", { count: "exact", head: true })
      .eq("uploaded_by", userId),
    supabase.from("assignments").select("status").eq("user_id", userId),
  ]);

  const pendingAssignments =
    assignments?.filter((a) => a.status !== "completed").length || 0;
  const completedAssignments =
    assignments?.filter((a) => a.status === "completed").length || 0;

  return {
    totalResources: resourceCount || 0,
    pendingAssignments,
    completedAssignments,
  };
};

// ============================================
// Lost items
// ============================================

export const getCachedLostItems = async (
  supabase: SupabaseClient,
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

  let query = supabase
    .from("lost_items")
    .select("*, profiles(name, profile_picture, reputation_score)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (sanitizedFilters.status) {
    query = query.eq("status", sanitizedFilters.status);
  }
  if (sanitizedFilters.category) {
    query = query.eq("category", sanitizedFilters.category);
  }

  if (sanitizedFilters.location) {
    const escaped = escapeLikePattern(sanitizedFilters.location);
    query = query.ilike("location", `%${escaped}%`);
  }

  if (sanitizedFilters.search) {
    const escaped = escapeLikePattern(sanitizedFilters.search);
    query = query.or(`title.ilike.%${escaped}%,description.ilike.%${escaped}%`);
  }

  const { data, error } = await query;

  if (error) throw error;
  return data || [];
};

export const getCachedLostItemById = async (
  supabase: SupabaseClient,
  id: string,
) => {
  const { data, error } = await supabase
    .from("lost_items")
    .select("*, profiles(name, email, profile_picture, reputation_score)")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
};

export const getCachedUserLostItems = async (
  supabase: SupabaseClient,
  userId: string,
) => {
  const { data, error } = await supabase
    .from("lost_items")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
};

// ============================================
// Claims
// ============================================

export const getCachedUserClaims = async (
  supabase: SupabaseClient,
  userId: string,
) => {
  const { data, error } = await supabase
    .from("claims")
    .select("*, lost_items(title, location), profiles(name, profile_picture)")
    .eq("claimer_id", userId)
    .order("claimed_at", { ascending: false });

  if (error) throw error;
  return data || [];
};

// ============================================
// Messages
// ============================================

export const getCachedItemMessages = async (
  supabase: SupabaseClient,
  itemId: string,
  userId: string,
) => {
  const { data, error } = await supabase
    .from("item_messages")
    .select("*, profiles(name, profile_picture)")
    .eq("item_id", itemId)
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .order("sent_at", { ascending: true });

  if (error) throw error;
  return data || [];
};
