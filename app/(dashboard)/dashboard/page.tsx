import { createClient } from "@/lib/supabase/server";
import { getCachedProfile, getCachedDashboardStats } from "@/lib/cache";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { UpcomingDeadlines } from "@/components/dashboard/upcoming-deadlines";
import { DashboardSkeleton } from "@/components/skeletons/dashboard-skeleton";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, BookOpen, Calendar, Target, Zap } from "lucide-react";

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
    <div className="space-y-6 sm:space-y-8">
      {/* ✅ Enhanced Header Section - Responsive */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
          <div className="space-y-1 flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <div className="hidden sm:flex h-12 w-12 items-center justify-center rounded-lg bg-linear-to-br from-primary/20 to-primary/10 border-2 border-primary/30 shrink-0">
                <Zap className="h-6 w-6 text-primary" />
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight line-clamp-2">
                Welcome back,{" "}
                <span className="text-primary block sm:inline">
                  {profile?.name?.split(" ")[0] || "Student"}
                </span>
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground font-mono">
              {new Date().toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
        </div>
      </div>

      {/* ✅ Stats Cards - Key Metrics - Responsive */}
      <div className="space-y-2 sm:space-y-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
          <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide">
            Your Stats
          </h2>
        </div>
        <StatsCards stats={stats} />
      </div>

      {/* ✅ Main Content Grid - Fully Responsive */}
      <div className="grid gap-4 sm:gap-6 grid-cols-1 lg:grid-cols-4 auto-rows-max">
        {/* Left Column - Main Content */}
        <div className="lg:col-span-3 space-y-4 sm:space-y-6">
          {/* Recent Activity Section */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
              <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide truncate">
                Recent Activity
              </h2>
            </div>
            <RecentActivity
              resources={resources || []}
              assignments={assignments || []}
            />
          </div>

          {/* Upcoming Deadlines Section */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
              <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide truncate">
                Upcoming Deadlines
              </h2>
            </div>
            <UpcomingDeadlines assignments={assignments || []} />
          </div>
        </div>

        {/* Right Column - Sidebar (Responsive) */}
        <div className="space-y-4 sm:space-y-6 lg:sticky lg:top-6 lg:h-fit">
          {/* Quick Actions */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 sm:h-5 sm:w-5 text-primary shrink-0" />
              <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide truncate">
                Actions
              </h2>
            </div>
            <QuickActions />
          </div>

          {/* Quick Stats Cards */}
          <Card className="border-2 border-primary/50 bg-linear-to-br from-primary/10 to-transparent">
            <CardHeader className="pb-3">
              <CardTitle className="text-xs sm:text-sm font-bold uppercase tracking-wide">
                Semester Overview
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex justify-between items-center gap-2">
                  <p className="text-xs text-muted-foreground font-mono">
                    Completion Rate
                  </p>
                  <Badge variant="secondary" className="text-xs shrink-0">
                    {stats.completedAssignments + stats.pendingAssignments > 0
                      ? Math.round(
                          (stats.completedAssignments /
                            (stats.completedAssignments +
                              stats.pendingAssignments)) *
                            100,
                        )
                      : 0}
                    %
                  </Badge>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-linear-to-r from-primary to-primary/60 transition-all"
                    style={{
                      width: `${
                        stats.completedAssignments + stats.pendingAssignments >
                        0
                          ? Math.round(
                              (stats.completedAssignments /
                                (stats.completedAssignments +
                                  stats.pendingAssignments)) *
                                100,
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-primary/20">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground font-mono">
                    Tasks Done
                  </p>
                  <p className="text-xl sm:text-2xl font-bold text-primary">
                    {stats.completedAssignments}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground font-mono">
                    In Progress
                  </p>
                  <p className="text-xl sm:text-2xl font-bold text-chart-4">
                    {stats.pendingAssignments}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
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
