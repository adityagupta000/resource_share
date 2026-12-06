"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";
import {
  CheckSquare,
  Clock,
  Calendar,
  MoreVertical,
  Trash2,
  Play,
  Check,
  CheckCircle,
  AlertCircle,
  Loader2,
} from "lucide-react";
import type { Assignment } from "@/lib/types";
import { format, differenceInDays, isPast } from "date-fns";
import Link from "next/link";

interface AssignmentListProps {
  assignments: Assignment[];
}

const priorityColors: Record<string, string> = {
  high: "bg-destructive/10 text-destructive border-destructive/20",
  medium: "bg-chart-4/10 text-chart-4 border-chart-4/20",
  low: "bg-muted text-muted-foreground border-muted",
};

const statusColors: Record<string, string> = {
  pending: "bg-chart-4/10 text-chart-4 border-chart-4/20",
  "in-progress": "bg-chart-2/10 text-chart-2 border-chart-2/20",
  completed: "bg-chart-1/10 text-chart-1 border-chart-1/20",
};

const statusIcons: Record<string, typeof Clock> = {
  pending: Clock,
  "in-progress": Play,
  completed: CheckCircle,
};

export function AssignmentList({ assignments }: AssignmentListProps) {
  const router = useRouter();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<string | null>(null);

  const updateStatus = async (id: string, status: string) => {
    setLoadingId(id);
    try {
      const response = await fetchWithCSRF(`/api/assignments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to update assignment");
      }

      toast.success("Assignment updated successfully");
      router.refresh();
    } catch (error) {
      console.error("Failed to update assignment:", error);
      toast.error("Failed to update assignment");
    } finally {
      setLoadingId(null);
    }
  };

  const deleteAssignment = async (id: string) => {
    setLoadingId(id);
    try {
      const response = await fetchWithCSRF(`/api/assignments/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to delete assignment");
      }

      toast.success("Assignment deleted successfully");
      router.refresh();
    } catch (error) {
      console.error("Failed to delete assignment:", error);
      toast.error("Failed to delete assignment");
    } finally {
      setLoadingId(null);
      setDeleteDialogOpen(null);
    }
  };

  const getDueStatus = (dueDate: string, status: string) => {
    if (status === "completed") return null;

    const days = differenceInDays(new Date(dueDate), new Date());

    if (isPast(new Date(dueDate))) {
      return { label: "Overdue", color: "text-destructive" };
    }
    if (days === 0) {
      return { label: "Due today", color: "text-destructive" };
    }
    if (days === 1) {
      return { label: "Due tomorrow", color: "text-chart-4" };
    }
    if (days <= 3) {
      return { label: `${days} days left`, color: "text-chart-4" };
    }
    return { label: `${days} days left`, color: "text-muted-foreground" };
  };

  if (assignments.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/50 bg-card/30 py-16">
        <CheckSquare className="h-12 w-12 text-muted-foreground/50" />
        <h3 className="mt-4 text-lg font-semibold">No assignments found</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Add your first assignment to get started.
        </p>
        <Button asChild className="mt-4">
          <Link href="/assignments/create">Add Assignment</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {assignments.map((assignment) => {
        const StatusIcon = statusIcons[assignment.status];
        const dueStatus = getDueStatus(assignment.due_date, assignment.status);

        return (
          <Card
            key={assignment.id}
            data-testid="assignment-item"
            className={`border-border/50 bg-card/50 transition-all hover:shadow-md ${
              assignment.status === "completed" ? "opacity-60" : ""
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-start gap-4">
                {/* Status indicator */}
                <button
                  onClick={() =>
                    updateStatus(
                      assignment.id,
                      assignment.status === "completed"
                        ? "pending"
                        : "completed",
                    )
                  }
                  disabled={loadingId === assignment.id}
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                    assignment.status === "completed"
                      ? "border-chart-1 bg-chart-1 text-primary-foreground"
                      : "border-border hover:border-primary"
                  }`}
                  aria-label={
                    assignment.status === "completed"
                      ? "Mark assignment pending"
                      : "Mark assignment complete"
                  }
                >
                  {loadingId === assignment.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : assignment.status === "completed" ? (
                    <Check
                      className="h-4 w-4 -translate-x-px translate-y-px"
                      strokeWidth={2.5}
                    />
                  ) : null}
                </button>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3
                        className={`font-medium ${assignment.status === "completed" ? "line-through text-muted-foreground" : ""}`}
                      >
                        {assignment.title}
                      </h3>
                      {assignment.subject && (
                        <p className="text-sm text-muted-foreground">
                          {assignment.subject}
                        </p>
                      )}
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          aria-label={`Actions for ${assignment.title}`}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onClick={() => updateStatus(assignment.id, "pending")}
                        >
                          <Clock className="mr-2 h-4 w-4" />
                          Mark as Pending
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            updateStatus(assignment.id, "in-progress")
                          }
                        >
                          <Play className="mr-2 h-4 w-4" />
                          Mark as In Progress
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            updateStatus(assignment.id, "completed")
                          }
                        >
                          <CheckCircle className="mr-2 h-4 w-4" />
                          Mark as Completed
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setDeleteDialogOpen(assignment.id)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {assignment.description && (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {assignment.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Badge
                      variant="outline"
                      className={priorityColors[assignment.priority]}
                    >
                      {assignment.priority}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={statusColors[assignment.status]}
                    >
                      <StatusIcon className="mr-1 h-3 w-3" />
                      {assignment.status.replace("-", " ")}
                    </Badge>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Calendar className="h-3 w-3" />
                      {format(new Date(assignment.due_date), "MMM d, yyyy")}
                    </div>
                    {dueStatus && (
                      <div
                        className={`flex items-center gap-1 text-xs ${dueStatus.color}`}
                      >
                        <AlertCircle className="h-3 w-3" />
                        {dueStatus.label}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <DeleteConfirmationDialog
                open={deleteDialogOpen === assignment.id}
                onOpenChange={(open) => !open && setDeleteDialogOpen(null)}
                title="Delete Assignment"
                description="Are you sure you want to delete this assignment?"
                itemName={assignment.title}
                isLoading={loadingId === assignment.id}
                onConfirm={() => deleteAssignment(assignment.id)}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
