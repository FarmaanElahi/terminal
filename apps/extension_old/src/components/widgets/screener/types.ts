/**
 * Screener column model — internal to the screener widget.
 *
 * Three kinds:
 *   - `builtin` — fixed mapping from quote/static fields (Symbol, Last,
 *     Chg %, Volume, Name). Cheap, always available.
 *   - `formula` — user-authored expression (e.g. `C/MINC20`), evaluated by
 *     `@terminal/shared` at the last bar of `(symbol, timeframe)`.
 *   - `scan`    — TV scanner field (sector, market_cap_basic, P/E, etc.),
 *     fetched once via `/scan` and held as static row data.
 *
 * Each carries an `id` (stable for React keys + persistence in widget
 * settings) and an optional `format` for display.
 */

/**
 * Numeric formatting + identity. Mirrors the terminal-data webapp's per-
 * column display fields so prefs.json is shape-compatible (modulo the
 * additional discriminated `kind` we keep for typed dispatch).
 */
export interface ColumnFormat {
  /** Display digit count. `undefined` = TV-style auto. */
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /**
   * Short-number rendering. `india` = "L / Cr". `us` = "K / M / B".
   * `undefined` = full digits.
   */
  numberFormat?: "india" | "us";
  /** Show "+1.23" instead of "1.23" for upticks. */
  showPositiveSign?: boolean;
  /** Default text colour. */
  color?: string;
  /** Numeric positive colour (typically green). */
  positiveColor?: string;
  /** Numeric negative colour (typically red). */
  negativeColor?: string;

  // ── Legacy / shorthand fields (kept for back-compat with earlier prefs) ──
  /** @deprecated use `numberFormat: "us"` for the same effect. */
  compact?: boolean;
  /** @deprecated use `positiveColor` / `negativeColor`. */
  coloured?: boolean;
}

/** Filter status — same tristate as terminal-data. */
export type FilterState = "off" | "active" | "inactive";

/** Operator the filter compares the value against. */
export type FilterOp = "gt" | "lt";

/**
 * Per-column filter config.
 *
 * For numeric columns (`formula`, `scan` w/ decimals, numeric `builtin`):
 *   - `op` + `params[0]` define a threshold; `state` controls whether rows
 *     where the threshold matches are kept (`active`) or excluded (`inactive`).
 *
 * For boolean columns (`condition` kind):
 *   - `op` and `params` are ignored. `state === "active"` keeps only TRUE
 *     rows; `state === "inactive"` keeps only FALSE rows; `off` keeps both.
 */
export interface ColumnFilter {
  state: FilterState;
  op?: FilterOp;
  /** First entry = threshold. Listed for forward-compat (in_between, …). */
  params?: number[];
}

export type BuiltinField =
  | "symbol"
  | "name"
  | "last"
  | "chg_pct"
  | "chg_abs"
  | "volume";

/**
 * Fields shared by every column kind. Renames intentional duplicates from
 * terminal-data's `ColumnDef`:
 *   `display_color` → format.color
 *   `display_numeric_*` → format.*
 *   `display_column_width` → width
 *   `visible` and `filter` are top-level, same as the original.
 */
interface BaseColumn {
  readonly id: string;
  /** Column header. */
  label: string;
  /** Show in the rendered table. False = data still computed (so the filter
   * applies even when hidden) but the cell is not drawn. Default true. */
  visible?: boolean;
  /** Per-column filter config. Default { state: "off" }. */
  filter?: ColumnFilter;
  /** Pixel width in the rendered table. */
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
  /** Expression in the formula language (e.g. "C/MINC20"). */
  formula: string;
  /** TV resolution string — "1D", "1W", "60", etc. */
  timeframe: string;
  /** When to evaluate relative to the latest bar. Default "now". */
  trueWhen?: "now" | "x_bar_ago";
  /** N for x_bar_ago. Ignored when trueWhen is "now". Default 1. */
  trueWhenParam?: number;
  /** @deprecated Use trueWhen / trueWhenParam. */
  barAgo?: number;
}

/**
 * Condition column — same engine as a formula column, but the value is
 * coerced to a boolean (✓ / ✗ rendered in the cell). Numeric formulas are
 * truthy when the result is `> 0`. Used for "is in uptrend?" / "above
 * 50dma?" style indicators that you scan as binary signals.
 */
export interface ConditionColumn extends BaseColumn {
  readonly kind: "condition";
  /** Expression — same grammar as formula columns. */
  formula: string;
  timeframe: string;
  /** When to evaluate relative to the latest bar. Default "now". */
  trueWhen?: TrueWhen;
  /** N for x_bar_ago or within_last. Ignored when trueWhen is "now". Default 1. */
  trueWhenParam?: number;
  /** @deprecated Use trueWhen / trueWhenParam. */
  barAgo?: number;
}

/**
 * A column whose value is a one-shot static field from TradingView's
 * scanner — sector, market_cap_basic, P/E, etc.
 */
export interface ScanColumn extends BaseColumn {
  readonly kind: "scan";
  /** TV scanner field name (must be in `SCAN_COLUMN_CATALOG`). */
  field: string;
}

export type ScreenerColumn =
  | BuiltinColumn
  | FormulaColumn
  | ConditionColumn
  | ScanColumn;

/** Builtin label fallbacks for `columnLabel`. */
const BUILTIN_DEFAULT_LABELS: Record<BuiltinField, string> = {
  symbol: "Symbol",
  name: "Name",
  last: "Last",
  chg_pct: "Chg %",
  chg_abs: "Chg",
  volume: "Volume",
};

/** Sensible per-column "source" line for the column-list UI. */
export function columnSource(col: ScreenerColumn): string {
  if (col.kind === "formula" || col.kind === "condition") {
    const tag = col.kind === "condition" ? "if " : "";
    const tw = col.trueWhen;
    const n = col.trueWhenParam ?? 1;
    const whenStr =
      tw === "x_bar_ago" ? ` · ${n} bar${n === 1 ? "" : "s"} ago`
      : tw === "within_last" ? ` · in last ${n} bar${n === 1 ? "" : "s"}`
      : "";
    return `${tag}${col.formula}  ·  ${col.timeframe}${whenStr}`;
  }
  if (col.kind === "scan") return `scan: ${col.field}`;
  return `builtin: ${col.field}`;
}

/**
 * The value a single cell holds.
 *
 * - `number` — numeric cell (formula / scan / numeric builtin).
 * - `string` — text cell (Symbol / Name / Sector / etc.).
 * - `boolean` — condition column result (rendered ✓ / ✗).
 * - `null` — no value yet (loading, no bars, formula error, …).
 */
export type ColumnValue = number | string | boolean | null;

/** Default column set used when widget settings have none. */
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

/** Convenience: a column is visible unless explicitly set to false. */
export function isColumnVisible(col: ScreenerColumn): boolean {
  return col.visible !== false;
}

/** Convenience: numeric columns are eligible for filter / coloring. */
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

/** Convenience: condition columns render as ✓ / ✗ and filter on boolean state. */
export function isBooleanColumnDef(col: ScreenerColumn): boolean {
  return col.kind === "condition";
}

// ─── TV scanner field catalog ──────────────────────────────────────

/**
 * Curated catalog of useful TV scanner fields for screener columns.
 * Reference: https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html
 */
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
  { field: "currency", label: "Currency", kind: "string" },

  // Price / market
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
  {
    field: "average_volume_10d_calc",
    label: "Avg Vol 10D",
    kind: "number",
    defaultFormat: { decimals: 0, compact: true },
  },
  {
    field: "relative_volume_10d_calc",
    label: "Rel Vol 10D",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },

  // Cap / shares
  {
    field: "market_cap_basic",
    label: "Market Cap",
    kind: "number",
    defaultFormat: { decimals: 0, compact: true },
  },
  {
    field: "total_shares_outstanding",
    label: "Shares Out",
    kind: "number",
    defaultFormat: { decimals: 0, compact: true },
  },

  // Valuation
  {
    field: "price_earnings_ttm",
    label: "P/E (TTM)",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
  {
    field: "earnings_per_share_basic_ttm",
    label: "EPS (TTM)",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
  {
    field: "dividend_yield_recent",
    label: "Div Yield",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%" },
  },

  // Performance
  {
    field: "Perf.W",
    label: "1W Perf",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%", coloured: true },
  },
  {
    field: "Perf.1M",
    label: "1M Perf",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%", coloured: true },
  },
  {
    field: "Perf.3M",
    label: "3M Perf",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%", coloured: true },
  },
  {
    field: "Perf.Y",
    label: "1Y Perf",
    kind: "percent",
    defaultFormat: { decimals: 2, suffix: "%", coloured: true },
  },

  // Volatility
  {
    field: "Volatility.W",
    label: "Volatility 1W",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
  {
    field: "ATR",
    label: "ATR",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },

  // Indicators (server-side cheap)
  {
    field: "RSI",
    label: "RSI(14)",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
  {
    field: "Recommend.All",
    label: "TV Rating",
    kind: "number",
    defaultFormat: { decimals: 2 },
  },
];

export function lookupScanField(field: string): ScanFieldDef | undefined {
  return SCAN_COLUMN_CATALOG.find((c) => c.field === field);
}

// ─── Sort state ────────────────────────────────────────────────────

export type SortDirection = "asc" | "desc";

export interface SortState {
  /** Column id being sorted by, or null when no sort applied. */
  columnId: string;
  direction: SortDirection;
}

/**
 * Legacy synthetic column id for flagged-vs-unflagged sorting.
 *
 * Retained **only** so `resolveSort` can migrate prefs blobs written before
 * the sort became two-tier. Flagged ordering now lives in its own
 * `ScreenerSort.flagged` slot; nothing should write this id any more.
 */
export const FLAGGED_SORT_ID = "__flagged";

/**
 * Two-tier sort: a flagged/unflagged partition, then an ordering within
 * each partition.
 *
 * These were previously one slot, with `FLAGGED_SORT_ID` masquerading as a
 * column id — which made the two mutually exclusive, so choosing a column
 * silently dropped the flag grouping. Splitting them lets "unflagged first,
 * then by market cap" express what it says.
 *
 * The tiers are independent by design: clicking a column header never
 * clears the partition, and the ribbon menu never clears the column sort.
 * Each control keeps the mental model it already had.
 */
export interface ScreenerSort {
  /**
   * Partition tier. `asc` = flagged first, `desc` = unflagged first (the
   * inversion matches the menu wording). `null` = no partitioning.
   *
   * Unlike `column`, this is *sticky* — it is a mode, not a one-shot
   * reorder, so it survives the manual-mode indicator fade.
   */
  flagged: SortDirection | null;
  /** Ordering within each partition — or the sole ordering when `flagged` is null. */
  column: SortState | null;
}

/** No sort of either tier. */
export const EMPTY_SORT: ScreenerSort = { flagged: null, column: null };

export function isSortActive(sort: ScreenerSort): boolean {
  return sort.flagged !== null || sort.column !== null;
}

/**
 * Cycle through {asc → desc → none → asc → …} as the user clicks the same
 * column header. Returns null to mean "no sort".
 */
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

// ─── persistence helpers ──────────────────────────────────────────

/**
 * Resolve the persisted `settings.columns` blob to a usable array. Defensive
 * against stale / malformed data on disk and against the older column shape
 * that pre-dates this round (no `label` on built-ins, no `visible`, etc.).
 *
 * The migration is purely additive — fields that didn't exist before get
 * sensible defaults; existing fields are preserved.
 */
export function resolveColumns(raw: unknown): ScreenerColumn[] {
  if (!Array.isArray(raw)) return DEFAULT_COLUMNS;
  const out: ScreenerColumn[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const c = item as Partial<ScreenerColumn> & Record<string, unknown>;

    // Common defaults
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

/** Defensive normaliser for `filter`. */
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

/** One tier's `{ columnId, direction }`, or null when absent/malformed. */
function resolveColumnSort(raw: unknown): SortState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Partial<SortState>;
  if (typeof s.columnId !== "string") return null;
  if (s.direction !== "asc" && s.direction !== "desc") return null;
  return { columnId: s.columnId, direction: s.direction };
}

/**
 * Resolve the persisted `settings.sort` blob to a `ScreenerSort`.
 *
 * Migrates the pre-two-tier shape in place, additively — same convention as
 * `resolveColumns` above. A stored `{ columnId: "__flagged" }` becomes a
 * partition, any other single sort becomes the column tier, so existing
 * saved layouts keep the ordering they had.
 */
export function resolveSort(raw: unknown): ScreenerSort {
  if (typeof raw !== "object" || raw === null) return { ...EMPTY_SORT };

  const o = raw as Record<string, unknown>;
  if ("flagged" in o || "column" in o) {
    return {
      flagged: o.flagged === "asc" || o.flagged === "desc" ? o.flagged : null,
      column: resolveColumnSort(o.column),
    };
  }

  // Legacy single-slot shape.
  const legacy = resolveColumnSort(raw);
  if (legacy === null) return { ...EMPTY_SORT };
  return legacy.columnId === FLAGGED_SORT_ID
    ? { flagged: legacy.direction, column: null }
    : { flagged: null, column: legacy };
}
