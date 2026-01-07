// hooks/use-pagination.ts
"use client";

import { useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";

interface PaginationOptions {
  defaultPageSize?: number;
  defaultPage?: number;
}

interface PaginationResult {
  currentPage: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  nextPage: () => void;
  prevPage: () => void;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/**
 * Cursor-based pagination hook for Supabase queries
 */
export function useCursorPagination<T>(
  items: T[],
  options: PaginationOptions = {}
): PaginationResult & { paginatedItems: T[] } {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { defaultPageSize = 20, defaultPage = 1 } = options;

  const currentPage = parseInt(
    searchParams.get("page") || String(defaultPage),
    10
  );
  const pageSize = parseInt(
    searchParams.get("pageSize") || String(defaultPageSize),
    10
  );

  const totalItems = items.length;
  const totalPages = Math.ceil(totalItems / pageSize);

  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  const paginatedItems = items.slice(startIndex, endIndex);

  const updateParams = useCallback(
    (page: number, size: number) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("page", String(page));
      params.set("pageSize", String(size));
      router.push(`?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const setPage = useCallback(
    (page: number) => {
      const validPage = Math.max(1, Math.min(page, totalPages));
      updateParams(validPage, pageSize);
    },
    [updateParams, pageSize, totalPages]
  );

  const setPageSize = useCallback(
    (size: number) => {
      updateParams(1, size); // Reset to page 1 when changing page size
    },
    [updateParams]
  );

  const nextPage = useCallback(() => {
    if (currentPage < totalPages) {
      setPage(currentPage + 1);
    }
  }, [currentPage, totalPages, setPage]);

  const prevPage = useCallback(() => {
    if (currentPage > 1) {
      setPage(currentPage - 1);
    }
  }, [currentPage, setPage]);

  return {
    paginatedItems,
    currentPage,
    pageSize,
    setPage,
    setPageSize,
    nextPage,
    prevPage,
    hasNextPage: currentPage < totalPages,
    hasPrevPage: currentPage > 1,
    totalPages,
    startIndex,
    endIndex,
  };
}

/**
 * Infinite scroll pagination hook
 */
export function useInfiniteScroll(
  loadMore: () => Promise<void>,
  hasMore: boolean
) {
  const [isLoading, setIsLoading] = useState(false);

  const handleLoadMore = useCallback(async () => {
    if (isLoading || !hasMore) return;

    setIsLoading(true);
    try {
      await loadMore();
    } catch (error) {
      console.error("Failed to load more:", error);
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, hasMore, loadMore]);

  return {
    isLoading,
    handleLoadMore,
    hasMore,
  };
}
