"use client";

import { useState } from "react";
import { AdminListSearch, AdminListSearchInput } from "@/components/admin/admin-list-pagination";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";
import { Search, Trash2, CheckCircle, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { StaffActionDialog } from "@/components/admin/staff-action-dialog";

interface ResourceManagementProps {
  search?: string;
  isPreview?: boolean;
  resources: {
    id: string;
    title: string;
    category: string;
    subject: string;
    semester: number | null;
    verified: boolean;
    uploader_name: string;
  }[];
}

export function ResourceManagement({
  search = "",
  resources,
  isPreview = false,
}: ResourceManagementProps) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<{
    resourceId: string;
    trigger: HTMLElement | null;
  } | null>(null);
  const [pendingVerification, setPendingVerification] = useState<{
    resourceId: string;
    verified: boolean;
    title: string;
    trigger: HTMLElement | null;
  } | null>(null);

  const handleDeleteResource = async (
    resourceId: string,
    actionPassword?: string,
  ): Promise<boolean> => {
    setLoading(resourceId);

    try {
      const response = await fetchWithCSRF(`/api/resources/${resourceId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionPassword }),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        toast.error(result?.error || "Failed to delete resource");
        return false;
      } else {
        toast.success("Resource deleted successfully");
        router.refresh();
        return true;
      }
    } catch {
      toast.error("Failed to delete resource");
      return false;
    } finally {
      setLoading(null);
    }
  };

  const handleVerifyResource = async (
    actionPassword: string,
  ): Promise<boolean> => {
    if (!pendingVerification) {
      return false;
    }
    const { resourceId, verified } = pendingVerification;
    setLoading(resourceId);

    try {
      const response = await fetchWithCSRF(`/api/resources/${resourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verified, actionPassword }),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        toast.error(result?.error || "Failed to update resource");
        return false;
      } else {
        toast.success(verified ? "Resource verified" : "Verification removed");
        router.refresh();
        return true;
      }
    } catch {
      toast.error("Failed to update resource");
      return false;
    } finally {
      setLoading(null);
    }
  };

  const getCategoryColor = (category: string) => {
    const colors: Record<string, { bg: string; text: string; border: string }> =
      {
        notes: {
          bg: "bg-blue-500/10",
          text: "text-blue-600",
          border: "border-blue-500/20",
        },
        pyq: {
          bg: "bg-orange-500/10",
          text: "text-orange-600",
          border: "border-orange-500/20",
        },
        assignment: {
          bg: "bg-red-500/10",
          text: "text-red-600",
          border: "border-red-500/20",
        },
        books: {
          bg: "bg-purple-500/10",
          text: "text-purple-600",
          border: "border-purple-500/20",
        },
      };
    return colors[category] || colors.notes;
  };

  return (
    <div className="space-y-4">
      <AdminListSearch tab="resources" search={search} preview={isPreview} className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <AdminListSearchInput
          placeholder="Search resources by title or subject..."
          name="q"
          aria-label="Search all records in this tab"
          defaultValue={search}
          maxLength={160}
          disabled={isPreview}
          className={search ? "pl-10 pr-14" : "pl-10"}
        />
      </AdminListSearch>

      <div className="grid gap-3">
        {resources.map((resource) => {
          const categoryColor = getCategoryColor(resource.category);
          return (
            <Card
              key={resource.id}
              className={`border-2 p-4 sm:p-6 transition-all hover:shadow-md hover:border-orange-500/50 ${categoryColor.border} bg-linear-to-br ${categoryColor.bg} to-transparent`}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-base">{resource.title}</h3>
                    <div
                      className={`px-2 py-1 rounded-lg ${categoryColor.bg} ${categoryColor.text} ${categoryColor.border} border text-xs font-semibold uppercase tracking-wide`}
                    >
                      {resource.category}
                    </div>
                    {resource.verified && (
                      <div className="px-2 py-1 rounded-lg bg-green-500/10 text-green-600 border border-green-500/20 text-xs font-semibold uppercase tracking-wide flex items-center gap-1">
                        Verified
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm text-muted-foreground font-mono">
                    <span className="inline-flex items-center gap-1">
                      {resource.subject}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      Sem {resource.semester}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      By: {resource.uploader_name}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${resource.verified ? "Remove verification from" : "Verify"} ${resource.title}`}
                    onClick={(event) =>
                      setPendingVerification({
                        resourceId: resource.id,
                        verified: !resource.verified,
                        title: resource.title,
                        trigger: event.currentTarget,
                      })
                    }
                    disabled={loading === resource.id}
                    className={
                      resource.verified
                        ? "hover:bg-red-500/10 hover:border-red-500/50"
                        : "hover:bg-green-500/10 hover:border-green-500/50"
                    }
                  >
                    {resource.verified ? (
                      <XCircle className="h-4 w-4" />
                    ) : (
                      <CheckCircle className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Delete ${resource.title}`}
                    onClick={(event) =>
                      setDeleteDialogOpen({
                        resourceId: resource.id,
                        trigger: event.currentTarget,
                      })
                    }
                    disabled={loading === resource.id}
                    className="hover:bg-red-500/10 hover:border-red-500/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                  <DeleteConfirmationDialog
                    open={deleteDialogOpen?.resourceId === resource.id}
                    onOpenChange={(open) => !open && setDeleteDialogOpen(null)}
                    title="Delete Resource"
                    description="Are you sure you want to delete this resource?"
                    itemName={resource.title}
                    isLoading={loading === resource.id}
                    confirmText="Delete resource"
                    actionPasswordRequired
                    isPreview={isPreview}
                    previewTrigger={deleteDialogOpen?.trigger}
                    onConfirm={(actionPassword) =>
                      handleDeleteResource(resource.id, actionPassword)
                    }
                  />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {resources.length === 0 && (
        <Card className="border-2 p-12 text-center bg-muted/30">
          <p className="text-muted-foreground">
            No resources found matching your search.
          </p>
        </Card>
      )}
      {pendingVerification && (
        <StaffActionDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setPendingVerification(null);
            }
          }}
          isPreview={isPreview}
          previewTrigger={pendingVerification.trigger}
          actionLabel={
            pendingVerification.verified
              ? "Verify resource"
              : "Remove verification"
          }
          targetName={pendingVerification.title}
          isLoading={loading !== null}
          onConfirm={handleVerifyResource}
        />
      )}
    </div>
  );
}
