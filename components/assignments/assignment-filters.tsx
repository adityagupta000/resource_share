"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { X } from "lucide-react"
import { useTransition } from "react"

const STATUSES = [
  { value: "pending", label: "Pending" },
  { value: "in-progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
]

const PRIORITIES = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
]

export function AssignmentFilters() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const updateFilter = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value) {
      params.set(key, value)
    } else {
      params.delete(key)
    }
    startTransition(() => {
      router.push(`/assignments?${params.toString()}`)
    })
  }

  const clearFilters = () => {
    startTransition(() => {
      router.push("/assignments")
    })
  }

  const hasFilters = searchParams.has("status") || searchParams.has("priority")

  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
        <Select value={searchParams.get("status") || ""} onValueChange={(value) => updateFilter("status", value || null)}>
          <SelectTrigger className="h-10 data-[size=default]:h-10 w-full bg-background sm:w-[140px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((status) => (
              <SelectItem key={status.value} value={status.value}>
                {status.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={searchParams.get("priority") || ""}
          onValueChange={(value) => updateFilter("priority", value || null)}
        >
          <SelectTrigger className="h-10 data-[size=default]:h-10 w-full bg-background sm:w-[130px]">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            {PRIORITIES.map((priority) => (
              <SelectItem key={priority.value} value={priority.value}>
                {priority.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {hasFilters && (
        <Button variant="ghost" onClick={clearFilters} className="h-10 gap-2" disabled={isPending}>
          <X className="h-4 w-4" />
          Clear filters
        </Button>
      )}
    </div>
  )
}
