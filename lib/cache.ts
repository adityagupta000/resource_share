import { unstable_cache } from "next/cache";
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  sanitizeInteger,
  validateCategory,
  RESOURCE_CATEGORIES,
  LOST_ITEM_STATUSES,
} from "@/lib/sanitize";

// Cache durations
export const CACHE_DURATION = {
  SHORT: 60,
  MEDIUM: 300,
  LONG: 3600,
  VERY_LONG: 86400,
};

// Cache tags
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

// Extended cache tags
export const CACHE_TAGS_EXTENDED = {
  ...CACHE_TAGS,
  LOST_ITEMS: "lost_items",
  CLAIMS: "claims",
  MESSAGES: "messages",
};

// Cached resource queries
export const getCachedResources = (filters: {
  category?: string;
  semester?: string;
  branch?: string;
  search?: string;
}) => {
  // Sanitize inputs BEFORE caching
  const sanitizedFilters = {
    category: validateCategory(filters.category, RESOURCE_CATEGORIES),
    semester: sanitizeInteger(filters.semester, 1, 8),
    branch: filters.branch?.trim().slice(0, 50), // Basic sanitization
    search: sanitizeSearchQuery(filters.search),
  };

  const cacheKey = `resources-${JSON.stringify(sanitizedFilters)}`;

  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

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
          `title.ilike.%${escaped}%,subject.ilike.%${escaped}%,description.ilike.%${escaped}%`
        );
      }

      const { data, error } = await query.limit(50);

      if (error) throw error;
      return data;
    },
    [cacheKey],
    {
      revalidate: CACHE_DURATION.MEDIUM,
      tags: [CACHE_TAGS.RESOURCES],
    }
  )();
};

// Cached resource by ID
export const getCachedResourceById = (id: string) => {
  // Validate UUID format
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    throw new Error("Invalid resource ID format");
  }

  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("resources")
        .select("*, profiles(name, profile_picture, email)")
        .eq("id", id)
        .single();

      if (error) throw error;
      return data;
    },
    [`resource-${id}`],
    {
      revalidate: CACHE_DURATION.MEDIUM,
      tags: [CACHE_TAGS.RESOURCES, `resource-${id}`],
    }
  )();
};

// Cached user assignments
export const getCachedUserAssignments = (
  userId: string,
  filters: {
    status?: string;
    priority?: string;
  }
) => {
  const cacheKey = `assignments-${userId}-${JSON.stringify(filters)}`;

  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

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
    },
    [cacheKey],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [CACHE_TAGS.ASSIGNMENTS, `assignments-${userId}`],
    }
  )();
};

// Cached user profile
export const getCachedProfile = (userId: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      if (error) throw error;
      return data;
    },
    [`profile-${userId}`],
    {
      revalidate: CACHE_DURATION.LONG,
      tags: [CACHE_TAGS.PROFILES, `profile-${userId}`],
    }
  )();
};

// Cached dashboard stats
export const getCachedDashboardStats = (userId: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const [{ count: resourceCount }, { data: assignments }] =
        await Promise.all([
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
    },
    [`dashboard-stats-${userId}`],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [
        `dashboard-${userId}`,
        CACHE_TAGS.RESOURCES,
        CACHE_TAGS.ASSIGNMENTS,
      ],
    }
  )();
};

// Ultra-fast cached lost items with prefix search
export const getCachedLostItems = (
  filters: {
    status?: string;
    category?: string;
    location?: string;
    search?: string;
  } = {}
) => {
  // Sanitize all inputs
  const sanitizedFilters = {
    status: validateCategory(filters.status, LOST_ITEM_STATUSES),
    category: filters.category?.trim().slice(0, 100),
    location: filters.location?.trim().slice(0, 255),
    search: sanitizeSearchQuery(filters.search),
  };

  const cacheKey = `lost-items-${JSON.stringify(sanitizedFilters)}`;

  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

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
        query = query.or(
          `title.ilike.%${escaped}%,description.ilike.%${escaped}%`
        );
      }

      const { data, error } = await query;

      if (error) throw error;
      return data || [];
    },
    [cacheKey],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [CACHE_TAGS.LOST_ITEMS],
    }
  )();
};

// Ultra-fast cached single lost item
export const getCachedLostItemById = (id: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("lost_items")
        .select("*, profiles(name, email, profile_picture, reputation_score)")
        .eq("id", id)
        .single();

      if (error) throw error;
      return data;
    },
    [`lost-item-${id}`],
    {
      revalidate: CACHE_DURATION.MEDIUM,
      tags: [CACHE_TAGS_EXTENDED.LOST_ITEMS, `lost-item-${id}`],
    }
  )();
};

// Cached user's lost items
export const getCachedUserLostItems = (userId: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("lost_items")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return data || [];
    },
    [`user-lost-items-${userId}`],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [CACHE_TAGS_EXTENDED.LOST_ITEMS, `user-lost-${userId}`],
    }
  )();
};

// Cached claims for user
export const getCachedUserClaims = (userId: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("claims")
        .select(
          "*, lost_items(title, location), profiles(name, profile_picture)"
        )
        .eq("claimer_id", userId)
        .order("claimed_at", { ascending: false });

      if (error) throw error;
      return data || [];
    },
    [`user-claims-${userId}`],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [CACHE_TAGS_EXTENDED.CLAIMS, `claims-${userId}`],
    }
  )();
};

// Cached messages for item
export const getCachedItemMessages = (itemId: string, userId: string) => {
  return unstable_cache(
    async () => {
      const { createClient } = await import("@/lib/supabase/server");
      const supabase = await createClient();

      const { data, error } = await supabase
        .from("item_messages")
        .select("*, profiles(name, profile_picture)")
        .eq("item_id", itemId)
        .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
        .order("sent_at", { ascending: true });

      if (error) throw error;
      return data || [];
    },
    [`messages-${itemId}-${userId}`],
    {
      revalidate: CACHE_DURATION.SHORT,
      tags: [CACHE_TAGS_EXTENDED.MESSAGES, `messages-${itemId}`],
    }
  )();
};
