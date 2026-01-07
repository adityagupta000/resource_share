import { createClient } from "@/lib/supabase/server";
import { getCachedProfile, getCachedDashboardStats } from "@/lib/cache";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { UpcomingDeadlines } from "@/components/dashboard/upcoming-deadlines";
import { DashboardSkeleton } from "@/components/skeletons/dashboard-skeleton";
import { Suspense } from "react";

export const revalidate = 60;

async function DashboardContent() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const [profile, stats] = await Promise.all([
    getCachedProfile(supabase, user.id),
    getCachedDashboardStats(supabase, user.id),
  ]);

  const [{ data: resources }, { data: assignments }] = await Promise.all([
    supabase
      .from("resources")
      .select("*")
      .eq("uploaded_by", user.id)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("assignments")
      .select("*")
      .eq("user_id", user.id)
      .order("due_date", { ascending: true })
      .limit(5),
  ]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold uppercase tracking-wide md:text-3xl">
          Welcome back, {profile?.name?.split(" ")[0] || "Student"}
        </h1>
        <p className="font-mono text-muted-foreground">
          Here&apos;s what&apos;s happening with your campus life today.
        </p>
      </div>

      <StatsCards stats={stats} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <RecentActivity
            resources={resources || []}
            assignments={assignments || []}
          />
          <UpcomingDeadlines assignments={assignments || []} />
        </div>
        <div>
          <QuickActions />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
