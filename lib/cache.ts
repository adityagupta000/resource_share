import { unstable_cache } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Cache durations
export const CACHE_DURATION = {
  SHORT: 60, // 1 minute
  MEDIUM: 300, // 5 minutes
  LONG: 3600, // 1 hour
  VERY_LONG: 86400, // 24 hours
};

// Cache tags for revalidation
export const CACHE_TAGS = {
  RESOURCES: "resources",
  ASSIGNMENTS: "assignments",
  FEEDBACK: "feedback",
  PROFILES: "profiles",
  RATINGS: "ratings",
};

// Cached resource queries
export async function getCachedResources(filters: {
  category?: string;
  semester?: string;
  branch?: string;
  search?: string;
}) {
  const supabase = await createClient();
  const cacheKey = `resources-${JSON.stringify(filters)}`;

  return unstable_cache(
    async () => {
      let query = supabase
        .from("resources")
        .select("*, profiles(name, profile_picture)")
        .order("created_at", { ascending: false });

      if (filters.category) query = query.eq("category", filters.category);
      if (filters.semester)
        query = query.eq("semester", Number.parseInt(filters.semester));
      if (filters.branch) query = query.eq("branch", filters.branch);
      if (filters.search) {
        query = query.or(
          `title.ilike.%${filters.search}%,subject.ilike.%${filters.search}%,description.ilike.%${filters.search}%`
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
}

// Cached resource by ID
export async function getCachedResourceById(id: string) {
  const supabase = await createClient();

  return unstable_cache(
    async () => {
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
}

// Cached user assignments
export async function getCachedUserAssignments(
  userId: string,
  filters: {
    status?: string;
    priority?: string;
  }
) {
  const supabase = await createClient();
  const cacheKey = `assignments-${userId}-${JSON.stringify(filters)}`;

  return unstable_cache(
    async () => {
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
}

// Cached user profile
export async function getCachedProfile(userId: string) {
  const supabase = await createClient();

  return unstable_cache(
    async () => {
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
}

// Cached dashboard stats
export async function getCachedDashboardStats(userId: string) {
  const supabase = await createClient();

  return unstable_cache(
    async () => {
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
}
