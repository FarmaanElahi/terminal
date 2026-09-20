import type React from "react";
import { isSortActive, type ScreenerColumn, type ScreenerSort } from "./types.js";

export interface SortChipProps {
  sort: ScreenerSort;
  columns: ScreenerColumn[];
  flaggedCount: number;
  onClearTier: (tier: "flagged" | "column") => void;
}

/**
 * Status bar breadcrumb / chip displaying active multi-tier sort state
 * (Flagged partition tier and Column sort tier) with clear buttons.
 */
export function SortChip({
  sort,
  columns,
  flaggedCount,
  onClearTier,
}: SortChipProps): React.ReactElement | null {
  if (!isSortActive(sort)) return null;

  const colLabel =
    sort.column === null
      ? null
      : (columns.find((c) => c.id === sort.column?.columnId)?.label ??
        sort.column.columnId);

  return (
    <span className="flex items-center gap-1">
      {sort.flagged !== null ? (
        <button
          type="button"
          onClick={() => onClearTier("flagged")}
          title="Grouping flagged and unflagged rows — click to clear"
          className="cursor-pointer rounded px-1 py-0.5 text-primary hover:bg-muted/60"
        >
          {sort.flagged === "asc" ? "Flagged first" : "Unflagged first"}
          {flaggedCount > 0 ? (
            <span className="ml-1 font-tabular tabular-nums opacity-70">
              ({flaggedCount})
            </span>
          ) : null}
          <span className="ml-1 opacity-60">×</span>
        </button>
      ) : null}
      {sort.flagged !== null && sort.column !== null ? (
        <span aria-hidden className="opacity-50">
          ›
        </span>
      ) : null}
      {sort.column !== null ? (
        <button
          type="button"
          onClick={() => onClearTier("column")}
          title={
            sort.flagged !== null
              ? "Ordering within each group — click to clear"
              : "Sort column — click to clear"
          }
          className="cursor-pointer rounded px-1 py-0.5 hover:bg-muted/60"
        >
          {colLabel}
          <span className="ml-0.5">
            {sort.column.direction === "asc" ? "↑" : "↓"}
          </span>
          <span className="ml-1 opacity-60">×</span>
        </button>
      ) : null}
    </span>
  );
}
