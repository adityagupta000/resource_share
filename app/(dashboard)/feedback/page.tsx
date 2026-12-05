import { getUser } from "@/lib/auth/server";
import { query as dbQuery } from "@/lib/database/client";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { FeedbackList } from "@/components/feedback/feedback-list";
import { FeedbackFilters } from "@/components/feedback/feedback-filters";
import { FeedbackSkeleton } from "@/components/skeletons/feedback-skeleton";
import { Suspense } from "react";
import { redirect } from "next/navigation";

const FEEDBACK_PAGE_SIZE = 20;

interface FeedbackPageSearchParams {
  type?: string | string[];
  status?: string | string[];
  page?: string | string[];
}

async function FeedbackContent({
  searchParams,
}: {
  searchParams: Promise<FeedbackPageSearchParams>;
}) {
  const params = await searchParams;

  const { user } = await getUser();
  if (!user) {
    redirect("/auth/login");
  }

  // Get user profile to check if admin
  const profileResult = await dbQuery(
    `SELECT role FROM profiles WHERE id = $1`,
    [user.id]
  );

  const profile = profileResult.rows[0];

  const isAdmin = profile?.role === "admin" || profile?.role === "moderator";

  const queryParams: unknown[] = [];
  const filters: string[] = [];

  if (!isAdmin) {
    queryParams.push(user.id);
    filters.push(`f.user_id = $${queryParams.length}`);
  }

  const type = Array.isArray(params.type) ? params.type[0] : params.type;
  if (type) {
    queryParams.push(type);
    filters.push(`f.type = $${queryParams.length}`);
  }

  const status = Array.isArray(params.status)
    ? params.status[0]
    : params.status;
  if (status) {
    queryParams.push(status);
    filters.push(`f.status = $${queryParams.length}`);
  }

  const requestedPageValue =
    typeof params.page === "string" ? Number(params.page) : 1;
  const requestedPage =
    Number.isSafeInteger(requestedPageValue) && requestedPageValue > 0
      ? requestedPageValue
      : 1;
  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const countResult = await dbQuery(
    `SELECT COUNT(*)::text AS total_count
     FROM feedback f
     ${whereClause}`,
    queryParams,
  );
  const totalCount = Number(countResult.rows[0]?.total_count ?? 0);
  const totalPages = Math.max(
    1,
    Math.ceil(totalCount / FEEDBACK_PAGE_SIZE),
  );
  const currentPage = Math.min(requestedPage, totalPages);
  const pageParams = [
    ...queryParams,
    FEEDBACK_PAGE_SIZE,
    (currentPage - 1) * FEEDBACK_PAGE_SIZE,
  ];
  const projection = isAdmin
    ? "f.*, p.name"
    : `f.id, f.user_id, f.type, f.subject, f.description, f.priority,
       f.status, f.resource_id, f.screenshot_url, f.created_at,
       f.updated_at, f.resolved_at, p.name`;
  const feedbackResult = await dbQuery(
    `SELECT ${projection}
     FROM feedback f
     LEFT JOIN profiles p ON p.id = f.user_id
     ${whereClause}
     ORDER BY f.created_at DESC, f.id ASC
     LIMIT $${queryParams.length + 1}
     OFFSET $${queryParams.length + 2}`,
    pageParams,
  );
  const feedback = feedbackResult.rows;
  const paginationParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "page" || value === undefined) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      paginationParams.append(key, entry);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Feedback & Reports</h1>
          <p className="text-muted-foreground">
            {isAdmin
              ? "Manage user feedback and reports."
              : "Submit feedback or report issues."}
          </p>
        </div>
        <Button asChild>
          <Link href="/feedback/create">
            <Plus className="mr-2 h-4 w-4" />
            Submit Feedback
          </Link>
        </Button>
      </div>

      <FeedbackFilters />

      <FeedbackList
        feedback={feedback}
        isAdmin={isAdmin}
        currentPage={currentPage}
        totalPages={totalPages}
        pageSize={FEEDBACK_PAGE_SIZE}
        totalCount={totalCount}
        baseSearchParams={paginationParams.toString()}
      />
    </div>
  );
}

export default function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<FeedbackPageSearchParams>;
}) {
  return (
    <Suspense fallback={<FeedbackSkeleton />}>
      <FeedbackContent searchParams={searchParams} />
    </Suspense>
  );
}
