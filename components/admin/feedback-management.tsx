"use client";

import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Feedback } from "@/lib/types";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";

interface FeedbackManagementProps {
  feedback: Feedback[];
}

export function FeedbackManagement({ feedback }: FeedbackManagementProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState<string | null>(null);

  const filteredFeedback = feedback.filter(
    (item) =>
      item.subject.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()),
  );

  const handleUpdateStatus = async (feedbackId: string, status: string) => {
    setLoading(feedbackId);

    // Update feedback status via API
    try {
      const response = await fetchWithCSRF(`/api/admin/feedback/${feedbackId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          resolved_at: status === "resolved" ? new Date().toISOString() : null,
        }),
      });

      if (!response.ok) {
        toast.error("Failed to update status");
      } else {
        toast.success("Status updated successfully");
        router.refresh();
      }
    } catch (error) {
      toast.error("Failed to update status");
    }

    setLoading(null);
  };

  const getPriorityColor = (priority: string) => {
    const colors: Record<string, { bg: string; text: string; border: string }> =
      {
        low: {
          bg: "bg-blue-500/10",
          text: "text-blue-600",
          border: "border-blue-500/20",
        },
        medium: {
          bg: "bg-yellow-500/10",
          text: "text-yellow-600",
          border: "border-yellow-500/20",
        },
        high: {
          bg: "bg-orange-500/10",
          text: "text-orange-600",
          border: "border-orange-500/20",
        },
        critical: {
          bg: "bg-red-500/10",
          text: "text-red-600",
          border: "border-red-500/20",
        },
      };
    return colors[priority] || colors.low;
  };

  const getTypeColor = (type: string) => {
    const colors: Record<string, { bg: string; text: string; border: string }> =
      {
        bug: {
          bg: "bg-red-500/10",
          text: "text-red-600",
          border: "border-red-500/20",
        },
        feature: {
          bg: "bg-green-500/10",
          text: "text-green-600",
          border: "border-green-500/20",
        },
        report: {
          bg: "bg-orange-500/10",
          text: "text-orange-600",
          border: "border-orange-500/20",
        },
        other: {
          bg: "bg-purple-500/10",
          text: "text-purple-600",
          border: "border-purple-500/20",
        },
      };
    return colors[type] || colors.other;
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, { bg: string; text: string; border: string }> =
      {
        open: {
          bg: "bg-blue-500/10",
          text: "text-blue-600",
          border: "border-blue-500/20",
        },
        "in-progress": {
          bg: "bg-orange-500/10",
          text: "text-orange-600",
          border: "border-orange-500/20",
        },
        resolved: {
          bg: "bg-green-500/10",
          text: "text-green-600",
          border: "border-green-500/20",
        },
        closed: {
          bg: "bg-gray-500/10",
          text: "text-gray-600",
          border: "border-gray-500/20",
        },
      };
    return colors[status] || colors.open;
  };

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

      <div className="grid gap-3">
        {filteredFeedback.map((item) => {
          const priorityColor = getPriorityColor(item.priority);
          const typeColor = getTypeColor(item.type);
          const statusColor = getStatusColor(item.status);
          return (
            <Card
              key={item.id}
              className={`border-2 p-4 sm:p-6 transition-all hover:shadow-md hover:border-red-500/50 ${priorityColor.border} bg-linear-to-br ${priorityColor.bg} to-transparent`}
            >
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1 space-y-2">
                    <h3 className="font-bold text-base">{item.subject}</h3>
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      {item.description}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <div
                        className={`px-2 py-1 rounded-lg ${typeColor.bg} ${typeColor.text} ${typeColor.border} border text-xs font-semibold uppercase tracking-wide`}
                      >
                        {item.type}
                      </div>
                      <div
                        className={`px-2 py-1 rounded-lg ${priorityColor.bg} ${priorityColor.text} ${priorityColor.border} border text-xs font-semibold uppercase tracking-wide`}
                      >
                        {item.priority}
                      </div>
                      <span className="text-xs text-muted-foreground inline-flex items-center gap-1 px-2 py-1">
                        {item.profiles?.name}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                  <span className="text-sm font-medium text-muted-foreground">
                    Status:
                  </span>
                  <Select
                    value={item.status}
                    onValueChange={(value) =>
                      handleUpdateStatus(item.id, value)
                    }
                    disabled={loading === item.id}
                  >
                    <SelectTrigger className="w-full sm:w-45">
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
          );
        })}
      </div>

      {filteredFeedback.length === 0 && (
        <Card className="border-2 p-12 text-center bg-muted/30">
          <p className="text-muted-foreground">
            No feedback found matching your search.
          </p>
        </Card>
      )}
    </div>
  );
}
