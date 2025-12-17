import { Card, CardContent } from "@/components/ui/card"
import { CheckCircle, Clock, AlertTriangle, ListTodo } from "lucide-react"

interface AssignmentStatsProps {
  stats: {
    total: number
    pending: number
    inProgress: number
    completed: number
    overdue: number
  }
}

export function AssignmentStats({ stats }: AssignmentStatsProps) {
  const cards = [
    {
      label: "Total",
      value: stats.total,
      icon: ListTodo,
      color: "bg-primary/10 text-primary",
    },
    {
      label: "Pending",
      value: stats.pending,
      icon: Clock,
      color: "bg-chart-4/10 text-chart-4",
    },
    {
      label: "In Progress",
      value: stats.inProgress,
      icon: Clock,
      color: "bg-chart-2/10 text-chart-2",
    },
    {
      label: "Completed",
      value: stats.completed,
      icon: CheckCircle,
      color: "bg-chart-1/10 text-chart-1",
    },
    {
      label: "Overdue",
      value: stats.overdue,
      icon: AlertTriangle,
      color: "bg-destructive/10 text-destructive",
    },
  ]

  return (
    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-5">
      {cards.map((card) => (
        <Card key={card.label} className="border-border/50 bg-card/50">
          <CardContent className="flex items-center gap-3 p-4">
            <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${card.color}`}>
              <card.icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{card.value}</p>
              <p className="text-xs text-muted-foreground">{card.label}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
