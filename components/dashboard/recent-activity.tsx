import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { FileText, CheckSquare, Clock } from "lucide-react"
import type { Resource, Assignment } from "@/lib/types"
import { formatDistanceToNow } from "date-fns"

interface RecentActivityProps {
  resources: Resource[]
  assignments: Assignment[]
}

export function RecentActivity({ resources, assignments }: RecentActivityProps) {
  const activities = [
    ...resources.slice(0, 3).map((r) => ({
      id: r.id,
      type: "resource" as const,
      title: r.title,
      subtitle: `${r.category} - ${r.subject} (Sem ${r.semester})`,
      time: r.created_at,
      icon: FileText,
    })),
    ...assignments.slice(0, 3).map((a) => ({
      id: a.id,
      type: "assignment" as const,
      title: a.title,
      subtitle: `Due: ${new Date(a.due_date).toLocaleDateString()}`,
      time: a.created_at,
      icon: CheckSquare,
    })),
  ]
    .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
    .slice(0, 6)

  return (
    <Card className="border-2 border-primary/80 bg-card">
      <CardHeader>
        <CardTitle className="text-lg font-bold uppercase tracking-wide">Recent Activity</CardTitle>
      </CardHeader>
      <CardContent>
        {activities.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground py-8 font-mono">
            No recent activity. Start by adding resources or assignments!
          </p>
        ) : (
          <div className="space-y-3">
            {activities.map((activity) => (
              <div key={activity.id} className="flex items-start gap-3 border-l-2 border-primary/50 pl-3 py-1">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-primary bg-black">
                  <activity.icon className="h-4 w-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm font-semibold">{activity.title}</p>
                  <p className="truncate text-xs font-mono text-muted-foreground">{activity.subtitle}</p>
                </div>
                <div className="flex items-center gap-1 text-xs font-mono text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  {formatDistanceToNow(new Date(activity.time), { addSuffix: true })}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
