"use client"

import { useState } from "react"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { Feedback } from "@/lib/types"
import { Search } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { useRouter } from "next/navigation"

interface FeedbackManagementProps {
  feedback: Feedback[]
}

export function FeedbackManagement({ feedback }: FeedbackManagementProps) {
  const router = useRouter()
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState<string | null>(null)

  const filteredFeedback = feedback.filter(
    (item) =>
      item.subject.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()),
  )

  const handleUpdateStatus = async (feedbackId: string, status: string) => {
    setLoading(feedbackId)
    const supabase = createClient()
    const { error } = await supabase
      .from("feedback")
      .update({
        status,
        resolved_at: status === "resolved" ? new Date().toISOString() : null,
      })
      .eq("id", feedbackId)

    if (error) {
      alert("Failed to update status")
    } else {
      router.refresh()
    }
    setLoading(null)
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search feedback..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid gap-4">
        {filteredFeedback.map((item) => (
          <Card key={item.id} className="border-2 p-4 sm:p-6">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex-1 space-y-2">
                  <h3 className="font-semibold">{item.subject}</h3>
                  <p className="text-sm text-muted-foreground line-clamp-2">{item.description}</p>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{item.type}</Badge>
                    <Badge variant="outline">{item.priority}</Badge>
                    <span className="text-xs text-muted-foreground">By: {item.profiles?.name}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <span className="text-sm text-muted-foreground">Status:</span>
                <Select
                  value={item.status}
                  onValueChange={(value) => handleUpdateStatus(item.id, value)}
                  disabled={loading === item.id}
                >
                  <SelectTrigger className="w-full sm:w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">Open</SelectItem>
                    <SelectItem value="in-progress">In Progress</SelectItem>
                    <SelectItem value="resolved">Resolved</SelectItem>
                    <SelectItem value="closed">Closed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {filteredFeedback.length === 0 && (
        <Card className="border-2 p-12 text-center">
          <p className="text-muted-foreground">No feedback found.</p>
        </Card>
      )}
    </div>
  )
}
