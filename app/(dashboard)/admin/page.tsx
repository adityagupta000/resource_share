import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import type { QueryResultRow } from "pg";
import { headers } from "next/headers";
import {
  getAdminListQuery, accountReference, adminBoundaryQuery, adminListQuery, adminPageSize,
  adminSearch, encodeAdminCursor, parseAdminCursor,
} from "@/lib/admin-pagination";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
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
import { Suspense, type ComponentProps } from "react";
import { isAdminTab } from "@/lib/admin-tabs";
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
  cursor?: string | string[];
  q?: string | string[];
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

  const { tab: requestedTab, cursor: requestedCursor, q } = await searchParams;
  const activeTab = isAdminTab(requestedTab) ? requestedTab : "users";
  const adminQuery = (
    text: string,
    label: "admin_dashboard_list" | "admin_dashboard_totals",
    values?: (string | number | null)[],
  ) =>
    telemetryRequestId
      ? query(text, values, {
          requestId: telemetryRequestId,
          route: "admin_dashboard",
          label,
        })
      : query(text, values);
  const search = user.isPreview ? "" : adminSearch(q);
  let cursor = user.isPreview ? null : parseAdminCursor(requestedCursor, activeTab, isAdmin);
  if (cursor && activeTab === "users" && !isAdmin) {
    const boundary = adminBoundaryQuery(cursor, search);
    const resolved = await adminQuery(boundary.text, "admin_dashboard_list", boundary.values);
    cursor = resolved.rows.length === 1 ? { ...cursor, id: resolved.rows[0].id } : null;
  }
  let rows: QueryResultRow[];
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
    const listing = adminListQuery(getAdminListQuery(activeTab, isAdmin), activeTab, isAdmin, search, cursor);
    const [listResult, totalsResult] = await Promise.all([
      adminQuery(listing.text, "admin_dashboard_list", listing.values),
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
  if (user.isPreview) {
    rows = [...rows].sort((a, b) => {
      const aTime = a[activeTab === "archive" ? "archived_at" : "created_at"] ?? null;
      const bTime = b[activeTab === "archive" ? "archived_at" : "created_at"] ?? null;
      if (aTime === null && bTime !== null) return -1;
      if (bTime === null && aTime !== null) return 1;
      return String(bTime ?? "").localeCompare(String(aTime ?? "")) || b.id.localeCompare(a.id);
    });
  }
  const pageSize = adminPageSize(activeTab);
  const hasMore = rows.length > pageSize;
  rows = rows.slice(0, pageSize);
  if (cursor?.direction === "previous") rows.reverse();
  const pageCursor = (direction: "next" | "previous") => {
    const row = direction === "next" ? rows[rows.length - 1] : rows[0];
    if (!row || user.isPreview) return null;
    return encodeAdminCursor({
      tab: activeTab, direction, timestamp: row.cursor_time ?? null,
      id: activeTab === "users" && !isAdmin ? accountReference(row.id) : row.id,
    });
  };
  const previousCursor = rows.length && (cursor?.direction === "next" || (cursor?.direction === "previous" && hasMore))
    ? pageCursor("previous") : null;
  const nextCursor = rows.length && (cursor?.direction === "previous" || hasMore)
    ? pageCursor("next") : null;
  rows = rows.map((row) => {
    const clean = { ...row };
    delete clean.cursor_time;
    return clean;
  });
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
  const resources = (activeTab === "resources" ? rows : []) as ComponentProps<typeof ResourceManagement>["resources"];
  const feedback = (activeTab === "feedback" ? rows : []) as ComponentProps<typeof FeedbackManagement>["feedback"];
  const lostItems = (activeTab === "lost-found" ? rows : []) as ComponentProps<typeof LostFoundManagement>["items"];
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
              search={search}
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
              search={search}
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
              search={search}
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
              search={search}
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
              search={search}
              logs={auditLogs || []}
              showSensitiveDetails={isAdmin}
              isPreview={user.isPreview === true}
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
              search={search}
              items={archivedItems || []}
              showSensitiveDetails={isAdmin}
              isPreview={user.isPreview === true}
            />
          </TabsContent>
        )}
      </AdminTabs>
      <AdminListPagination
        tab={activeTab}
        search={search}
        previous={previousCursor}
        next={nextCursor}
        empty={rows.length === 0}
      />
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
