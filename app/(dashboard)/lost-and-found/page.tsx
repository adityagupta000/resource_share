import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { getPrivateFileReference } from "@/lib/private-file-reference";
import { Search, Plus, MapPin, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { query } from "@/lib/database/client";
import { getUser } from "@/lib/auth/server";
import { LostAndFoundFilters } from "@/components/lost-and-found/lost-and-found-filters";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";
import { escapeLikePattern } from "@/lib/sanitize";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import {
  getPreviewLostItemImageReference,
  previewLostItems,
} from "@/lib/preview/fixtures";

export const dynamic = "force-dynamic";

async function LostAndFoundContent({
  userId,
  isPreview,
  searchTerm,
  status,
  category,
  page: requestedPageValue,
  pageSize: requestedPageSizeValue,
}: {
  userId: string;
  isPreview: boolean;
  searchTerm?: string;
  status?: string;
  category?: string;
  page?: string;
  pageSize?: string;
}) {
  try {
    let totalCount: number;
    let currentPage: number;
    let pageSize: number;
    let totalPages: number;
    let items: typeof previewLostItems;
    if (isPreview) {
      const filtered = previewLostItems
        .filter((item) => !status || status === "all" || item.status === status)
        .filter((item) => !category || category === "all" || item.category === category)
        .filter((item) => {
          const search = searchTerm?.toLocaleLowerCase();
          return (
            !search ||
            item.title.toLocaleLowerCase().includes(search) ||
            item.description.toLocaleLowerCase().includes(search)
          );
        });
      totalCount = filtered.length;
      const requestedPage = Number(requestedPageValue);
      currentPage =
        Number.isSafeInteger(requestedPage) && requestedPage > 0
          ? requestedPage
          : 1;
      const requestedPageSize = Number(requestedPageSizeValue);
      pageSize =
        Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
          ? Math.min(requestedPageSize, 50)
          : 12;
      totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      currentPage = Math.min(currentPage, totalPages);
      items = filtered.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
      );
    } else {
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
        `(li.title ILIKE $${filterParams.length + 1} ESCAPE chr(92) OR li.description ILIKE $${filterParams.length + 1} ESCAPE chr(92))`,
      );
      filterParams.push(`%${escapeLikePattern(searchTerm)}%`);
    }

    const whereClause = `WHERE ${filters.join(" AND ")}`;
    const countResult = await query(
      `SELECT COUNT(*) AS count FROM lost_items li ${whereClause}`,
      filterParams,
    );
    totalCount = Number(countResult.rows[0]?.count || 0);
    const requestedPage = Number(requestedPageValue);
    const page =
      Number.isSafeInteger(requestedPage) && requestedPage > 0
        ? requestedPage
        : 1;
    const requestedPageSize = Number(requestedPageSizeValue);
    pageSize =
      Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
        ? Math.min(requestedPageSize, 50)
        : 12;
    totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    currentPage = Math.min(page, totalPages);
    const queryParams = [
      ...filterParams,
      userId,
      pageSize,
      (currentPage - 1) * pageSize,
    ];

    const result = await query(
      `SELECT
        li.*,
        p.name,
        p.profile_picture,
        COALESCE(owner_pending.pending_count, 0) AS pending_claim_count
      FROM lost_items li
      LEFT JOIN profiles p ON li.user_id = p.id
      LEFT JOIN (
        SELECT c.item_id, COUNT(*) AS pending_count
        FROM claims c
        JOIN lost_items owned_item ON owned_item.id = c.item_id
        WHERE owned_item.user_id = $${filterParams.length + 1}
          AND c.claim_status = 'pending'
        GROUP BY c.item_id
      ) owner_pending ON owner_pending.item_id = li.id
      ${whereClause}
      ORDER BY li.created_at DESC, li.id ASC
      LIMIT $${filterParams.length + 2} OFFSET $${filterParams.length + 3}`,
      queryParams,
    );
    items = result.rows;
    }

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
          {items.map((item) => {
            const imageReference =
              getPrivateFileReference(item.item_image_url) ??
              (isPreview
                ? getPreviewLostItemImageReference(item.item_image_url)
                : null);
            return (
              <Link key={item.id} href={`/lost-and-found/${item.id}`}>
                <Card className="rounded-xl border-border/50 bg-card/50 overflow-hidden hover:border-primary/50 hover:shadow-lg transition-all group">
                  {imageReference && (
                    <div className="relative h-48 w-full bg-muted overflow-hidden flex items-center justify-center">
                      <Image
                        src={imageReference}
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
                      {item.user_id === userId &&
                        Number(item.pending_claim_count) > 0 && (
                          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                            {item.pending_claim_count} pending
                          </span>
                        )}
                    </div>
                  </div>
                </Card>
              </Link>
            );
          })}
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
    logSafeError("lost_item.page_load.failed", error, {
      operation: "load_lost_items_page",
      stage: "database_read",
      errorCategory: getSafeErrorCategory(error),
    });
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
  const { user } = await getUser();
  if (!user) return null;

  const params = await searchParams;

  return (
    <div className="space-y-6">
      <DashboardPageHeader
        title="Lost & Found"
        description="Help find lost items and reunite them with owners"
        actions={
          <Button asChild>
            <Link href="/lost-and-found/post">
              <Plus className="mr-2 h-4 w-4" />
              Post Item
            </Link>
          </Button>
        }
      />

      {/* Filters */}
      <LostAndFoundFilters />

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
          userId={user.id}
          isPreview={user.isPreview === true}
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
