"use client";

import { useState } from "react";
import Image from "next/image";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DeleteConfirmationDialog } from "@/components/delete-confirmation-dialog";
import { Search, Trash2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { getPrivateFileReference } from "@/lib/private-file-reference";

interface LostItem {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  status: string;
  reward_offered?: string;
  date_lost?: string;
  item_image_url?: string;
  created_at: string;
  name?: string;
}

interface LostFoundManagementProps {
  items: LostItem[];
  isPreview?: boolean;
}

export function LostFoundManagement({
  items,
  isPreview = false,
}: LostFoundManagementProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<{
    itemId: string;
    trigger: HTMLElement | null;
  } | null>(null);

  const filteredItems = items.filter(
    (item) =>
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()) ||
      item.location.toLowerCase().includes(search.toLowerCase())
  );

  const handleDeleteItem = async (
    itemId: string,
    actionPassword?: string,
  ): Promise<boolean> => {
    setLoading(itemId);

    try {
      const response = await fetchWithCSRF(`/api/lost-items/${itemId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionPassword }),
      });

      if (!response.ok) {
        const result = await response.json().catch(() => null);
        toast.error(result?.error || "Failed to delete item");
        return false;
      } else {
        toast.success("Item deleted successfully");
        router.refresh();
        return true;
      }
    } catch {
      toast.error("Failed to delete item");
      return false;
    } finally {
      setLoading(null);
    }
  };

  const getStatusColor = (status: string) => {
    const colors: Record<string, { bg: string; text: string; border: string }> =
      {
        lost: {
          bg: "bg-red-500/10",
          text: "text-red-600",
          border: "border-red-500/20",
        },
        found: {
          bg: "bg-green-500/10",
          text: "text-green-600",
          border: "border-green-500/20",
        },
        claimed: {
          bg: "bg-blue-500/10",
          text: "text-blue-600",
          border: "border-blue-500/20",
        },
      };
    return colors[status] || colors.lost;
  };

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search the latest 50 items by title, description, or location..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-10"
        />
      </div>

      <div className="grid gap-3">
        {filteredItems.map((item) => {
          const statusColor = getStatusColor(item.status);
          const imageReference = getPrivateFileReference(item.item_image_url);
          return (
            <Card
              key={item.id}
              className={`border-2 p-4 sm:p-6 transition-all hover:shadow-md hover:border-primary/50 ${statusColor.border} bg-linear-to-br ${statusColor.bg} to-transparent`}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex gap-4 flex-1">
                  {imageReference && (
                    <div className="w-20 h-20 rounded-lg overflow-hidden bg-muted shrink-0">
                      <Image
                        src={imageReference}
                        alt={item.title}
                        width={80}
                        height={80}
                        unoptimized
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-base">{item.title}</h3>
                      <div
                        className={`px-2 py-1 rounded-lg ${statusColor.bg} ${statusColor.text} ${statusColor.border} border text-xs font-semibold uppercase tracking-wide`}
                      >
                        {item.status}
                      </div>
                      {item.category && (
                        <div className="px-2 py-1 rounded-lg bg-muted border border-border/50 text-xs font-semibold uppercase">
                          {item.category}
                        </div>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      {item.description}
                    </p>
                    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground font-mono">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {item.location}
                      </span>
                      {item.name && (
                        <span className="inline-flex items-center gap-1">
                          By: {item.name}
                        </span>
                      )}
                      {item.reward_offered && (
                        <span className="inline-flex items-center gap-1 text-primary font-semibold">
                          Reward: {item.reward_offered}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Delete ${item.title}`}
                    onClick={(event) =>
                      setDeleteDialogOpen({
                        itemId: item.id,
                        trigger: event.currentTarget,
                      })
                    }
                    disabled={loading === item.id}
                    className="hover:bg-red-500/10 hover:border-red-500/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                  <DeleteConfirmationDialog
                    open={deleteDialogOpen?.itemId === item.id}
                    onOpenChange={(open) => !open && setDeleteDialogOpen(null)}
                    title="Delete Lost & Found Item"
                    description="Are you sure you want to delete this item? This will also delete any associated claims."
                    itemName={item.title}
                    isLoading={loading === item.id}
                    confirmText="Delete item"
                    actionPasswordRequired
                    isPreview={isPreview}
                    previewTrigger={deleteDialogOpen?.trigger}
                    onConfirm={(actionPassword) =>
                      handleDeleteItem(item.id, actionPassword)
                    }
                  />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {filteredItems.length === 0 && (
        <Card className="border-2 p-12 text-center bg-muted/30">
          <p className="text-muted-foreground">
            No items found matching your search.
          </p>
        </Card>
      )}
    </div>
  );
}
