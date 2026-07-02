import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { redirect } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminStats } from "@/components/admin/admin-stats";
import { UserManagement } from "@/components/admin/user-management";
import { ResourceManagement } from "@/components/admin/resource-management";
import { FeedbackManagement } from "@/components/admin/feedback-management";
import { LostFoundManagement } from "@/components/admin/lost-found-management";
import { AdminSkeleton } from "@/components/skeletons/admin-skeleton";
import { Suspense } from "react";

async function AdminContent() {
  // Get authenticated user
  const { user } = await getUser();

  if (!user) {
    redirect("/auth/login");
  }

  // Get user profile
  const profileResult = await query(
    "SELECT * FROM profiles WHERE id = $1",
    [user.id]
  );
  const profile = profileResult.rows[0];

  // Check if user is admin or moderator
  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    redirect("/dashboard");
  }

  // Fetch all admin data in parallel
  const [usersResult, resourcesResult, feedbackResult, assignmentsResult, lostItemsResult] = await Promise.all([
    query(`
      SELECT * FROM profiles
      ORDER BY created_at DESC
      LIMIT 50
    `),
    query(`
      SELECT r.*, p.name as uploader_name
      FROM resources r
      LEFT JOIN profiles p ON p.id = r.uploaded_by
      ORDER BY r.created_at DESC
      LIMIT 50
    `),
    query(`
      SELECT f.*, p.name as user_name
      FROM feedback f
      LEFT JOIN profiles p ON p.id = f.user_id
      ORDER BY f.created_at DESC
      LIMIT 50
    `),
    query("SELECT * FROM assignments"),
    query(`
      SELECT li.*, p.name
      FROM lost_items li
      LEFT JOIN profiles p ON li.user_id = p.id
      ORDER BY li.created_at DESC
      LIMIT 50
    `),
  ]);

  // Get total counts
  const [usersCountResult, resourcesCountResult, feedbackCountResult, lostItemsCountResult] = await Promise.all([
    query("SELECT COUNT(*) as count FROM profiles"),
    query("SELECT COUNT(*) as count FROM resources"),
    query("SELECT COUNT(*) as count FROM feedback"),
    query("SELECT COUNT(*) as count FROM lost_items"),
  ]);

  const users = usersResult.rows;
  const resources = resourcesResult.rows;
  const feedback = feedbackResult.rows;
  const assignments = assignmentsResult.rows;
  const lostItems = lostItemsResult.rows;

  const stats = {
    totalUsers: parseInt(usersCountResult.rows[0]?.count || '0'),
    totalResources: parseInt(resourcesCountResult.rows[0]?.count || '0'),
    totalFeedback: parseInt(feedbackCountResult.rows[0]?.count || '0'),
    totalLostItems: parseInt(lostItemsCountResult.rows[0]?.count || '0'),
    pendingFeedback: feedback.filter((f) => f.status === "open").length,
    totalAssignments: assignments.length,
    usersDisplayed: users.length,
    resourcesDisplayed: resources.length,
    feedbackDisplayed: feedback.length,
    lostItemsDisplayed: lostItems.length,
  };

  return (
    <div className="space-y-8">
      {/* Admin Header */}
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-lg ">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold">Admin Dashboard</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage platform users, resources, and feedback
            </p>
          </div>
        </div>
      </div>

      <AdminStats stats={stats} />

      <Tabs defaultValue="users" className="space-y-6">
        <TabsList className="grid w-full grid-cols-4 lg:w-auto lg:inline-grid">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="lost-found">Lost & Found</TabsTrigger>
          <TabsTrigger value="feedback">Feedback</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              User Management
            </h3>
          </div>
          <UserManagement users={users || []} />
        </TabsContent>

        <TabsContent value="resources" className="space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-orange-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              Resource Management
            </h3>
          </div>
          <ResourceManagement resources={resources || []} />
        </TabsContent>

        <TabsContent value="lost-found" className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-green-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              Lost & Found Management
            </h3>
          </div>
          <LostFoundManagement items={lostItems || []} />
        </TabsContent>

        <TabsContent value="feedback" className="space-y-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-red-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              Feedback Management
            </h3>
          </div>
          <FeedbackManagement feedback={feedback || []} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

import { ShieldAlert, Users, BookOpen, MessageSquare } from "lucide-react";

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <AdminContent />
    </Suspense>
  );
}
