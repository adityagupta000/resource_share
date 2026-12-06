"use client"

import type React from "react"

import { useEffect, useState } from "react"
import { format } from "date-fns"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { useFormDraft } from "@/hooks/use-form-draft"
import { getApiFieldErrors } from "@/lib/api-field-errors"
import { fetchWithCSRF } from "@/lib/csrf"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ArrowLeft, CheckSquare, Loader2 } from "lucide-react"
import Link from "next/link"
import { ThemeToggle } from "@/components/theme-toggle"

export default function CreateAssignmentPage() {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [today, setToday] = useState<string>()
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft("assignment-create", {
    title: "",
    subject: "",
    description: "",
    dueDate: "",
    dueTime: "23:59",
    priority: "medium",
  })

  useEffect(() => {
    // Use the browser's local calendar after hydration, not the server's UTC day.
    setToday(format(new Date(), "yyyy-MM-dd"))
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setFieldErrors({})

    try {
      // Combine date and time
      const dueDateTime = new Date(`${formData.dueDate}T${formData.dueTime}:00`)

      // Create assignment via API route
      const response = await fetchWithCSRF('/api/assignments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: formData.title,
          subject: formData.subject || undefined,
          description: formData.description || undefined,
          due_date: dueDateTime.toISOString(),
          priority: formData.priority,
          status: "pending",
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        const apiFieldErrors = getApiFieldErrors(data)
        setFieldErrors(apiFieldErrors)
        if (Object.keys(apiFieldErrors).length === 0) {
          toast.error(data.error || "Failed to create assignment")
        }
        return
      }

      clearDraft()
      toast.success("Assignment created successfully");
      router.push("/assignments")
      router.refresh()
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Failed to create assignment";
      toast.error(errorMsg);
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Button asChild variant="ghost" className="gap-2">
        <Link href="/assignments">
          <ArrowLeft className="h-4 w-4" />
          Back to Assignments
        </Link>
      </Button>

      <Card className="border-border/50 bg-card/50">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <CheckSquare className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0">
                <CardTitle>Add Assignment</CardTitle>
                <CardDescription>Track a new deadline or task</CardDescription>
              </div>
            </div>
            <ThemeToggle />
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Title */}
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                name="title"
                placeholder="e.g., Data Structures Lab Report"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                required
                maxLength={200}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? "title-error" : "title-limit"}
                className="bg-background"
              />
              <p id={fieldErrors.title ? "title-error" : "title-limit"} className={fieldErrors.title ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.title || "3–200 characters."}</p>
            </div>

            {/* Subject */}
            <div className="space-y-2">
              <Label htmlFor="subject">Subject (optional)</Label>
              <Input
                id="subject"
                name="subject"
                placeholder="e.g., Data Structures"
                value={formData.subject}
                onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                maxLength={100}
                aria-invalid={Boolean(fieldErrors.subject)}
                aria-describedby={fieldErrors.subject ? "subject-error" : "subject-limit"}
                className="bg-background"
              />
              <p id={fieldErrors.subject ? "subject-error" : "subject-limit"} className={fieldErrors.subject ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.subject || "Up to 100 characters."}</p>
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">Description (optional)</Label>
              <Textarea
                id="description"
                name="description"
                placeholder="Any additional details..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                rows={3}
                maxLength={1000}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? "description-error" : "description-limit"}
                className="bg-background"
              />
              <p id={fieldErrors.description ? "description-error" : "description-limit"} className={fieldErrors.description ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.description || "Up to 1,000 characters."}</p>
            </div>

            {/* Due Date & Time */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="dueDate">Due Date</Label>
                <Input
                  id="dueDate"
                  name="dueDate"
                  type="date"
                  min={today}
                  value={formData.dueDate}
                  onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                  required
                  aria-invalid={Boolean(fieldErrors.due_date)}
                  aria-describedby={fieldErrors.due_date ? "due-date-error" : undefined}
                  className="bg-background"
                />
                {fieldErrors.due_date && <p id="due-date-error" className="text-sm text-destructive">{fieldErrors.due_date}</p>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="dueTime">Due Time</Label>
                <Input
                  id="dueTime"
                  type="time"
                  value={formData.dueTime}
                  onChange={(e) => setFormData({ ...formData, dueTime: e.target.value })}
                  className="bg-background"
                />
              </div>
            </div>

            {/* Priority */}
            <div className="space-y-2">
              <Label>Priority</Label>
              <Select
                value={formData.priority}
                onValueChange={(value) => setFormData({ ...formData, priority: value })}
              >
                <SelectTrigger className="bg-background">
                  <SelectValue placeholder="Select priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-3">
            <Button type="button" variant="outline" className="flex-1" onClick={resetDraft}>Reset</Button>
            <Button type="submit" className="flex-1" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Adding...
                </>
              ) : (
                <>
                  <CheckSquare className="mr-2 h-4 w-4" />
                  Add Assignment
                </>
              )}
            </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
