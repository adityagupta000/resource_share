import { Card, CardContent } from "@/components/ui/card"
import { FileText, CheckSquare, TrendingUp, Award } from "lucide-react"

interface StatsCardsProps {
  stats: {
    totalResources: number
    pendingAssignments: number
    completedAssignments: number
  }
}

export function StatsCards({ stats }: StatsCardsProps) {
  const cards = [
    {
      title: "Resources Shared",
      value: stats.totalResources,
      description: "Study materials uploaded",
      icon: FileText,
      trend: "+12%",
    },
    {
      title: "Pending Tasks",
      value: stats.pendingAssignments,
      description: "Assignments due",
      icon: CheckSquare,
      trend: `${stats.completedAssignments} done`,
    },
    {
      title: "Completion Rate",
      value:
        stats.completedAssignments + stats.pendingAssignments > 0
          ? Math.round((stats.completedAssignments / (stats.completedAssignments + stats.pendingAssignments)) * 100)
          : 0,
      suffix: "%",
      description: "This semester",
      icon: TrendingUp,
      trend: "On track",
    },
    {
      title: "Total Completed",
      value: stats.completedAssignments,
      description: "Tasks finished",
      icon: Award,
      trend: "Keep it up",
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.title} className="transition-shadow hover:shadow-md">
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                <card.icon className="h-5 w-5 text-primary" />
              </div>
              <span className="text-xs font-medium text-primary">{card.trend}</span>
            </div>
            <div className="mt-4">
              <p className="text-2xl font-bold">
                {card.value}
                {card.suffix}
              </p>
              <p className="text-sm font-medium text-muted-foreground">{card.title}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
