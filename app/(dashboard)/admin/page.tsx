import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import {
  ShieldAlert,
  ShieldCheck,
  Archive,
  Users,
  BookOpen,
  MessageSquare,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminStats } from "@/components/admin/admin-stats";
import { UserManagement } from "@/components/admin/user-management";
import { ResourceManagement } from "@/components/admin/resource-management";
import { FeedbackManagement } from "@/components/admin/feedback-management";
import { LostFoundManagement } from "@/components/admin/lost-found-management";
import { SecurityAuditLog } from "@/components/admin/security-audit-log";
import { ArchivedItems } from "@/components/admin/archived-items";
import { AdminSkeleton } from "@/components/skeletons/admin-skeleton";
import { Suspense } from "react";

function accountReference(userId: string): string {
  const digest = createHash("sha256").update(userId).digest("hex");
  return `acct-${digest.slice(0, 24)}`;
}

async function AdminContent() {
  // Get authenticated user
  const { user } = await getUser();

  if (!user) {
    redirect("/auth/login");
  }

  // Get user profile
  const profile = await getDashboardProfile(user.id);

  // Check if user is admin or moderator
  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    redirect("/dashboard");
  }
  const isAdmin = profile.role === "admin";

  // Fetch all admin data in parallel
  const [
    usersResult,
    resourcesResult,
    feedbackResult,
    assignmentsResult,
    lostItemsResult,
    auditLogsResult,
    archivedItemsResult,
  ] = await Promise.all([
    query(isAdmin ? `
      SELECT p.id, p.name, p.email, p.roll_number, p.semester, p.branch, p.role,
             COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
      FROM public.profiles AS p
      LEFT JOIN auth.account_access AS a ON a.user_id = p.id
      ORDER BY p.created_at DESC
      LIMIT 50
    ` : `
      SELECT id, name, semester, branch, role
      FROM public.profiles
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
    query("SELECT COUNT(*) as count FROM assignments"),
    query(`
      SELECT li.*, p.name
      FROM lost_items li
      LEFT JOIN profiles p ON li.user_id = p.id
      ORDER BY li.created_at DESC
      LIMIT 50
    `),
    query(isAdmin ? `
      SELECT sal.id, sal.event_type, sal.severity, sal.user_id,
             sal.ip_address, sal.message, sal.created_at,
             p.name AS user_name, u.email AS user_email
      FROM security_audit_log sal
      LEFT JOIN auth.users u ON u.id = sal.user_id
      LEFT JOIN profiles p ON p.id = sal.user_id
      ORDER BY sal.created_at DESC
      LIMIT 200
    ` : `
      SELECT sal.id, sal.event_type, sal.severity, sal.user_id,
             sal.created_at, p.name AS user_name
      FROM security_audit_log sal
      LEFT JOIN profiles p ON p.id = sal.user_id
      ORDER BY sal.created_at DESC
      LIMIT 200
    `),
    query(isAdmin ? `
      SELECT lia.id, lia.user_id, lia.title, lia.description, lia.category,
             lia.location, lia.status, lia.created_at, lia.claimed_at,
             lia.archived_at, lia.archive_reason, p.name AS user_name,
             u.email AS user_email
      FROM lost_items_archive lia
      LEFT JOIN auth.users u ON u.id = lia.user_id
      LEFT JOIN profiles p ON p.id = lia.user_id
      ORDER BY lia.archived_at DESC
      LIMIT 100
    ` : `
      SELECT lia.id, lia.user_id, lia.title, lia.description, lia.category,
             lia.location, lia.status, lia.created_at, lia.claimed_at,
             lia.archived_at, lia.archive_reason, p.name AS user_name
      FROM lost_items_archive lia
      LEFT JOIN profiles p ON p.id = lia.user_id
      ORDER BY lia.archived_at DESC
      LIMIT 100
    `),
  ]);

  // Get total counts
  const [
    usersCountResult,
    resourcesCountResult,
    feedbackCountResult,
    openFeedbackCountResult,
    lostItemsCountResult,
  ] = await Promise.all([
    query("SELECT COUNT(*) as count FROM profiles"),
    query("SELECT COUNT(*) as count FROM resources"),
    query("SELECT COUNT(*) as count FROM feedback"),
    query("SELECT COUNT(*) as count FROM feedback WHERE status = 'open'"),
    query("SELECT COUNT(*) as count FROM lost_items"),
  ]);

  const users = usersResult.rows;
  const resources = resourcesResult.rows;
  const feedback = feedbackResult.rows;
  const assignmentsCount = parseInt(assignmentsResult.rows[0]?.count || "0");
  const lostItems = lostItemsResult.rows;
  const auditLogs = auditLogsResult.rows.map((log) => ({
    id: log.id,
    event_type: log.event_type,
    severity: log.severity,
    created_at: log.created_at,
    user_name: log.user_name,
    ...(isAdmin
      ? {
          user_id: log.user_id,
          ip_address: log.ip_address,
          message: log.message,
          user_email: log.user_email,
        }
      : {
          actor_ref: log.user_id ? accountReference(log.user_id) : null,
        }),
  }));
  const archivedItems = archivedItemsResult.rows.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    category: item.category,
    location: item.location,
    status: item.status,
    created_at: item.created_at,
    claimed_at: item.claimed_at,
    archived_at: item.archived_at,
    archive_reason: item.archive_reason,
    user_name: item.user_name,
    account_ref: item.user_id ? accountReference(item.user_id) : null,
    ...(isAdmin ? { user_email: item.user_email } : {}),
  }));

  const stats = {
    totalUsers: parseInt(usersCountResult.rows[0]?.count || "0"),
    totalResources: parseInt(resourcesCountResult.rows[0]?.count || "0"),
    totalFeedback: parseInt(feedbackCountResult.rows[0]?.count || "0"),
    totalLostItems: parseInt(lostItemsCountResult.rows[0]?.count || "0"),
    pendingFeedback: parseInt(openFeedbackCountResult.rows[0]?.count || "0"),
    totalAssignments: assignmentsCount,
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
        <TabsList className="grid w-full grid-cols-3 sm:grid-cols-6 lg:w-auto lg:inline-grid">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="lost-found">Lost & Found</TabsTrigger>
          <TabsTrigger value="feedback">Feedback</TabsTrigger>
          <TabsTrigger value="audit-log">Audit Log</TabsTrigger>
          <TabsTrigger value="archive">Archive</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              User Management
            </h3>
          </div>
          <UserManagement
            users={users || []}
            canEditRoles={isAdmin}
            currentAdminId={isAdmin ? user.id : undefined}
          />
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

        <TabsContent value="audit-log" className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-purple-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              Security Audit Log
            </h3>
          </div>
          <SecurityAuditLog
            logs={auditLogs || []}
            showSensitiveDetails={isAdmin}
          />
        </TabsContent>

        <TabsContent value="archive" className="space-y-4">
          <div className="flex items-center gap-2">
            <Archive className="h-5 w-5 text-gray-600" />
            <h3 className="text-lg font-bold uppercase tracking-wide">
              Archived Items
            </h3>
          </div>
          <ArchivedItems
            items={archivedItems || []}
            showSensitiveDetails={isAdmin}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <AdminContent />
    </Suspense>
  );
}
