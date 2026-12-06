"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState, useTransition } from "react"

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
  const appliedSearch = searchParams.get("search") || ""
  const [search, setSearch] = useState(appliedSearch)
  const searchParamsRef = useRef(searchParams)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const skipNextDebounceRef = useRef(false)

  useEffect(() => {
    setSearch(appliedSearch)
  }, [appliedSearch])

  useEffect(() => {
    searchParamsRef.current = searchParams
  }, [searchParams])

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

  const handleSearch = useCallback(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
      searchTimeoutRef.current = null
    }

    const params = new URLSearchParams(searchParamsRef.current.toString())
    if (search) {
      params.set("search", search)
    } else {
      params.delete("search")
    }
    params.delete("page")
    startTransition(() => {
      router.push(`/resources?${params.toString()}`)
    })
  }, [router, search, startTransition])

  useEffect(() => {
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false
      return
    }
    if (search === appliedSearch) return

    searchTimeoutRef.current = setTimeout(handleSearch, 350)
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current)
        searchTimeoutRef.current = null
      }
    }
  }, [search, appliedSearch, handleSearch])

  const clearFilters = () => {
    skipNextDebounceRef.current = search !== "" || appliedSearch !== ""
    setSearch("")
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
      searchTimeoutRef.current = null
    }
    startTransition(() => {
      router.push("/resources")
    })
  }

  const hasFilters =
    searchParams.has("category") ||
    searchParams.has("semester") ||
    searchParams.has("branch") ||
    search.length > 0

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <div className="relative min-w-[12rem] flex-[1_1_18rem]">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search resources..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          className="h-10 bg-background pl-9"
        />
      </div>
      <div className="min-w-[7.5rem] flex-[1_1_7.5rem] sm:w-36 sm:flex-none">
        <Select
          value={searchParams.get("category") || ""}
          onValueChange={(value) => updateFilter("category", value || null)}
        >
          <SelectTrigger aria-label="Category" className="h-10 data-[size=default]:h-10 w-full bg-background">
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
      </div>
      <div className="min-w-[7.5rem] flex-[1_1_7.5rem] sm:w-36 sm:flex-none">
        <Select
          value={searchParams.get("semester") || ""}
          onValueChange={(value) => updateFilter("semester", value || null)}
        >
          <SelectTrigger aria-label="Semester" className="h-10 data-[size=default]:h-10 w-full bg-background">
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
      </div>
      <div className="min-w-[7.5rem] flex-[1_1_7.5rem] sm:w-36 sm:flex-none">
        <Select
          value={searchParams.get("branch") || ""}
          onValueChange={(value) => updateFilter("branch", value || null)}
        >
          <SelectTrigger aria-label="Branch" className="h-10 data-[size=default]:h-10 w-full bg-background">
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
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          onClick={clearFilters}
          disabled={isPending}
          className="h-10 shrink-0 gap-2 px-2"
        >
          <X className="h-4 w-4" />
          Clear
        </Button>
      )}
    </div>
  )
}
