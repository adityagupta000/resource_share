import { query } from "@/lib/database/client";
import { ResourceList } from "@/components/resources/resource-list";
import { ResourceFilters } from "@/components/resources/resource-filters";
import { Button } from "@/components/ui/button";
import { Plus, CheckCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export const dynamic = "force-dynamic";

export default async function ResourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    semester?: string;
    branch?: string;
    search?: string;
    uploaded?: string; // Add this
  }>;
}) {
  const params = await searchParams;

  // Build dynamic query
  let sqlQuery = `
    SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester as profile_semester,
      p.branch as profile_branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE 1=1
  `;
  const queryParams: any[] = [];
  let paramIndex = 1;

  if (params.category) {
    sqlQuery += ` AND r.category = $${paramIndex}`;
    queryParams.push(params.category);
    paramIndex++;
  }

  if (params.semester) {
    sqlQuery += ` AND r.semester = $${paramIndex}`;
    queryParams.push(parseInt(params.semester));
    paramIndex++;
  }

  if (params.branch) {
    sqlQuery += ` AND r.branch = $${paramIndex}`;
    queryParams.push(params.branch);
    paramIndex++;
  }

  if (params.search) {
    sqlQuery += ` AND (r.title ILIKE $${paramIndex} OR r.description ILIKE $${paramIndex} OR r.subject ILIKE $${paramIndex})`;
    queryParams.push(`%${params.search}%`);
    paramIndex++;
  }

  sqlQuery += ` ORDER BY r.created_at DESC LIMIT 100`;

  const result = await query(sqlQuery, queryParams);
  const resources = result.rows;

  return (
    <div className="space-y-6">
      {/* Success message */}
      {params.uploaded === "true" && (
        <div className="rounded-lg bg-green-500/10 p-4 border border-green-500/20 flex items-center gap-3">
          <CheckCircle className="h-5 w-5 text-green-600" />
          <p className="text-sm text-green-600 dark:text-green-400">
            Resource uploaded successfully!
          </p>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Resources</h1>
          <p className="text-muted-foreground">
            Browse and download study materials shared by your peers.
          </p>
        </div>
        <Button asChild>
          <Link href="/resources/upload">
            <Plus className="mr-2 h-4 w-4" />
            Upload Resource
          </Link>
        </Button>
      </div>

      {/* Filters */}
      <ResourceFilters />

      <Suspense fallback={<ResourcesSkeleton />}>
        <ResourceList resources={resources || []} />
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
