"use client"

import type React from "react"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { getUser } from "@/lib/auth/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Card } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { fetchWithCSRF } from "@/lib/csrf"
import { toast } from "sonner"
import { useFormDraft } from "@/hooks/use-form-draft"
import { getApiFieldErrors } from "@/lib/api-field-errors"

export function FeedbackForm() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft("feedback-create", {
    type: "feature",
    subject: "",
    description: "",
    priority: "medium",
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setFieldErrors({})

    try {
      const { user } = await getUser()

      if (!user) {
        router.push("/auth/login")
        return
      }

      const response = await fetchWithCSRF("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
        }),
      })

      if (!response.ok) {
        const data = await response.json();
        const apiFieldErrors = getApiFieldErrors(data)
        setFieldErrors(apiFieldErrors)
        if (Object.keys(apiFieldErrors).length === 0) {
          toast.error(data.error || "Failed to submit feedback")
        }
        return
      }

      clearDraft()
      toast.success("Feedback submitted successfully.")
      router.push("/feedback")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to submit feedback")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card className="border-2 p-6">
      <form onSubmit={handleSubmit} method="post" className="space-y-6">
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="type">Type</Label>
            <Select value={formData.type} onValueChange={(value) => setFormData({ ...formData, type: value })}>
              <SelectTrigger id="type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bug">Bug Report</SelectItem>
                <SelectItem value="feature">Feature Request</SelectItem>
                <SelectItem value="report">Report Content</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="priority">Priority</Label>
            <Select value={formData.priority} onValueChange={(value) => setFormData({ ...formData, priority: value })}>
              <SelectTrigger id="priority">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="subject">Subject</Label>
          <Input
            id="subject"
            placeholder="Brief summary of your feedback"
            value={formData.subject}
            onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
            required
            maxLength={200}
            aria-invalid={Boolean(fieldErrors.subject)}
            aria-describedby={fieldErrors.subject ? "subject-error" : "subject-limit"}
          />
          <p id={fieldErrors.subject ? "subject-error" : "subject-limit"} className={fieldErrors.subject ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.subject || "5–200 characters."}</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="description">Description</Label>
          <Textarea
            id="description"
            placeholder="Provide detailed information..."
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            rows={8}
            required
            minLength={10}
            maxLength={2000}
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={fieldErrors.description ? "description-error" : "description-limit"}
          />
          <p id={fieldErrors.description ? "description-error" : "description-limit"} className={fieldErrors.description ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.description || "10–2,000 characters."}</p>
        </div>

        <div className="flex gap-3">
          <Button type="button" variant="outline" onClick={resetDraft}>Reset</Button>
          <Button type="submit" disabled={loading}>
            {loading ? "Submitting..." : "Submit Feedback"}
          </Button>
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}
