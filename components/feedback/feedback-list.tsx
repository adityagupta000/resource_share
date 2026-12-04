"use client"

import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { AlertCircle, Clock, LightbulbIcon, XCircle } from "lucide-react"
import type { Feedback } from "@/lib/types"
import { formatDistanceToNow } from "date-fns"
import Link from "next/link"

interface FeedbackListProps {
  feedback: Feedback[]
  isAdmin: boolean
  currentPage: number
  totalPages: number
  pageSize: number
  totalCount: number
  baseSearchParams: string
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

export function FeedbackList({
  feedback,
  isAdmin,
  currentPage,
  totalPages,
  pageSize,
  totalCount,
  baseSearchParams,
}: FeedbackListProps) {
  const getPageHref = (page: number) => {
    const params = new URLSearchParams(baseSearchParams)
    params.set("page", String(page))
    return `/feedback?${params.toString()}`
  }

  if (feedback.length === 0) {
    return (
      <Card className="border-2 p-12 text-center">
        <p className="text-muted-foreground">No feedback found.</p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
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
              </div>
            </Card>
          )
        })}
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Showing {(currentPage - 1) * pageSize + 1} to{" "}
          {Math.min(currentPage * pageSize, totalCount)} of {totalCount} feedback entries
        </p>
        {totalPages > 1 && (
          <nav aria-label="Feedback pagination" className="flex gap-2">
            <Link
              aria-label="First page"
              aria-disabled={currentPage === 1}
              tabIndex={currentPage === 1 ? -1 : undefined}
              className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
              href={getPageHref(1)}
            >
              First
            </Link>
            <Link
              aria-label="Previous page"
              aria-disabled={currentPage === 1}
              tabIndex={currentPage === 1 ? -1 : undefined}
              className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
              href={getPageHref(Math.max(1, currentPage - 1))}
            >
              Previous
            </Link>
            <span className="self-center text-sm text-muted-foreground">
              Page {currentPage} of {totalPages}
            </span>
            <Link
              aria-label="Next page"
              aria-disabled={currentPage === totalPages}
              tabIndex={currentPage === totalPages ? -1 : undefined}
              className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
              href={getPageHref(Math.min(totalPages, currentPage + 1))}
            >
              Next
            </Link>
            <Link
              aria-label="Last page"
              aria-disabled={currentPage === totalPages}
              tabIndex={currentPage === totalPages ? -1 : undefined}
              className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
              href={getPageHref(totalPages)}
            >
              Last
            </Link>
          </nav>
        )}
      </div>
    </div>
  )
}
