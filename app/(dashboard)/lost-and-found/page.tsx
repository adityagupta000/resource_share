import { Suspense } from "react";
import Link from "next/link";
import { Search, Plus, Filter, MapPin, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getCachedLostItems } from "@/lib/cache";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const dynamic = "force-dynamic";

async function LostAndFoundContent({
  searchTerm,
  status,
  category,
}: {
  searchTerm?: string;
  status?: string;
  category?: string;
}) {
  try {
    const supabase = await createClient();
    const items = await getCachedLostItems(supabase, {
      status: status !== "all" ? status : undefined,
      category: category !== "all" ? category : undefined,
      search: searchTerm,
    });

    if (items.length === 0) {
      return (
        <Card className="rounded-xl border-2 border-sidebar-border p-12 text-center">
          <Search className="mx-auto h-12 w-12 text-sidebar-foreground/30 mb-4" />
          <h3 className="text-lg font-semibold">No items found</h3>
          <p className="text-sm text-sidebar-foreground/70 mt-1">
            Try adjusting your filters or search term
          </p>
        </Card>
      );
    }

    return (
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Link key={item.id} href={`/lost-and-found/${item.id}`}>
            <Card className="rounded-xl border-2 border-sidebar-border p-4 hover:border-sidebar-primary transition-all">
              {item.item_image_url && (
                <div className="mb-3 h-40 w-full rounded-lg bg-sidebar-accent overflow-hidden">
                  <img
                    src={item.item_image_url || "/placeholder.svg"}
                    alt={item.title}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
              <div className="space-y-2">
                <h3 className="font-bold line-clamp-1">{item.title}</h3>
                <p className="text-sm text-sidebar-foreground/70 line-clamp-2">
                  {item.description}
                </p>

                <div className="flex items-center gap-2 text-xs text-sidebar-foreground/60">
                  <MapPin className="h-4 w-4" />
                  {item.location}
                </div>

                <div className="flex items-center gap-2 text-xs text-sidebar-foreground/60">
                  <Clock className="h-4 w-4" />
                  {new Date(item.created_at).toLocaleDateString()}
                </div>

                <div className="flex gap-2 pt-2">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      item.status === "lost"
                        ? "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100"
                        : item.status === "found"
                          ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100"
                          : "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100"
                    }`}
                  >
                    {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                  </span>
                  {item.category && (
                    <span className="rounded-full px-3 py-1 text-xs font-medium bg-sidebar-accent text-sidebar-foreground">
                      {item.category}
                    </span>
                  )}
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    );
  } catch (error) {
    console.error("[v0] Error loading lost items:", error);
    return (
      <Card className="rounded-xl border-2 border-red-500 p-6">
        <div className="flex gap-3">
          <AlertCircle className="h-5 w-5 text-red-500 " />
          <div>
            <h3 className="font-semibold text-red-900 dark:text-red-100">
              Error loading items
            </h3>
            <p className="text-sm text-red-800/70 dark:text-red-200/70">
              Failed to load lost and found items. Please try again later.
            </p>
          </div>
        </div>
      </Card>
    );
  }
}

export default async function LostAndFoundPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    category?: string;
  }>;
}) {
  const params = await searchParams;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-xl from-sidebar-primary to-sidebar-primary/80 p-6">
        <div>
          <h1 className="text-3xl font-bold text-sidebar-primary-foreground">
            Lost & Found
          </h1>
          <p className="text-sm text-sidebar-primary-foreground/80 mt-1">
            Help find lost items and reunite them with owners
          </p>
        </div>
        <Link href="/lost-and-found/post">
          <Button className="gap-2 bg-sidebar-primary-foreground text-sidebar-primary hover:bg-sidebar-primary-foreground/90">
            <Plus className="h-4 w-4" />
            Post Lost Item
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <Card className="rounded-xl border-2 border-sidebar-border p-4">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-sm font-medium mb-2">Search</label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-sidebar-foreground/50" />
              <Input
                placeholder="Search items..."
                defaultValue={params.search}
                className="pl-10 rounded-lg border-2 border-sidebar-border"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">Status</label>
            <Select defaultValue={params.status || "all"}>
              <SelectTrigger className="w-full rounded-lg border-2 border-sidebar-border">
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

          <div>
            <label className="block text-sm font-medium mb-2">Category</label>
            <Select defaultValue={params.category || "all"}>
              <SelectTrigger className="w-full rounded-lg border-2 border-sidebar-border">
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
              variant="outline"
              className="w-full gap-2 rounded-lg border-2 border-sidebar-border bg-transparent"
            >
              <Filter className="h-4 w-4" />
              More Filters
            </Button>
          </div>
        </div>
      </Card>

      {/* Items Grid with Suspense */}
      <Suspense
        fallback={
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {[...Array(6)].map((_, i) => (
              <Card
                key={i}
                className="rounded-xl border-2 border-sidebar-border p-4 animate-pulse"
              >
                <div className="h-40 bg-sidebar-accent rounded-lg mb-3" />
                <div className="h-4 bg-sidebar-accent rounded mb-2" />
                <div className="h-4 bg-sidebar-accent rounded w-3/4" />
              </Card>
            ))}
          </div>
        }
      >
        <LostAndFoundContent
          searchTerm={params.search}
          status={params.status}
          category={params.category}
        />
      </Suspense>
    </div>
  );
}
