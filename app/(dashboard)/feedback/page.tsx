import { getUser } from "@/lib/auth/server";
import { query as dbQuery } from "@/lib/database/client";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { FeedbackList } from "@/components/feedback/feedback-list";
import { FeedbackFilters } from "@/components/feedback/feedback-filters";
import { FeedbackSkeleton } from "@/components/skeletons/feedback-skeleton";
import { Suspense } from "react";

async function FeedbackContent({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  const params = await searchParams;

  const { user } = await getUser();

  // Get user profile to check if admin
  const profileResult = await dbQuery(
    `SELECT * FROM profiles WHERE id = $1`,
    [user?.id]
  );

  const profile = profileResult.rows[0];

  const isAdmin = profile?.role === "admin" || profile?.role === "moderator";

  let sqlQuery: string;
  const queryParams: unknown[] = [];

  if (isAdmin) {
    sqlQuery = `
      SELECT
        f.*,
        p.name,
        p.email
      FROM feedback f
      LEFT JOIN profiles p ON f.user_id = p.id
      WHERE 1=1
    `;
  } else {
    sqlQuery = `
      SELECT
        f.id,
        f.user_id,
        f.type,
        f.subject,
        f.description,
        f.priority,
        f.status,
        f.resource_id,
        f.screenshot_url,
        f.created_at,
        f.updated_at,
        f.resolved_at,
        p.name,
        p.email
      FROM feedback f
      LEFT JOIN profiles p ON f.user_id = p.id
      WHERE f.user_id = $1
    `;
    queryParams.push(user?.id);
  }

  if (params.type) {
    sqlQuery += ` AND f.type = $${queryParams.length + 1}`;
    queryParams.push(params.type);
  }

  if (params.status) {
    sqlQuery += ` AND f.status = $${queryParams.length + 1}`;
    queryParams.push(params.status);
  }

  sqlQuery += ` ORDER BY f.created_at DESC`;

  const feedbackResult = await dbQuery(sqlQuery, queryParams);
  const feedback = feedbackResult.rows;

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

      <FeedbackList feedback={feedback || []} isAdmin={isAdmin} />
    </div>
  );
}

export default function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  return (
    <Suspense fallback={<FeedbackSkeleton />}>
      <FeedbackContent searchParams={searchParams} />
    </Suspense>
  );
}
