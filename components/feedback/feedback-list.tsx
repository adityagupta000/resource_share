"use client"

import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AlertCircle, Clock, LightbulbIcon, XCircle } from "lucide-react"
import type { Feedback } from "@/lib/types"
import { formatDistanceToNow } from "date-fns"

interface FeedbackListProps {
  feedback: Feedback[]
  isAdmin: boolean
}

const typeIcons = {
  bug: AlertCircle,
  feature: LightbulbIcon,
  report: XCircle,
  other: Clock,
}

const statusColors = {
  open: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
  "in-progress": "bg-blue-500/10 text-blue-600 border-blue-500/20",
  resolved: "bg-green-500/10 text-green-600 border-green-500/20",
  closed: "bg-gray-500/10 text-gray-600 border-gray-500/20",
}

const priorityColors = {
  low: "bg-gray-500/10 text-gray-600 border-gray-500/20",
  medium: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
  high: "bg-orange-500/10 text-orange-600 border-orange-500/20",
  critical: "bg-red-500/10 text-red-600 border-red-500/20",
}

export function FeedbackList({ feedback, isAdmin }: FeedbackListProps) {
  if (feedback.length === 0) {
    return (
      <Card className="border-2 p-12 text-center">
        <p className="text-muted-foreground">No feedback found.</p>
      </Card>
    )
  }

  return (
    <div className="grid gap-4">
      {feedback.map((item) => {
        const Icon = typeIcons[item.type]
        return (
          <Card key={item.id} className="border-2 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex-1 space-y-3">
                <div className="flex flex-wrap items-start gap-2">
                  <Icon className="mt-0.5 h-5 w-5 text-primary" />
                  <h3 className="flex-1 text-base font-semibold sm:text-lg">{item.subject}</h3>
                </div>

                <p className="text-sm text-muted-foreground line-clamp-2">{item.description}</p>

                <div className="flex flex-wrap gap-2">
                  <Badge className={statusColors[item.status]}>{item.status}</Badge>
                  <Badge className={priorityColors[item.priority]}>{item.priority}</Badge>
                  <Badge variant="outline">{item.type}</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  {isAdmin && item.profiles && <span>By: {item.profiles.name}</span>}
                  <span>{formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}</span>
                </div>
              </div>

              {isAdmin && (
                <Button variant="outline" size="sm" className="w-full sm:w-auto bg-transparent">
                  Manage
                </Button>
              )}
            </div>
          </Card>
        )
      })}
    </div>
  )
}
