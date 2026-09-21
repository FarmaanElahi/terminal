/**
 * Pure helper for sorting and paginating evaluated screener rows.
 * Zero non-null assertions (!).
 */

import type { ScanResultRow } from "./types.js";

export interface PagedResult {
  total: number;
  rows: ScanResultRow[];
}

export function sortAndPaginate(
  rows: ReadonlyArray<ScanResultRow>,
  columnOrder: ReadonlyArray<string> = [],
  sort?: { by: string; order?: "asc" | "desc" },
  page?: { offset: number; limit: number },
): PagedResult {
  const total = rows.length;
  let sorted = [...rows];

  if (sort && sort.by) {
    const field = sort.by;
    const isDesc = sort.order === "desc";
    const colIdx = field === "symbol" ? -1 : columnOrder.indexOf(field);

    if (field === "symbol" || colIdx >= 0) {
      sorted.sort((a, b) => {
        if (field === "symbol") {
          return isDesc ? b.symbol.localeCompare(a.symbol) : a.symbol.localeCompare(b.symbol);
        }

        const valA = a.values[colIdx];
        const valB = b.values[colIdx];

        // Nulls always placed at the end
        if (valA === null || valA === undefined) return 1;
        if (valB === null || valB === undefined) return -1;

        if (typeof valA === "number" && typeof valB === "number") {
          return isDesc ? valB - valA : valA - valB;
        }

        if (typeof valA === "boolean" && typeof valB === "boolean") {
          const numA = valA ? 1 : 0;
          const numB = valB ? 1 : 0;
          return isDesc ? numB - numA : numA - numB;
        }

        const strA = String(valA);
        const strB = String(valB);
        return isDesc ? strB.localeCompare(strA) : strA.localeCompare(strB);
      });
    }
  }

  if (!page) {
    return {
      total,
      rows: sorted,
    };
  }

  const offset = Math.max(0, page.offset ?? 0);
  const limit = Math.max(1, page.limit ?? total);
  const pagedRows = sorted.slice(offset, offset + limit);

  return {
    total,
    rows: pagedRows,
  };
}
