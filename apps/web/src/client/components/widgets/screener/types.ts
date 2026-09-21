/**
 * Screener column model — internal to the screener widget.
 *
 * Supports:
 *   - `builtin` — fixed mapping from quote/static fields (Symbol, Last,
 *     Chg %, Volume, Name). Driven live by WebSocket quotes.
 *   - `formula` — user-authored expressions (e.g. `RSI(14)`, `C/MINC20`),
 *     evaluated by `@terminal/shared` against the bars cache.
 *   - `condition` — boolean expressions (✓ / ✗).
 *   - `scan` — TV scanner fields (sector, industry, country, etc.).
 *
 * Zero non-null assertions (!).
 */

export interface ColumnFormat {
  /** Display digit count. */
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Short-number rendering: "india" (L / Cr) or "us" (K / M / B). */
  numberFormat?: "india" | "us";
  showPositiveSign?: boolean;
  color?: string;
  positiveColor?: string;
  negativeColor?: string;

  compact?: boolean;
  coloured?: boolean;
}

export type FilterState = "off" | "active" | "inactive";
export type FilterOp = "gt" | "lt";

export interface ColumnFilter {
  state: FilterState;
  op?: FilterOp;
  params?: number[];
}

export type BuiltinField =
  | "symbol"
  | "name"
  | "last"
  | "chg_pct"
  | "chg_abs"
  | "volume";

interface BaseColumn {
  readonly id: string;
  label: string;
  visible?: boolean;
  filter?: ColumnFilter;
  width?: number;
  format?: ColumnFormat;
}

export interface BuiltinColumn extends BaseColumn {
  readonly kind: "builtin";
  readonly field: BuiltinField;
}

export type TrueWhen = "now" | "x_bar_ago" | "within_last";

export interface FormulaColumn extends BaseColumn {
  readonly kind: "formula";
  formula: string;
  timeframe: string;
  trueWhen?: "now" | "x_bar_ago";
  trueWhenParam?: number;
  barAgo?: number;
}

export interface ConditionColumn extends BaseColumn {
  readonly kind: "condition";
  formula: string;
  timeframe: string;
  trueWhen?: TrueWhen;
  trueWhenParam?: number;
  barAgo?: number;
}

export interface ScanColumn extends BaseColumn {
  readonly kind: "scan";
  field: string;
}

export type ScreenerColumn =
  | BuiltinColumn
  | FormulaColumn
  | ConditionColumn
  | ScanColumn;

const BUILTIN_DEFAULT_LABELS: Record<BuiltinField, string> = {
  symbol: "Symbol",
  name: "Name",
  last: "Last",
  chg_pct: "Chg %",
  chg_abs: "Chg",
  volume: "Volume",
};

export function columnSource(col: ScreenerColumn): string {
  if (col.kind === "formula" || col.kind === "condition") {
    const tag = col.kind === "condition" ? "if " : "";
    const tw = col.trueWhen;
    const n = col.trueWhenParam ?? 1;
    const whenStr =
      tw === "x_bar_ago"
        ? ` · ${n} bar${n === 1 ? "" : "s"} ago`
        : tw === "within_last"
          ? ` · in last ${n} bar${n === 1 ? "" : "s"}`
          : "";
    return `${tag}${col.formula}  ·  ${col.timeframe}${whenStr}`;
  }
  if (col.kind === "scan") return `scan: ${col.field}`;
  return `builtin: ${col.field}`;
}

export type ColumnValue = number | string | boolean | null;

export const DEFAULT_COLUMNS: ScreenerColumn[] = [
  {
    id: "_sym",
    kind: "builtin",
    field: "symbol",
    label: BUILTIN_DEFAULT_LABELS.symbol,
    visible: true,
  },
  {
    id: "_last",
    kind: "builtin",
    field: "last",
    label: BUILTIN_DEFAULT_LABELS.last,
    visible: true,
    format: { decimals: 2 },
  },
  {
    id: "_chg",
    kind: "builtin",
    field: "chg_pct",
    label: BUILTIN_DEFAULT_LABELS.chg_pct,
    visible: true,
    format: {
      decimals: 2,
      suffix: "%",
      positiveColor: "#10b981",
      negativeColor: "#ef4444",
    },
  },
  {
    id: "_vol",
    kind: "builtin",
    field: "volume",
    label: BUILTIN_DEFAULT_LABELS.volume,
    visible: true,
    format: { decimals: 0, numberFormat: "us" },
  },
  {
    id: "_name",
    kind: "builtin",
    field: "name",
    label: BUILTIN_DEFAULT_LABELS.name,
    visible: true,
  },
];

export function columnLabel(col: ScreenerColumn): string {
  if (col.label !== undefined && col.label.length > 0) return col.label;
  if (col.kind === "builtin") return BUILTIN_DEFAULT_LABELS[col.field];
  return "Untitled";
}

export function isColumnVisible(col: ScreenerColumn): boolean {
  return col.visible !== false;
}

export function isNumericColumnDef(col: ScreenerColumn): boolean {
  if (col.kind === "formula") return true;
  if (col.kind === "condition") return false;
  if (col.kind === "scan") {
    if (col.format?.decimals !== undefined) return true;
    const cat = SCAN_COLUMN_CATALOG.find((f) => f.field === col.field);
    return cat !== undefined ? cat.kind === "number" || cat.kind === "percent" : true;
  }
  return (
    col.field === "last" ||
    col.field === "chg_pct" ||
    col.field === "chg_abs" ||
    col.field === "volume"
  );
}

export function isBooleanColumnDef(col: ScreenerColumn): boolean {
  return col.kind === "condition";
}

export interface ScanFieldDef {
  field: string;
  label: string;
  kind: "number" | "percent" | "string";
  defaultFormat?: ColumnFormat;
}

export const SCAN_COLUMN_CATALOG: readonly ScanFieldDef[] = [
  // Identity / classification
  { field: "name", label: "Symbol Code", kind: "string" },
  { field: "description", label: "Company", kind: "string" },
  { field: "type", label: "Type", kind: "string" },
  { field: "sector", label: "Sector", kind: "string" },
  { field: "industry", label: "Industry", kind: "string" },
  { field: "country", label: "Country", kind: "string" },

  // Price / market snapshot
  {
    field: "close",
    label: "Last (scan)",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
  {
    field: "change",
    label: "Chg %",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%", coloured: true },
  },
  {
    field: "change_abs",
    label: "Chg",
    kind: "number",
    defaultFormat: { decimals: 2, coloured: true },
  },
  {
    field: "volume",
    label: "Volume",
    kind: "number",
    defaultFormat: { decimals: 0, compact: true },
  },
];

export function lookupScanField(field: string): ScanFieldDef | undefined {
  return SCAN_COLUMN_CATALOG.find((c) => c.field === field);
}

export type SortDirection = "asc" | "desc";

export interface SortState {
  columnId: string;
  direction: SortDirection;
}

export const FLAGGED_SORT_ID = "__flagged";

export interface ScreenerSort {
  flagged: SortDirection | null;
  column: SortState | null;
}

export const EMPTY_SORT: ScreenerSort = { flagged: null, column: null };

export function isSortActive(sort: ScreenerSort): boolean {
  return sort.flagged !== null || sort.column !== null;
}

export function nextSort(
  current: SortState | null,
  columnId: string,
): SortState | null {
  if (current === null || current.columnId !== columnId) {
    return { columnId, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { columnId, direction: "desc" };
  }
  return null;
}

export function resolveColumns(raw: unknown): ScreenerColumn[] {
  if (!Array.isArray(raw)) return DEFAULT_COLUMNS;
  const out: ScreenerColumn[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const c = item as Partial<ScreenerColumn> & Record<string, unknown>;

    const id = typeof c.id === "string" ? c.id : null;
    if (id === null) continue;
    const visible = c.visible === false ? false : true;
    const filter = normalizeFilter(c.filter);
    const format = c.format as ColumnFormat | undefined;
    const width = typeof c.width === "number" ? c.width : undefined;

    if (c.kind === "builtin" && typeof c.field === "string") {
      const field = c.field as BuiltinField;
      const label =
        typeof c.label === "string" && c.label.length > 0
          ? c.label
          : BUILTIN_DEFAULT_LABELS[field];
      out.push({ id, kind: "builtin", field, label, visible, filter, format, width });
    } else if (
      c.kind === "formula" &&
      typeof c.formula === "string" &&
      typeof c.timeframe === "string"
    ) {
      const label =
        typeof c.label === "string" && c.label.length > 0
          ? c.label
          : "Untitled formula";
      const trueWhen =
        c.trueWhen === "now" || c.trueWhen === "x_bar_ago"
          ? (c.trueWhen as "now" | "x_bar_ago")
          : undefined;
      const trueWhenParam =
        typeof c.trueWhenParam === "number" ? c.trueWhenParam : undefined;
      out.push({
        id,
        kind: "formula",
        label,
        formula: c.formula,
        timeframe: c.timeframe,
        trueWhen,
        trueWhenParam,
        visible,
        filter,
        format,
        width,
      });
    } else if (
      c.kind === "condition" &&
      typeof c.formula === "string" &&
      typeof c.timeframe === "string"
    ) {
      const label =
        typeof c.label === "string" && c.label.length > 0
          ? c.label
          : "Untitled condition";
      const trueWhen =
        c.trueWhen === "now" ||
        c.trueWhen === "x_bar_ago" ||
        c.trueWhen === "within_last"
          ? (c.trueWhen as TrueWhen)
          : undefined;
      const trueWhenParam =
        typeof c.trueWhenParam === "number" ? c.trueWhenParam : undefined;
      out.push({
        id,
        kind: "condition",
        label,
        formula: c.formula,
        timeframe: c.timeframe,
        trueWhen,
        trueWhenParam,
        visible,
        filter,
        format,
        width,
      });
    } else if (c.kind === "scan" && typeof c.field === "string") {
      const label =
        typeof c.label === "string" && c.label.length > 0
          ? c.label
          : c.field;
      out.push({
        id,
        kind: "scan",
        label,
        field: c.field,
        visible,
        filter,
        format,
        width,
      });
    }
  }
  return out.length > 0 ? out : DEFAULT_COLUMNS;
}

function normalizeFilter(raw: unknown): ColumnFilter | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Partial<ColumnFilter>;
  const state =
    r.state === "active" || r.state === "inactive" ? r.state : "off";
  const op = r.op === "gt" || r.op === "lt" ? r.op : undefined;
  const params = Array.isArray(r.params)
    ? r.params.filter((n): n is number => typeof n === "number")
    : undefined;
  return { state, op, params };
}

function resolveColumnSort(raw: unknown): SortState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Partial<SortState>;
  if (typeof s.columnId !== "string") return null;
  if (s.direction !== "asc" && s.direction !== "desc") return null;
  return { columnId: s.columnId, direction: s.direction };
}

export function resolveSort(raw: unknown): ScreenerSort {
  if (typeof raw !== "object" || raw === null) return { ...EMPTY_SORT };

  const o = raw as Record<string, unknown>;
  if ("flagged" in o || "column" in o) {
    return {
      flagged: o.flagged === "asc" || o.flagged === "desc" ? o.flagged : null,
      column: resolveColumnSort(o.column),
    };
  }

  const legacy = resolveColumnSort(raw);
  if (legacy === null) return { ...EMPTY_SORT };
  return legacy.columnId === FLAGGED_SORT_ID
    ? { flagged: legacy.direction, column: null }
    : { flagged: null, column: legacy };
}

export type BarsState = "idle" | "loading" | "loaded" | "error";

export interface QuoteData {
  lp?: number;
  chp?: number;
  volume?: number;
}

export type StaticBag = Record<string, string | number | null | undefined>;

export interface ScreenerRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
  values: Record<string, ColumnValue>;
  cellStates: Record<string, BarsState | "compile-error">;
}

