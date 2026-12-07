import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { headers } from "next/headers";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { isSafeRequestId } from "@/lib/logger";
import {
  ShieldAlert,
  ShieldCheck,
  Archive,
  Users,
  BookOpen,
  MessageSquare,
} from "lucide-react";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminStats } from "@/components/admin/admin-stats";
import { AdminTabs } from "@/components/admin/admin-tabs";
import { UserManagement } from "@/components/admin/user-management";
import { ResourceManagement } from "@/components/admin/resource-management";
import { FeedbackManagement } from "@/components/admin/feedback-management";
import { LostFoundManagement } from "@/components/admin/lost-found-management";
import { SecurityAuditLog } from "@/components/admin/security-audit-log";
import { ArchivedItems } from "@/components/admin/archived-items";
import { AdminSkeleton } from "@/components/skeletons/admin-skeleton";
import { Suspense } from "react";
import { isAdminTab, type AdminTab } from "@/lib/admin-tabs";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import {
  previewAdminUsers,
  previewArchive,
  previewAuditLogs,
  previewFeedback,
  previewLostItems,
  previewResources,
  previewTotals,
} from "@/lib/preview/fixtures";

interface AdminPageSearchParams {
  tab?: string | string[];
}

function accountReference(userId: string): string {
  const digest = createHash("sha256").update(userId).digest("hex");
  return `acct-${digest.slice(0, 24)}`;
}

function getAdminListQuery(tab: AdminTab, isAdmin: boolean): string {
  switch (tab) {
    case "users":
      return isAdmin
        ? `
          SELECT p.id, p.name, p.email, p.roll_number, p.semester, p.branch, p.role,
                 COALESCE(a.suspended_at IS NOT NULL, FALSE) AS is_suspended
          FROM public.profiles AS p
          LEFT JOIN auth.account_access AS a ON a.user_id = p.id
          ORDER BY p.created_at DESC
          LIMIT 50
        `
        : `
          SELECT id, name, semester, branch, role
          FROM public.profiles
          ORDER BY created_at DESC
          LIMIT 50
        `;
    case "resources":
      return `
        SELECT r.id, r.title, r.category, r.subject, r.semester, r.verified,
               CASE
                 WHEN r.uploaded_by IS NULL THEN 'Past user'
                 ELSE COALESCE(p.name, 'Anonymous')
               END AS uploader_name
        FROM resources r
        LEFT JOIN profiles p ON p.id = r.uploaded_by
        ORDER BY r.created_at DESC
        LIMIT 50
      `;
    case "lost-found":
      return `
        SELECT li.id, li.title, li.description, li.category, li.location,
               li.status, li.reward_offered, li.item_image_url,
               p.name AS name
        FROM lost_items li
        LEFT JOIN profiles p ON li.user_id = p.id
        ORDER BY li.created_at DESC
        LIMIT 50
      `;
    case "feedback":
      return `
        SELECT f.id, f.type, f.subject, f.description, f.priority, f.status,
               p.name AS user_name
        FROM feedback f
        LEFT JOIN profiles p ON p.id = f.user_id
        ORDER BY f.created_at DESC
        LIMIT 50
      `;
    case "audit-log":
      return isAdmin
        ? `
          SELECT
            sal.id, sal.event_type, sal.severity, sal.user_id,
            sal.ip_address, sal.message, sal.created_at,
            p.name AS user_name, u.email AS user_email
          FROM security_audit_log sal
          LEFT JOIN auth.users u ON u.id = sal.user_id
          LEFT JOIN profiles p ON p.id = sal.user_id
          ORDER BY sal.created_at DESC
          LIMIT 200
        `
        : `
          SELECT sal.id, sal.event_type, sal.severity, sal.user_id,
                 sal.created_at, p.name AS user_name
          FROM security_audit_log sal
          LEFT JOIN profiles p ON p.id = sal.user_id
          ORDER BY sal.created_at DESC
          LIMIT 200
        `;
    case "archive":
      return isAdmin
        ? `
          SELECT
            lia.id, lia.user_id, lia.title, lia.description, lia.category,
            lia.location, lia.status, lia.created_at, lia.claimed_at,
            lia.archived_at, lia.archive_reason,
            p.name AS user_name, u.email AS user_email
          FROM lost_items_archive lia
          LEFT JOIN auth.users u ON u.id = lia.user_id
          LEFT JOIN profiles p ON p.id = lia.user_id
          ORDER BY lia.archived_at DESC
          LIMIT 100
        `
        : `
          SELECT lia.id, lia.user_id, lia.title, lia.description, lia.category,
                 lia.location, lia.status, lia.created_at, lia.claimed_at,
                 lia.archived_at, lia.archive_reason,
                 p.name AS user_name
          FROM lost_items_archive lia
          LEFT JOIN profiles p ON p.id = lia.user_id
          ORDER BY lia.archived_at DESC
          LIMIT 100
        `;
  }
}

async function AdminContent({
  searchParams,
}: {
  searchParams: Promise<AdminPageSearchParams>;
}) {
  const requestHeaders = await headers();
  const telemetryRequestId =
    requestHeaders.get("x-telemetry-route") === "admin_dashboard" &&
    isSafeRequestId(requestHeaders.get("x-request-id"))
      ? requestHeaders.get("x-request-id")!
      : undefined;

  const { user } = telemetryRequestId
    ? await getUser(telemetryRequestId, "admin_dashboard")
    : await getUser();

  if (!user) {
    redirect("/auth/login");
  }

  const profile = telemetryRequestId
    ? await getDashboardProfile(user.id, telemetryRequestId, "admin_dashboard")
    : await getDashboardProfile(user.id);

  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    redirect("/dashboard");
  }
  const isAdmin = profile.role === "admin";

  const { tab: requestedTab } = await searchParams;
  const activeTab = isAdminTab(requestedTab) ? requestedTab : "users";
  const adminQuery = (
    text: string,
    label: "admin_dashboard_list" | "admin_dashboard_totals",
  ) =>
    telemetryRequestId
      ? query(text, undefined, {
          requestId: telemetryRequestId,
          route: "admin_dashboard",
          label,
        })
      : query(text);
  let rows;
  let totals;
  if (user.isPreview) {
    rows =
      activeTab === "users"
        ? previewAdminUsers
        : activeTab === "resources"
          ? previewResources.map((resource) => ({
              id: resource.id,
              title: resource.title,
              category: resource.category,
              subject: resource.subject,
              semester: resource.semester,
              verified: resource.verified,
              uploader_name: resource.profile_name,
            }))
          : activeTab === "lost-found"
            ? previewLostItems
            : activeTab === "feedback"
              ? previewFeedback.map((item) => ({
                  ...item,
                  user_name: item.profiles?.name ?? "Sample user",
                }))
              : activeTab === "audit-log"
                ? previewAuditLogs
                : previewArchive;
    totals = {
      total_users: String(previewTotals.totalUsers),
      total_resources: String(previewTotals.totalResources),
      total_lost_items: String(previewTotals.totalLostItems),
      total_feedback: String(previewTotals.totalFeedback),
      pending_feedback: String(previewTotals.pendingFeedback),
      total_assignments: String(previewTotals.totalAssignments),
    };
  } else {
    const [listResult, totalsResult] = await Promise.all([
      adminQuery(getAdminListQuery(activeTab, isAdmin), "admin_dashboard_list"),
      adminQuery(
        `SELECT
           (SELECT COUNT(*) FROM public.profiles)::text AS total_users,
           (SELECT COUNT(*) FROM public.resources)::text AS total_resources,
           (SELECT COUNT(*) FROM public.lost_items)::text AS total_lost_items,
           (SELECT COUNT(*) FROM public.feedback)::text AS total_feedback,
           (SELECT COUNT(*) FROM public.feedback WHERE status = 'open')::text
             AS pending_feedback,
           (SELECT COUNT(*) FROM public.assignments)::text AS total_assignments`,
        "admin_dashboard_totals",
      ),
    ]);
    rows = listResult.rows;
    totals = totalsResult.rows[0];
  }
  const users =
    activeTab === "users"
      ? rows.map((row) => ({
          name: row.name,
          semester: row.semester,
          branch: row.branch,
          role: row.role,
          account_ref: accountReference(row.id),
          ...(isAdmin
            ? {
                user_id: row.id,
                email: row.email,
                roll_number: row.roll_number,
                is_suspended: row.is_suspended,
              }
            : {}),
        }))
      : [];
  const resources = activeTab === "resources" ? rows : [];
  const feedback = activeTab === "feedback" ? rows : [];
  const lostItems = activeTab === "lost-found" ? rows : [];
  const auditLogs =
    activeTab === "audit-log"
      ? rows.map((log) => {
          if (isAdmin) {
            return {
              id: log.id,
              event_type: log.event_type,
              severity: log.severity,
              user_id: log.user_id,
              ip_address: log.ip_address,
              message: log.message,
              created_at: log.created_at,
              user_name: log.user_name,
              user_email: log.user_email,
            };
          }

          const { user_id: userId, ...moderatorLog } = log;
          return {
            id: moderatorLog.id,
            event_type: moderatorLog.event_type,
            severity: moderatorLog.severity,
            created_at: moderatorLog.created_at,
            user_name: moderatorLog.user_name,
            actor_ref: userId ? accountReference(userId) : null,
          };
        })
      : [];
  const archivedItems =
    activeTab === "archive"
      ? rows.map((item) => ({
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
          account_ref: item.user_id
            ? accountReference(item.user_id)
            : null,
          ...(isAdmin ? { user_email: item.user_email } : {}),
        }))
      : [];

  const stats = {
    totalUsers: parseInt(totals?.total_users ?? "0", 10),
    totalResources: parseInt(totals?.total_resources ?? "0", 10),
    totalFeedback: parseInt(totals?.total_feedback ?? "0", 10),
    totalLostItems: parseInt(totals?.total_lost_items ?? "0", 10),
    pendingFeedback: parseInt(totals?.pending_feedback ?? "0", 10),
    totalAssignments: parseInt(totals?.total_assignments ?? "0", 10),
  };

  return (
    <div className="space-y-8">
      <DashboardPageHeader
        title="Admin Dashboard"
        description={
          isAdmin
            ? "Manage platform users, resources, and feedback"
            : "Review resources and feedback; browse the limited user directory"
        }
        titleClassName="text-3xl font-bold md:text-4xl"
        descriptionClassName="mt-1 text-sm text-muted-foreground"
      />

      <AdminStats stats={stats} />

      <AdminTabs value={activeTab}>
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1.5 rounded-lg border border-border/60 p-1.5 sm:h-9 sm:grid-cols-6 sm:gap-0 sm:p-[3px] lg:w-auto lg:inline-grid">
          <TabsTrigger value="users" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Users</TabsTrigger>
          <TabsTrigger value="resources" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Resources</TabsTrigger>
          <TabsTrigger value="lost-found" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Lost & Found</TabsTrigger>
          <TabsTrigger value="feedback" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Feedback</TabsTrigger>
          <TabsTrigger value="audit-log" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Audit Log</TabsTrigger>
          <TabsTrigger value="archive" className="h-9 px-1 text-xs sm:h-auto sm:px-2 sm:text-sm">Archive</TabsTrigger>
        </TabsList>

        {activeTab === "users" && (
          <TabsContent value="users" className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 shrink-0 text-primary" />
              <h3 className="text-base font-semibold tracking-tight sm:text-lg">
                {isAdmin ? "User management" : "User directory"}
              </h3>
            </div>
            <UserManagement
              users={users || []}
              canSearchEmail={isAdmin}
              canEditRoles={isAdmin}
              currentAdminId={isAdmin ? user.id : undefined}
              isPreview={user.isPreview === true}
            />
          </TabsContent>
        )}

        {activeTab === "resources" && (
          <TabsContent value="resources" className="space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-orange-600" />
              <h3 className="text-lg font-bold uppercase tracking-wide">
                Resource Management
              </h3>
            </div>
            <ResourceManagement
              resources={resources || []}
              isPreview={user.isPreview === true}
            />
          </TabsContent>
        )}

        {activeTab === "lost-found" && (
          <TabsContent value="lost-found" className="space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-green-600" />
              <h3 className="text-lg font-bold uppercase tracking-wide">
                Lost & Found Management
              </h3>
            </div>
            <LostFoundManagement
              items={lostItems || []}
              isPreview={user.isPreview === true}
            />
          </TabsContent>
        )}

        {activeTab === "feedback" && (
          <TabsContent value="feedback" className="space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-red-600" />
              <h3 className="text-lg font-bold uppercase tracking-wide">
                Feedback Management
              </h3>
            </div>
            <FeedbackManagement
              feedback={feedback || []}
              isPreview={user.isPreview === true}
            />
          </TabsContent>
        )}

        {activeTab === "audit-log" && (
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
        )}

        {activeTab === "archive" && (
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
        )}
      </AdminTabs>
    </div>
  );
}

export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<AdminPageSearchParams>;
}) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <AdminContent searchParams={searchParams} />
    </Suspense>
  );
}
