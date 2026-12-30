"use client";

import { useMemo, useState, type ReactNode } from "react";
import { EmptyState } from "./empty-state.js";
import { cn } from "./utils.js";

export interface DataTableColumn<T> {
  readonly key: string;
  readonly header: string;
  readonly sortable?: boolean;
  readonly align?: "left" | "center" | "right";
  readonly cell: (row: T) => ReactNode;
  readonly sortValue?: (row: T) => string | number;
}

export interface DataTableProps<T> {
  readonly rows: ReadonlyArray<T>;
  readonly columns: ReadonlyArray<DataTableColumn<T>>;
  readonly getRowKey: (row: T) => string;
  readonly caption?: string;
  readonly searchPlaceholder?: string;
  readonly filterRow?: (row: T, query: string) => boolean;
  readonly pageSize?: number;
  readonly emptyTitle?: string;
  readonly emptyDescription?: string;
  readonly className?: string;
}

/**
 * Lightweight, zero-dependency DropX-style DataTable with optional client search,
 * sorting, and pagination. Use TanStack Table for server-paginated large datasets.
 */
export function DataTable<T>({
  rows,
  columns,
  getRowKey,
  caption,
  searchPlaceholder = "Search...",
  filterRow,
  pageSize = 10,
  emptyTitle = "No records found",
  emptyDescription,
  className,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const processed = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const filtered =
      trimmed && filterRow ? rows.filter((row) => filterRow(row, trimmed)) : [...rows];

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col?.sortValue) {
        const getVal = col.sortValue;
        filtered.sort((a, b) => {
          const av = getVal(a);
          const bv = getVal(b);
          const cmp =
            typeof av === "number" && typeof bv === "number"
              ? av - bv
              : String(av).localeCompare(String(bv));
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }
    return filtered;
  }, [rows, columns, query, filterRow, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(processed.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = processed.slice((safePage - 1) * pageSize, safePage * pageSize);

  function toggleSort(key: string) {
    setPage(1);
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortKey(null);
      setSortDir("asc");
    }
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-[18px] border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface,#ffffff)] shadow-[0_14px_34px_-24px_rgba(190,24,93,0.2)]",
        className,
      )}
    >
      {filterRow ? (
        <div className="border-b border-[var(--border-subtle,#e5e7eb)] p-4">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-9 w-full max-w-sm rounded-xl border border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface-muted,#f3f4f6)] px-3.5 text-sm text-[var(--foreground,#111827)] placeholder:text-[var(--text-muted,#6b7280)]/75 focus-visible:border-[var(--wgms-primary,#be185d)] focus-visible:bg-[var(--surface,#ffffff)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring,#be185d)]"
          />
        </div>
      ) : null}

      {pageRows.length === 0 ? (
        <div className="p-4">
          <EmptyState title={emptyTitle} description={emptyDescription} />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead className="border-b border-[var(--border-subtle,#e5e7eb)] bg-[var(--surface-muted,#f3f4f6)] text-[length:var(--text-caption,0.8125rem)] font-semibold tracking-wider text-[var(--text-muted,#6b7280)] uppercase">
              <tr>
                {columns.map((col) => {
                  const isSorted = sortKey === col.key;
                  const alignClass =
                    col.align === "right"
                      ? "text-right"
                      : col.align === "center"
                        ? "text-center"
                        : "text-left";
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={
                        isSorted ? (sortDir === "asc" ? "ascending" : "descending") : undefined
                      }
                      className={cn("px-4 py-3 whitespace-nowrap", alignClass)}
                    >
                      {col.sortable && col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex cursor-pointer items-center gap-1 uppercase hover:text-[var(--wgms-primary,#be185d)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring,#be185d)]"
                        >
                          {col.header}
                          <span aria-hidden="true">
                            {isSorted ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
                          </span>
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className="border-b border-[var(--border-subtle,#e5e7eb)] transition-colors last:border-b-0 hover:bg-[var(--surface-muted,#f3f4f6)]/60"
                >
                  {columns.map((col) => {
                    const alignClass =
                      col.align === "right"
                        ? "text-right"
                        : col.align === "center"
                          ? "text-center"
                          : "text-left";
                    return (
                      <td
                        key={col.key}
                        className={cn("px-4 py-3 text-[var(--foreground,#111827)]", alignClass)}
                      >
                        {col.cell(row)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between border-t border-[var(--border-subtle,#e5e7eb)] px-4 py-3 text-xs text-[var(--text-muted,#6b7280)]">
          <span>
            Page {safePage} of {totalPages} ({processed.length} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="cursor-pointer rounded-lg border border-[var(--border-subtle,#e5e7eb)] px-3 py-1 font-semibold text-[var(--foreground,#111827)] hover:bg-[var(--surface-muted,#f3f4f6)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="cursor-pointer rounded-lg border border-[var(--border-subtle,#e5e7eb)] px-3 py-1 font-semibold text-[var(--foreground,#111827)] hover:bg-[var(--surface-muted,#f3f4f6)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
