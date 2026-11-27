"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search, X } from "lucide-react"
import { useState, useTransition } from "react"

const CATEGORIES = [
  { value: "notes", label: "Notes" },
  { value: "pyq", label: "Previous Year Papers" },
  { value: "assignment", label: "Assignments" },
  { value: "books", label: "Books" },
]

const BRANCHES = ["CSE", "ECE", "EEE", "ME", "CE", "IT", "AI/ML", "Data Science"]
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

export function ResourceFilters() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const [search, setSearch] = useState(searchParams.get("search") || "")

  const updateFilter = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value) {
      params.set(key, value)
    } else {
      params.delete(key)
    }
    params.delete("page")
    startTransition(() => {
      router.push(`/resources?${params.toString()}`)
    })
  }

  const handleSearch = () => {
    updateFilter("search", search || null)
  }

  const clearFilters = () => {
    setSearch("")
    startTransition(() => {
      router.push("/resources")
    })
  }

  const hasFilters =
    searchParams.has("category") ||
    searchParams.has("semester") ||
    searchParams.has("branch") ||
    searchParams.has("search")

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border/50 bg-card/50 p-4">
      <div className="flex flex-1 gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search resources..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSearch()}
            className="pl-9 bg-background"
          />
        </div>
        <Button onClick={handleSearch} disabled={isPending}>
          Search
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <Select
          value={searchParams.get("category") || ""}
          onValueChange={(value) => updateFilter("category", value || null)}
        >
          <SelectTrigger className="w-[150px] bg-background">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((cat) => (
              <SelectItem key={cat.value} value={cat.value}>
                {cat.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={searchParams.get("semester") || ""}
          onValueChange={(value) => updateFilter("semester", value || null)}
        >
          <SelectTrigger className="w-[130px] bg-background">
            <SelectValue placeholder="Semester" />
          </SelectTrigger>
          <SelectContent>
            {SEMESTERS.map((sem) => (
              <SelectItem key={sem} value={sem.toString()}>
                Semester {sem}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={searchParams.get("branch") || ""}
          onValueChange={(value) => updateFilter("branch", value || null)}
        >
          <SelectTrigger className="w-[130px] bg-background">
            <SelectValue placeholder="Branch" />
          </SelectTrigger>
          <SelectContent>
            {BRANCHES.map((branch) => (
              <SelectItem key={branch} value={branch}>
                {branch}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {hasFilters && (
          <Button variant="ghost" onClick={clearFilters} className="gap-2">
            <X className="h-4 w-4" />
            Clear filters
          </Button>
        )}
      </div>
    </div>
  )
}
