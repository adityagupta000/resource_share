import type { Metadata } from "next";
import { headers } from "next/headers";
import { performance } from "node:perf_hooks";
import { query, type QueryTelemetryContext } from "@/lib/database/client";
import { ResourceList } from "@/components/resources/resource-list";
import { ResourceFilters } from "@/components/resources/resource-filters";
import { Button } from "@/components/ui/button";
import { Plus, CheckCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { escapeLikePattern } from "@/lib/sanitize";
import { isSafeRequestId, logger } from "@/lib/logger";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import { getUser } from "@/lib/auth/server";
import { redirect } from "next/navigation";
import { previewResources } from "@/lib/preview/fixtures";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Resources | CampusConnect",
  description: "Browse and download study materials shared by your peers.",
};

export default async function ResourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    semester?: string;
    branch?: string;
    search?: string;
    uploaded?: string; // Add this
    page?: string;
    pageSize?: string;
  }>;
}) {
  const requestHeaders = await headers();
  const requestId = requestHeaders.get("x-request-id");
  const telemetryRequestId =
    requestHeaders.get("x-telemetry-route") === "resource_search" &&
    isSafeRequestId(requestId)
      ? requestId
      : undefined;
  const startedAt = performance.now();
  const params = await searchParams;
  const { user } = await getUser();
  if (!user) redirect("/auth/login");
  const telemetry: QueryTelemetryContext | undefined = telemetryRequestId
    ? {
        requestId: telemetryRequestId,
        route: "resource_search",
        label: "resource_search_count",
      }
    : undefined;

  const filters: string[] = [];
  const filterParams: unknown[] = [];

  if (params.category) {
    filters.push(`r.category = $${filterParams.length + 1}`);
    filterParams.push(params.category);
  }

  if (params.semester && /^[1-8]$/.test(params.semester)) {
    filters.push(`r.semester = $${filterParams.length + 1}`);
    filterParams.push(Number(params.semester));
  }

  if (params.branch) {
    filters.push(`r.branch = $${filterParams.length + 1}`);
    filterParams.push(params.branch);
  }

  if (params.search) {
    filters.push(
      `(r.title ILIKE $${filterParams.length + 1} ESCAPE chr(92) OR r.description ILIKE $${filterParams.length + 1} ESCAPE chr(92) OR r.subject ILIKE $${filterParams.length + 1} ESCAPE chr(92))`,
    );
    filterParams.push(`%${escapeLikePattern(params.search)}%`);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const requestedPage = Number(params.page);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const requestedPageSize = Number(params.pageSize);
  const pageSizeValue =
    Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
      ? Math.min(requestedPageSize, 50)
      : 12;
  let totalCount: number;
  let currentPage: number;
  let pageSize: number;
  let resources: typeof previewResources;
  if (user.isPreview) {
    const filteredResources = previewResources
      .filter((resource) => !params.category || resource.category === params.category)
      .filter((resource) => !params.semester || resource.semester === Number(params.semester))
      .filter((resource) => !params.branch || resource.branch === params.branch)
      .filter((resource) => {
        const search = params.search?.toLocaleLowerCase();
        return (
          !search ||
          resource.title.toLocaleLowerCase().includes(search) ||
          resource.description?.toLocaleLowerCase().includes(search) ||
          resource.subject.toLocaleLowerCase().includes(search)
        );
      });
    totalCount = filteredResources.length;
    pageSize = pageSizeValue;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    currentPage = Math.min(page, totalPages);
    resources = filteredResources.slice(
      (currentPage - 1) * pageSize,
      currentPage * pageSize,
    );
  } else {
    const countQuery = `SELECT COUNT(*) AS count FROM resources r ${whereClause}`;
    const countResult = telemetry
      ? await query(countQuery, filterParams, telemetry)
      : await query(countQuery, filterParams);
    totalCount = Number(countResult.rows[0]?.count || 0);
    pageSize = pageSizeValue;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    currentPage = Math.min(page, totalPages);
    const pageParams = [
      ...filterParams,
      pageSize,
      (currentPage - 1) * pageSize,
    ];
  const resultQuery = `SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester as profile_semester,
      p.branch as profile_branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    ${whereClause}
    ORDER BY r.created_at DESC, r.id ASC
    LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`;
    const resultTelemetry = telemetry
      ? { ...telemetry, label: "resource_search_results" as const }
      : undefined;
    const result = resultTelemetry
      ? await query(resultQuery, pageParams, resultTelemetry)
      : await query(resultQuery, pageParams);
    resources = result.rows;
  }

  if (telemetry) {
    logger.info("performance.resource_search.page_data_complete", {
      requestId: telemetry.requestId,
      route: "resource_search",
      serverElapsedMs: Number((performance.now() - startedAt).toFixed(3)),
      queryCount: 2,
    });
  }

  return (
    <div className="space-y-6">
      {/* Success message */}
      {!user.isPreview && params.uploaded === "true" && (
        <div className="rounded-lg bg-green-500/10 p-4 border border-green-500/20 flex items-center gap-3">
          <CheckCircle className="h-5 w-5 text-green-600" />
          <p className="text-sm text-green-600 dark:text-green-400">
            Resource uploaded successfully!
          </p>
        </div>
      )}

      {/* Header */}
      <DashboardPageHeader
        title="Resources"
        description="Browse and download study materials shared by your peers."
        actions={
          <Button asChild>
            <Link href="/resources/upload">
              <Plus className="mr-2 h-4 w-4" />
              Upload Resource
            </Link>
          </Button>
        }
      />

      {/* Filters */}
      <ResourceFilters />

      <Suspense fallback={<ResourcesSkeleton />}>
        <ResourceList
          resources={resources || []}
          currentPage={currentPage}
          pageSize={pageSize}
          totalCount={totalCount}
        />
      </Suspense>
    </div>
  );
}

function ResourcesSkeleton() {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-64 rounded-lg" />
      ))}
    </div>
  );
}
