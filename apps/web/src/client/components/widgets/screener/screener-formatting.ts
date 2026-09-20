/**
 * Screener Table Formatting and Layout Utilities.
 *
 * Provides pure functions for column width calculation, numerical/text value formatting,
 * color classification, and cell state representations.
 */

import type { BarsState } from "./bars-cache";
import type { ColumnFormat, ColumnValue, ScreenerColumn } from "./types";

export const MIN_COLUMN_WIDTH = 40;
export const RIBBON_COLUMN_WIDTH = 18;
export const ROW_HEIGHT = 28;
export const OVERSCAN = 15;

/**
 * Returns default width in pixels for a column based on its field kind or role.
 */
export function defaultColumnWidth(col: ScreenerColumn): number {
  if (col.kind === "builtin") {
    switch (col.field) {
      case "symbol":
        return 120;
      case "name":
        return 220;
      case "last":
      case "chg_pct":
      case "chg_abs":
        return 80;
      case "volume":
        return 100;
    }
  }
  if (col.kind === "condition") return 70;
  return 110;
}

/**
 * Computes the effective pixel width of a column, respecting minimum width limits.
 */
export function effectiveColumnWidth(col: ScreenerColumn): number {
  if (typeof col.width === "number" && col.width >= MIN_COLUMN_WIDTH) {
    return col.width;
  }
  return defaultColumnWidth(col);
}

/**
 * Determines whether a column represents numeric data (right-aligned).
 */
export function isNumericColumn(col: ScreenerColumn): boolean {
  if (col.kind === "formula") return true;
  if (col.kind === "condition") return false;
  if (col.kind === "scan") {
    return col.format?.decimals !== undefined;
  }
  return (
    col.field === "last" ||
    col.field === "chg_pct" ||
    col.field === "chg_abs" ||
    col.field === "volume"
  );
}

/**
 * Formats a raw cell value according to column format specifications,
 * supporting US and Indian numbering notation, decimal precision, prefix, suffix, and positive sign.
 */
export function formatValue(
  v: ColumnValue | undefined,
  fmt: ColumnFormat | undefined,
): string {

  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "✓" : "✗";
  if (typeof v === "string") return v;

  const decimals = fmt?.decimals ?? 2;
  const shortStyle: "us" | "india" | undefined =
    fmt?.numberFormat ?? (fmt?.compact === true ? "us" : undefined);

  let body: string;
  if (shortStyle === "us") {
    const abs = Math.abs(v);
    if (abs >= 1e9) body = (v / 1e9).toFixed(2) + "B";
    else if (abs >= 1e6) body = (v / 1e6).toFixed(2) + "M";
    else if (abs >= 1e3) body = (v / 1e3).toFixed(1) + "K";
    else
      body = v.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
  } else if (shortStyle === "india") {
    const abs = Math.abs(v);
    if (abs >= 1e7) body = (v / 1e7).toFixed(2) + "Cr";
    else if (abs >= 1e5) body = (v / 1e5).toFixed(2) + "L";
    else
      body = v.toLocaleString("en-IN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
  } else {
    body = v.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  const sign = fmt?.showPositiveSign === true && v > 0 ? "+" : "";
  const prefix = fmt?.prefix ?? "";
  const suffix = fmt?.suffix ?? "";
  return `${sign}${prefix}${body}${suffix}`;

}

/**
 * Computes color styling classes for a numeric cell value based on positivity and format options.
 */
export function valueColourClass(
  v: ColumnValue,
  fmt: ColumnFormat | undefined,
): string {
  if (typeof v !== "number") return "";
  if (fmt === undefined) return "";
  const hasNumericColors =
    fmt.positiveColor !== undefined || fmt.negativeColor !== undefined;
  if (!hasNumericColors && fmt.coloured !== true) return "";
  if (v > 0) return "text-emerald-500";
  if (v < 0) return "text-rose-500";
  return "";
}

export interface CellStateDisplay {
  display: string;
  title: string;
  className: string;
}

/**
 * Deduplicated cell state renderer for loading, error, and pending bar states.
 */
export function formatCellState(
  cellState?: BarsState | "compile-error",
): CellStateDisplay {
  switch (cellState) {
    case "loading":
      return {
        display: "…",
        title: "loading bars",
        className: "text-muted-foreground/60",
      };
    case "error":
      return {
        display: "✗",
        title: "failed to load bars",
        className: "text-rose-500/70",
      };
    case "compile-error":
      return {
        display: "!",
        title: "formula failed to parse",
        className: "text-rose-500/70",
      };
    case "loaded":
      return {
        display: "—",
        title: "no value at last bar",
        className: "text-muted-foreground/60",
      };
    case "idle":
    default:
      return {
        display: "—",
        title: "",
        className: "text-muted-foreground/40",
      };
  }
}
