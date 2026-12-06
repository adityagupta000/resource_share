"use client";

import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Archive } from "lucide-react";

export interface ArchivedItem {
  id: string;
  account_ref: string | null;
  title: string;
  description: string;
  category: string;
  location: string;
  status: string;
  created_at: string;
  claimed_at: string | null;
  archived_at: string;
  archive_reason: string | null;
  user_name?: string | null;
  user_email?: string | null;
}

interface ArchivedItemsProps {
  items: ArchivedItem[];
  showSensitiveDetails?: boolean;
}

const REASON_LABELS: Record<string, string> = {
  claimed_expired: "Claimed & Expired",
  expired: "Expired",
  manual: "Manually Archived",
};

const STATUS_COLORS: Record<string, string> = {
  lost: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  found: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  claimed: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
};

export function ArchivedItems({
  items,
  showSensitiveDetails = false,
}: ArchivedItemsProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");

  const filtered = items.filter((item) => {
    const matchesSearch =
      !search ||
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()) ||
      item.category.toLowerCase().includes(search.toLowerCase()) ||
      item.location.toLowerCase().includes(search.toLowerCase()) ||
      item.user_name?.toLowerCase().includes(search.toLowerCase()) ||
      item.account_ref?.toLowerCase().includes(search.toLowerCase()) ||
      (showSensitiveDetails &&
        item.user_email?.toLowerCase().includes(search.toLowerCase()));

    const matchesStatus =
      statusFilter === "all" || item.status === statusFilter;

    const matchesReason =
      reasonFilter === "all" || item.archive_reason === reasonFilter;

    return matchesSearch && matchesStatus && matchesReason;
  });

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:items-center">
        <div className="relative col-span-2 min-w-0 sm:col-span-1 sm:flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={
              showSensitiveDetails
                ? "Search by title, category, location, or user..."
                : "Search by title, category, location, or account reference..."
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-36">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="lost">Lost</SelectItem>
            <SelectItem value="found">Found</SelectItem>
            <SelectItem value="claimed">Claimed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={reasonFilter} onValueChange={setReasonFilter}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder="Archive reason" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All reasons</SelectItem>
            <SelectItem value="claimed_expired">Claimed & Expired</SelectItem>
            <SelectItem value="expired">Expired</SelectItem>
            <SelectItem value="manual">Manually Archived</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <p className="text-sm text-muted-foreground">
        Showing {filtered.length} of {items.length} archived items
      </p>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 gap-2">
            <Archive className="h-8 w-8 text-muted-foreground" />
            <p className="text-muted-foreground">No archived items found</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <CardContent className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={STATUS_COLORS[item.status] ?? ""}>
                      {item.status}
                    </Badge>
                    <span className="font-medium text-sm">{item.title}</span>
                    <span className="text-xs text-muted-foreground capitalize">
                      {item.category}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    Archived {new Date(item.archived_at).toLocaleDateString()}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {item.location && <span>Location: {item.location}</span>}
                  {item.user_name && (
                    <span>
                      Posted by: {item.user_name}
                      {showSensitiveDetails &&
                        item.user_email &&
                        ` (${item.user_email})`}
                    </span>
                  )}
                  {!showSensitiveDetails && item.account_ref && (
                    <span>Account ref: {item.account_ref}</span>
                  )}
                  {item.archive_reason && (
                    <span>
                      Reason:{" "}
                      {REASON_LABELS[item.archive_reason] ??
                        item.archive_reason}
                    </span>
                  )}
                  {item.claimed_at && (
                    <span>
                      Claimed: {new Date(item.claimed_at).toLocaleDateString()}
                    </span>
                  )}
                  <span>
                    Posted: {new Date(item.created_at).toLocaleDateString()}
                  </span>
                </div>

                {item.description && (
                  <p className="mt-2 text-xs text-muted-foreground line-clamp-2">
                    {item.description}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
