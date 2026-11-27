import { getUser } from "@/lib/auth/server";
import { query as dbQuery } from "@/lib/database/client";
import { AssignmentList } from "@/components/assignments/assignment-list";
import { AssignmentFilters } from "@/components/assignments/assignment-filters";
import { AssignmentStats } from "@/components/assignments/assignment-stats";
import { AssignmentsSkeleton } from "@/components/skeletons/assignments-skeleton";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

async function AssignmentsContent({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; priority?: string }>;
}) {
  const params = await searchParams;
  const { user } = await getUser();

  if (!user) return null;

  // Build SQL query with filters
  let sql = "SELECT * FROM assignments WHERE user_id = $1";
  const queryParams: unknown[] = [user.id];
  let paramIndex = 2;

  if (params.status) {
    sql += ` AND status = $${paramIndex}`;
    queryParams.push(params.status);
    paramIndex++;
  }
  if (params.priority) {
    sql += ` AND priority = $${paramIndex}`;
    queryParams.push(params.priority);
    paramIndex++;
  }

  sql += " ORDER BY due_date ASC";

  const result = await dbQuery(sql, queryParams);
  const assignments = result.rows;

  const stats = {
    total: assignments.length,
    pending: assignments.filter((a) => a.status === "pending").length,
    inProgress: assignments.filter((a) => a.status === "in-progress").length,
    completed: assignments.filter((a) => a.status === "completed").length,
    overdue: assignments.filter(
      (a) => a.status !== "completed" && new Date(a.due_date) < new Date()
    ).length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Assignments</h1>
          <p className="text-muted-foreground">
            Track your deadlines and stay on top of your work.
          </p>
        </div>
        <Button asChild>
          <Link href="/assignments/create">
            <Plus className="mr-2 h-4 w-4" />
            Add Assignment
          </Link>
        </Button>
      </div>

      <AssignmentStats stats={stats} />
      <AssignmentFilters />
      <AssignmentList assignments={assignments || []} />
    </div>
  );
}

export default function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; priority?: string }>;
}) {
  return (
    <Suspense fallback={<AssignmentsSkeleton />}>
      <AssignmentsContent searchParams={searchParams} />
    </Suspense>
  );
}
