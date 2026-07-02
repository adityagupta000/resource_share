import { Suspense } from "react";
import Link from "next/link";
import { Search, Plus, Filter, MapPin, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { query } from "@/lib/database/client";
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
    // Build dynamic query
    let sqlQuery = `
      SELECT
        li.*,
        p.name,
        p.profile_picture,
        p.reputation_score
      FROM lost_items li
      LEFT JOIN profiles p ON li.user_id = p.id
      WHERE 1=1
    `;
    const queryParams: any[] = [];
    let paramIndex = 1;

    if (status && status !== "all") {
      sqlQuery += ` AND li.status = $${paramIndex}`;
      queryParams.push(status);
      paramIndex++;
    }

    if (category && category !== "all") {
      sqlQuery += ` AND li.category = $${paramIndex}`;
      queryParams.push(category);
      paramIndex++;
    }

    if (searchTerm) {
      sqlQuery += ` AND (li.title ILIKE $${paramIndex} OR li.description ILIKE $${paramIndex})`;
      queryParams.push(`%${searchTerm}%`);
      paramIndex++;
    }

    sqlQuery += ` ORDER BY li.created_at DESC LIMIT 100`;

    const result = await query(sqlQuery, queryParams);
    const items = result.rows;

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
            <Card className="rounded-xl border-border/50 bg-card/50 overflow-hidden hover:border-primary/50 hover:shadow-lg transition-all group">
              {item.item_image_url && (
                <div className="h-48 w-full bg-muted overflow-hidden flex items-center justify-center">
                  <img
                    src={item.item_image_url || "/placeholder.svg"}
                    alt={item.title}
                    className="h-full w-full object-contain group-hover:scale-105 transition-transform duration-300"
                  />
                </div>
              )}
              <div className="p-4 space-y-3">
                <div>
                  <h3 className="font-bold text-lg line-clamp-1 group-hover:text-primary transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-sm text-muted-foreground line-clamp-2 mt-1">
                    {item.description}
                  </p>
                </div>

                <div className="flex flex-col gap-2 text-xs text-muted-foreground pt-2 border-t border-border/50">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5" />
                    <span className="line-clamp-1">{item.location}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5" />
                    {new Date(item.created_at).toLocaleDateString()}
                  </div>

                  {item.name && (
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-xs">Posted by {item.name}</span>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 flex-wrap">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      item.status === "lost"
                        ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200"
                        : item.status === "found"
                          ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200"
                          : "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200"
                    }`}
                  >
                    {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                  </span>
                  {item.category && (
                    <span className="rounded-full px-3 py-1 text-xs font-medium bg-muted/50 border border-border/50">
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
      <Card className="rounded-xl border-2 border-primary/20 bg-linear-to-br from-primary/10 to-transparent p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Lost & Found</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Help find lost items and reunite them with owners
            </p>
          </div>
          <Link href="/lost-and-found/post">
            <Button className="gap-2 rounded-lg">
              <Plus className="h-4 w-4" />
              Post Item
            </Button>
          </Link>
        </div>
      </Card>

      {/* Filters */}
      <Card className="rounded-xl border-border/50 bg-card/50 p-6">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Search</label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search items..."
                defaultValue={params.search}
                className="pl-10 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Status</label>
            <Select defaultValue={params.status || "all"}>
              <SelectTrigger className="w-full rounded-lg">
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
            <label className="text-sm font-medium">Category</label>
            <Select defaultValue={params.category || "all"}>
              <SelectTrigger className="w-full rounded-lg">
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
              className="w-full gap-2 rounded-lg"
            >
              <Filter className="h-4 w-4" />
              Apply Filters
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
