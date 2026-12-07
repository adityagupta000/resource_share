import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { UpcomingDeadlines } from "@/components/dashboard/upcoming-deadlines";
import { DashboardSkeleton } from "@/components/skeletons/dashboard-skeleton";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, BookOpen, Calendar, Target } from "lucide-react";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import {
  previewAssignments,
  previewResources,
} from "@/lib/preview/fixtures";
import type { Assignment, Resource } from "@/lib/types";

export const revalidate = 60;

async function DashboardContent() {
  const { user } = await getUser();

  if (!user) return null;

  const profile = await getDashboardProfile(user.id);

  let resources: Resource[];
  let assignments: Assignment[];
  let recentAssignments: Assignment[];
  let stats: {
    totalResources: number;
    totalAssignments: number;
    pendingAssignments: number;
    completedAssignments: number;
  };
  if (user.isPreview) {
    resources = previewResources.filter((resource) => resource.uploaded_by === user.id);
    assignments = previewAssignments.filter(
      (assignment) =>
        assignment.user_id === user.id && assignment.status !== "completed",
    );
    recentAssignments = previewAssignments.filter(
      (assignment) => assignment.user_id === user.id,
    );
    stats = {
      totalResources: resources.length,
      totalAssignments: recentAssignments.length,
      pendingAssignments: recentAssignments.filter(
        (assignment) => assignment.status !== "completed",
      ).length,
      completedAssignments: recentAssignments.filter(
        (assignment) => assignment.status === "completed",
      ).length,
    };
  } else {
    const [
      resourcesCountResult,
      assignmentsCountResult,
      pendingAssignmentsResult,
      completedAssignmentsResult,
      resourcesResult,
      assignmentsResult,
      recentAssignmentsResult,
    ] = await Promise.all([
      query("SELECT COUNT(*) as count FROM resources WHERE uploaded_by = $1", [user.id]),
      query("SELECT COUNT(*) as count FROM assignments WHERE user_id = $1", [user.id]),
      query("SELECT COUNT(*) as count FROM assignments WHERE user_id = $1 AND status <> 'completed'", [user.id]),
      query("SELECT COUNT(*) as count FROM assignments WHERE user_id = $1 AND status = 'completed'", [user.id]),
      query(
        "SELECT * FROM resources WHERE uploaded_by = $1 ORDER BY created_at DESC LIMIT 5",
        [user.id],
      ),
      query(
        "SELECT * FROM assignments WHERE user_id = $1 AND status <> 'completed' ORDER BY due_date ASC, id ASC LIMIT 5",
        [user.id],
      ),
      query(
        "SELECT * FROM assignments WHERE user_id = $1 ORDER BY created_at DESC, id ASC LIMIT 5",
        [user.id],
      ),
    ]);
    resources = resourcesResult.rows;
    assignments = assignmentsResult.rows;
    recentAssignments = recentAssignmentsResult.rows;
    stats = {
      totalResources: parseInt(resourcesCountResult.rows[0]?.count || "0"),
      totalAssignments: parseInt(assignmentsCountResult.rows[0]?.count || "0"),
      pendingAssignments: parseInt(pendingAssignmentsResult.rows[0]?.count || "0"),
      completedAssignments: parseInt(completedAssignmentsResult.rows[0]?.count || "0"),
    };
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <DashboardPageHeader
        title={
          <>
            Welcome back,{" "}
            <span className="text-primary">
              {profile?.name?.split(" ")[0] || "Student"}
            </span>
          </>
        }
        description={new Date().toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
        })}
        titleClassName="text-2xl font-bold tracking-tight sm:text-3xl md:text-4xl"
        descriptionClassName="mt-1 text-xs font-mono text-muted-foreground sm:text-sm"
      />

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
      <div className="grid grid-cols-1 auto-rows-max gap-4 sm:gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(17rem,1fr)]">
        {/* Left Column - Main Content */}
        <div className="min-w-0 space-y-4 sm:space-y-6">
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
              assignments={recentAssignments}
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
        <div className="min-w-0 space-y-4 sm:space-y-6 lg:sticky lg:top-6 lg:h-fit">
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
          <Card
            className={`border-2 border-primary/50 bg-linear-to-br from-primary/10 to-transparent ${
              assignments.length === 0 ? "lg:min-h-[16.5rem]" : ""
            }`}
          >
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
                    {stats.totalAssignments > 0
                      ? Math.round(
                          (stats.completedAssignments /
                            stats.totalAssignments) *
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
                        stats.totalAssignments >
                        0
                          ? Math.round(
                              (stats.completedAssignments /
                                stats.totalAssignments) *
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
                    Open Assignments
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
