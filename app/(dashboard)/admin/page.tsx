import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminStats } from "@/components/admin/admin-stats";
import { UserManagement } from "@/components/admin/user-management";
import { ResourceManagement } from "@/components/admin/resource-management";
import { FeedbackManagement } from "@/components/admin/feedback-management";
import { AdminSkeleton } from "@/components/skeletons/admin-skeleton";
import { Suspense } from "react";

async function AdminContent() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user?.id)
    .single();

  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    redirect("/dashboard");
  }

  const [
    { data: users, count: usersCount },
    { data: resources, count: resourcesCount },
    { data: feedback, count: feedbackCount },
    { data: assignments },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("resources")
      .select("*, profiles(name)", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("feedback")
      .select("*, profiles(name)", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("assignments").select("*"),
  ]);

  const stats = {
    totalUsers: usersCount || 0,
    totalResources: resourcesCount || 0,
    totalFeedback: feedbackCount || 0,
    pendingFeedback: feedback?.filter((f) => f.status === "open").length || 0,
    totalAssignments: assignments?.length || 0,
    usersDisplayed: users?.length || 0,
    resourcesDisplayed: resources?.length || 0,
    feedbackDisplayed: feedback?.length || 0,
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
        <TabsList className="grid w-full grid-cols-3 lg:w-auto lg:inline-grid">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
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
