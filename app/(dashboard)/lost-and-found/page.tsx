import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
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
  page: requestedPageValue,
  pageSize: requestedPageSizeValue,
}: {
  searchTerm?: string;
  status?: string;
  category?: string;
  page?: string;
  pageSize?: string;
}) {
  try {
    const filters = ["(li.expires_at IS NULL OR li.expires_at > NOW())"];
    const filterParams: unknown[] = [];

    if (status && status !== "all") {
      filters.push(`li.status = $${filterParams.length + 1}`);
      filterParams.push(status);
    }

    if (category && category !== "all") {
      filters.push(`li.category = $${filterParams.length + 1}`);
      filterParams.push(category);
    }

    if (searchTerm) {
      filters.push(
        `(li.title ILIKE $${filterParams.length + 1} OR li.description ILIKE $${filterParams.length + 1})`,
      );
      filterParams.push(`%${searchTerm}%`);
    }

    const whereClause = `WHERE ${filters.join(" AND ")}`;
    const countResult = await query(
      `SELECT COUNT(*) AS count FROM lost_items li ${whereClause}`,
      filterParams,
    );
    const totalCount = Number(countResult.rows[0]?.count || 0);
    const requestedPage = Number(requestedPageValue);
    const page =
      Number.isSafeInteger(requestedPage) && requestedPage > 0
        ? requestedPage
        : 1;
    const requestedPageSize = Number(requestedPageSizeValue);
    const pageSize =
      Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
        ? Math.min(requestedPageSize, 50)
        : 12;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const currentPage = Math.min(page, totalPages);
    const queryParams = [
      ...filterParams,
      pageSize,
      (currentPage - 1) * pageSize,
    ];

    const result = await query(
      `SELECT
        li.*,
        p.name,
        p.profile_picture,
        p.reputation_score
      FROM lost_items li
      LEFT JOIN profiles p ON li.user_id = p.id
      ${whereClause}
      ORDER BY li.created_at DESC, li.id ASC
      LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}`,
      queryParams,
    );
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

    const pageParams = new URLSearchParams();
    if (searchTerm) pageParams.set("search", searchTerm);
    if (status && status !== "all") pageParams.set("status", status);
    if (category && category !== "all") pageParams.set("category", category);
    pageParams.set("pageSize", String(pageSize));
    const getPageHref = (pageNumber: number) => {
      const params = new URLSearchParams(pageParams);
      params.set("page", String(pageNumber));
      return `/lost-and-found?${params.toString()}`;
    };

    return (
      <div className="space-y-6">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Link key={item.id} href={`/lost-and-found/${item.id}`}>
              <Card className="rounded-xl border-border/50 bg-card/50 overflow-hidden hover:border-primary/50 hover:shadow-lg transition-all group">
                {item.item_image_url && (
                  <div className="relative h-48 w-full bg-muted overflow-hidden flex items-center justify-center">
                    <Image
                      src={item.item_image_url || "/placeholder.svg"}
                      alt={item.title}
                      fill
                      unoptimized
                      className="object-contain group-hover:scale-105 transition-transform duration-300"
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

        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {(currentPage - 1) * pageSize + 1} to{" "}
              {Math.min(currentPage * pageSize, totalCount)} of {totalCount} items
            </p>
            <div className="flex gap-2">
              <Link
                className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
                href={getPageHref(currentPage - 1)}
                aria-disabled={currentPage === 1}
                tabIndex={currentPage === 1 ? -1 : undefined}
              >
                Previous
              </Link>
              <Link
                className="rounded-md border px-3 py-2 text-sm aria-disabled:pointer-events-none aria-disabled:opacity-50"
                href={getPageHref(currentPage + 1)}
                aria-disabled={currentPage === totalPages}
                tabIndex={currentPage === totalPages ? -1 : undefined}
              >
                Next
              </Link>
            </div>
          </div>
        )}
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
    page?: string;
    pageSize?: string;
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
        <form method="get" className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Search</label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search items..."
                defaultValue={params.search}
                name="search"
                className="pl-10 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Status</label>
            <Select name="status" defaultValue={params.status || "all"}>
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
            <Select name="category" defaultValue={params.category || "all"}>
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
              type="submit"
              variant="outline"
              className="w-full gap-2 rounded-lg"
            >
              <Filter className="h-4 w-4" />
              Apply Filters
            </Button>
        </div>
        </form>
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
          page={params.page}
          pageSize={params.pageSize}
        />
      </Suspense>
    </div>
  );
}
