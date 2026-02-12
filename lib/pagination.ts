/**
 * Pagination Utilities
 * Handles pagination logic for admin dashboard tables
 */

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/**
 * Calculate pagination offsets
 */
export function calculatePaginationOffset(page: number, limit: number = 50) {
  const offset = Math.max(0, (page - 1) * limit);
  return { offset, limit };
}

/**
 * Create paginated response
 */
export function createPaginatedResponse<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResponse<T> {
  const totalPages = Math.ceil(total / limit);

  return {
    data,
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

/**
 * Get page numbers for pagination UI
 */
export function getPageNumbers(
  currentPage: number,
  totalPages: number,
  siblingCount: number = 1,
) {
  const totalPageNumbers = siblingCount + 5; // 1 + left sibling + current + right sibling + 2 (first and last)

  if (totalPages <= totalPageNumbers) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const leftSiblingIndex = Math.max(currentPage - siblingCount, 1);
  const rightSiblingIndex = Math.min(currentPage + siblingCount, totalPages);

  const showLeftDots = leftSiblingIndex > 2;
  const showRightDots = rightSiblingIndex < totalPages - 2;

  const leftRange = Array.from(
    { length: rightSiblingIndex - leftSiblingIndex + 1 },
    (_, i) => leftSiblingIndex + i,
  );

  const pages: (number | string)[] = [1];

  if (showLeftDots) {
    pages.push("...");
  } else if (leftSiblingIndex > 1) {
    pages.push(2);
  }

  pages.push(...leftRange);

  if (showRightDots) {
    pages.push("...");
  } else if (rightSiblingIndex < totalPages - 1) {
    pages.push(totalPages - 1);
  }

  pages.push(totalPages);

  return pages;
}
