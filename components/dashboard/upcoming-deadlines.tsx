import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { AlertCircle, Clock } from "lucide-react"
import type { Assignment } from "@/lib/types"
import { differenceInDays, format } from "date-fns"

interface UpcomingDeadlinesProps {
  assignments: Assignment[]
}

export function UpcomingDeadlines({ assignments }: UpcomingDeadlinesProps) {
  const upcoming = assignments
    .filter((a) => a.status !== "completed")
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
    .slice(0, 5)

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "high":
        return "bg-destructive/10 text-destructive border-destructive/20"
      case "medium":
        return "bg-chart-4/10 text-chart-4 border-chart-4/20"
      default:
        return "bg-muted text-muted-foreground border-muted"
    }
  }

  const getDaysRemaining = (dueDate: string) => {
    const days = differenceInDays(new Date(dueDate), new Date())
    if (days < 0) return "Overdue"
    if (days === 0) return "Due today"
    if (days === 1) return "Due tomorrow"
    return `${days} days left`
  }

  return (
    <Card className="border-border/50 bg-card/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <AlertCircle className="h-5 w-5 text-primary" />
          Upcoming Deadlines
        </CardTitle>
      </CardHeader>
      <CardContent>
        {upcoming.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground py-8">No upcoming deadlines. Great job!</p>
        ) : (
          <div className="space-y-3">
            {upcoming.map((assignment) => (
              <div
                key={assignment.id}
                className="flex items-center justify-between rounded-lg border border-border/50 bg-background/50 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{assignment.title}</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {format(new Date(assignment.due_date), "MMM d, yyyy")}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge variant="outline" className={getPriorityColor(assignment.priority)}>
                    {assignment.priority}
                  </Badge>
                  <span className="text-xs text-muted-foreground">{getDaysRemaining(assignment.due_date)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
