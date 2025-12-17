import { Card } from "@/components/ui/card"
import { Users, FileText, MessageSquare, CheckSquare } from "lucide-react"

interface AdminStatsProps {
  stats: {
    totalUsers: number
    totalResources: number
    totalFeedback: number
    pendingFeedback: number
    totalAssignments: number
  }
}

export function AdminStats({ stats }: AdminStatsProps) {
  const cards = [
    {
      title: "Total Users",
      value: stats.totalUsers,
      icon: Users,
    },
    {
      title: "Total Resources",
      value: stats.totalResources,
      icon: FileText,
    },
    {
      title: "Pending Feedback",
      value: stats.pendingFeedback,
      icon: MessageSquare,
    },
    {
      title: "Total Assignments",
      value: stats.totalAssignments,
      icon: CheckSquare,
    },
  ]

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.title} className="border-2 p-6">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium text-muted-foreground">{card.title}</p>
              <p className="text-3xl font-bold text-primary">{card.value}</p>
            </div>
            <card.icon className="h-10 w-10 text-primary/30" />
          </div>
        </Card>
      ))}
    </div>
  )
}
