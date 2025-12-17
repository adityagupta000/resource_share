import { createClient } from "@/lib/supabase/server"
import { AssignmentList } from "@/components/assignments/assignment-list"
import { AssignmentFilters } from "@/components/assignments/assignment-filters"
import { AssignmentStats } from "@/components/assignments/assignment-stats"
import { Button } from "@/components/ui/button"
import { Plus } from "lucide-react"
import Link from "next/link"

export default async function AssignmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; priority?: string }>
}) {
  const params = await searchParams
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Build query with filters
  let query = supabase.from("assignments").select("*").eq("user_id", user?.id).order("due_date", { ascending: true })

  if (params.status) {
    query = query.eq("status", params.status)
  }
  if (params.priority) {
    query = query.eq("priority", params.priority)
  }

  const { data: assignments } = await query

  // Calculate stats
  const stats = {
    total: assignments?.length || 0,
    pending: assignments?.filter((a) => a.status === "pending").length || 0,
    inProgress: assignments?.filter((a) => a.status === "in-progress").length || 0,
    completed: assignments?.filter((a) => a.status === "completed").length || 0,
    overdue: assignments?.filter((a) => a.status !== "completed" && new Date(a.due_date) < new Date()).length || 0,
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Assignments</h1>
          <p className="text-muted-foreground">Track your deadlines and stay on top of your work.</p>
        </div>
        <Button asChild>
          <Link href="/assignments/create">
            <Plus className="mr-2 h-4 w-4" />
            Add Assignment
          </Link>
        </Button>
      </div>

      {/* Stats */}
      <AssignmentStats stats={stats} />

      {/* Filters */}
      <AssignmentFilters />

      {/* Assignment List */}
      <AssignmentList assignments={assignments || []} />
    </div>
  )
}
