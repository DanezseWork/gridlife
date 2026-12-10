"use client";

import { useCallback, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectPicker } from "@/components/select-picker";
import { cn } from "@/lib/utils";

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export function useTablePagination<T>(
  items: T[],
  resetDeps: unknown[] = [],
  initialPageSize: number = DEFAULT_PAGE_SIZE_OPTIONS[0],
) {
  const [pageSize, setPageSize] = useState(initialPageSize);
  const resetKey = JSON.stringify([pageSize, ...resetDeps]);
  const [pageState, setPageState] = useState<{ page: number; key: string }>({
    page: 1,
    key: resetKey,
  });

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = pageState.key === resetKey ? pageState.page : 1;
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const setPage = useCallback(
    (next: number | ((prev: number) => number)) => {
      setPageState((prev) => {
        const base = prev.key === resetKey ? prev.page : 1;
        const resolved = typeof next === "function" ? next(base) : next;
        return { page: resolved, key: resetKey };
      });
    },
    [resetKey],
  );

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    paginatedItems,
  };
}

interface TablePaginationProps {
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  className?: string;
}

export function TablePagination({
  totalItems,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  className,
}: TablePaginationProps) {
  if (totalItems === 0) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t border-[var(--color-border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs opacity-60 sm:text-sm">
        <span>
          Showing {start}–{end} of {totalItems}
        </span>
        <label className="inline-flex items-center gap-2">
          <span>Rows</span>
          <SelectPicker
            value={String(pageSize)}
            onChange={(value) => onPageSizeChange(Number(value))}
            aria-label="Rows per page"
            className="min-h-9 w-auto px-2 py-1 text-xs sm:min-h-9 sm:text-sm"
            options={pageSizeOptions.map((option) => ({
              value: String(option),
              label: String(option),
            }))}
          />
        </label>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="min-h-9 gap-1"
        >
          <ChevronLeft className="h-4 w-4" />
          Prev
        </Button>
        <span className="min-w-24 text-center text-xs opacity-60 sm:text-sm">
          Page {page} of {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="min-h-9 gap-1"
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
