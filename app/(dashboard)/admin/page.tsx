import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AdminStats } from "@/components/admin/admin-stats"
import { UserManagement } from "@/components/admin/user-management"
import { ResourceManagement } from "@/components/admin/resource-management"
import { FeedbackManagement } from "@/components/admin/feedback-management"

export default async function AdminPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Get user profile to check if admin
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user?.id).single()

  // Redirect if not admin
  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    redirect("/dashboard")
  }

  // Fetch all data for admin dashboard
  const [{ data: users }, { data: resources }, { data: feedback }, { data: assignments }] = await Promise.all([
    supabase.from("profiles").select("*").order("created_at", { ascending: false }),
    supabase.from("resources").select("*, profiles(name)").order("created_at", { ascending: false }),
    supabase.from("feedback").select("*, profiles(name)").order("created_at", { ascending: false }),
    supabase.from("assignments").select("*"),
  ])

  const stats = {
    totalUsers: users?.length || 0,
    totalResources: resources?.length || 0,
    totalFeedback: feedback?.length || 0,
    pendingFeedback: feedback?.filter((f) => f.status === "open").length || 0,
    totalAssignments: assignments?.length || 0,
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold md:text-3xl">Admin Panel</h1>
        <p className="text-muted-foreground">Manage users, resources, and feedback.</p>
      </div>

      <AdminStats stats={stats} />

      <Tabs defaultValue="users" className="space-y-6">
        <TabsList className="grid w-full grid-cols-3 lg:w-auto lg:inline-grid">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="feedback">Feedback</TabsTrigger>
        </TabsList>

        <TabsContent value="users">
          <UserManagement users={users || []} />
        </TabsContent>

        <TabsContent value="resources">
          <ResourceManagement resources={resources || []} />
        </TabsContent>

        <TabsContent value="feedback">
          <FeedbackManagement feedback={feedback || []} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
