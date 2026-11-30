"use client";

import { Filter, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFormDraft } from "@/hooks/use-form-draft";

export function LostAndFoundFilters({
  userId,
  search = "",
  status = "all",
  category = "all",
}: {
  userId: string;
  search?: string;
  status?: string;
  category?: string;
}) {
  const { formData, setFormData, clearDraft } = useFormDraft(
    "lost-and-found-filters",
    { search, status, category },
    {
      userId,
      authenticated: true,
      persistFields: ["search", "status", "category"],
    },
  );

  return (
    <form
      action="/lost-and-found"
      method="get"
      onSubmit={clearDraft}
      className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
    >
      <div className="space-y-2">
        <label htmlFor="lost-item-search" className="text-sm font-medium">
          Search
        </label>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            id="lost-item-search"
            placeholder="Search items..."
            value={formData.search}
            onChange={(event) =>
              setFormData({ ...formData, search: event.target.value })
            }
            name="search"
            className="pl-10 rounded-lg"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="lost-item-status" className="text-sm font-medium">
          Status
        </label>
        <Select
          name="status"
          value={formData.status}
          onValueChange={(value) => setFormData({ ...formData, status: value })}
        >
          <SelectTrigger id="lost-item-status" className="w-full rounded-lg">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="lost">Lost</SelectItem>
            <SelectItem value="found">Found</SelectItem>
            <SelectItem value="claimed">Claimed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <label htmlFor="lost-item-category" className="text-sm font-medium">
          Category
        </label>
        <Select
          name="category"
          value={formData.category}
          onValueChange={(value) =>
            setFormData({ ...formData, category: value })
          }
        >
          <SelectTrigger id="lost-item-category" className="w-full rounded-lg">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            <SelectItem value="wallet">Wallet</SelectItem>
            <SelectItem value="keys">Keys</SelectItem>
            <SelectItem value="phone">Phone</SelectItem>
            <SelectItem value="laptop">Laptop</SelectItem>
            <SelectItem value="accessories">Accessories</SelectItem>
            <SelectItem value="other">Other</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-end">
        <Button
          type="submit"
          variant="outline"
          className="w-full gap-2 rounded-lg"
        >
          <Filter className="h-4 w-4" />
          Apply Filters
        </Button>
      </div>
    </form>
  );
}
