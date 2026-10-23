/** Pure helpers for per-cell chart chrome: legend state and toolbar proximity. */

export interface ChromePoint {
  x: number;
  y: number;
}

export interface ChromeBounds {
  width: number;
  height: number;
}

export interface ToolbarProximityOptions {
  /** Reveal within this many pixels of the bottom edge. */
  edge?: number;
  /** Fraction of the full cell width that counts as the center zone. */
  centerRatio?: number;
}

export const DEFAULT_TOOLBAR_PROXIMITY: Required<ToolbarProximityOptions> = {
  edge: 96,
  centerRatio: 0.56,
};

/**
 * True when a pointer inside `bounds` is in the bottom-center reveal zone.
 * The toolbar itself is intentionally not modelled here; the shell also keeps
 * it visible while the pointer or keyboard focus is on the toolbar.
 */
export function shouldRevealChartToolbar(
  point: ChromePoint,
  bounds: ChromeBounds,
  options: ToolbarProximityOptions = {},
): boolean {
  const edge = options.edge ?? DEFAULT_TOOLBAR_PROXIMITY.edge;
  const centerRatio = Math.min(1, Math.max(0, options.centerRatio ?? DEFAULT_TOOLBAR_PROXIMITY.centerRatio));
  if (!Number.isFinite(edge) || edge <= 0) return false;
  if (!Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) return false;
  if (bounds.width <= 0 || bounds.height <= 0) return false;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (point.x < 0 || point.y < 0 || point.x > bounds.width || point.y > bounds.height) return false;
  const fromBottom = bounds.height - point.y;
  if (fromBottom > edge) return false;
  const centerWidth = bounds.width * centerRatio;
  const centerStart = (bounds.width - centerWidth) / 2;
  const centerEnd = centerStart + centerWidth;
  return point.x >= centerStart && point.x <= centerEnd;
}

/** Legacy workspace state may contain missing, null or malformed collapse values. */
export function normalizeLegendCollapsed(value: unknown): boolean {
  return value === true;
}

/** Render the collapse button label for the current state. */
export function legendCollapseLabel(collapsed: boolean): string {
  return collapsed ? "Expand chart legend details" : "Collapse chart legend details";
}

/**
 * A legend with no indicator rows still keeps its symbol/timeframe head; the
 * collapse affordance is only useful when there are rows to hide.
 */
export function legendCanCollapse(hasValueRows: boolean, studyRowCount: number): boolean {
  return hasValueRows || studyRowCount > 0;
}

export type StatusTitleMode = "symbol" | "description";

export interface StatusLineSymbolMeta {
  symbol: string;
  name?: string;
  exchange?: string;
  exchangeShort?: string;
  currency?: string;
}

export interface StatusLineIdentityInput {
  symbol: string;
  timeframe: string;
  meta?: StatusLineSymbolMeta | null;
  titleMode?: StatusTitleMode;
  titleVisible?: boolean;
  marketStatus?: boolean;
}

export interface StatusLineIdentity {
  /** Primary title text: symbol or company description. */
  title: string;
  timeframe: string;
  /** Compact exchange label; empty when the market-status setting is off. */
  exchange: string;
  currency: string;
  /** Single-character circular badge fallback. */
  monogram: string;
  /** Accessible/visible identity text joined with dot separators. */
  text: string;
  ariaLabel: string;
}

/** First alphanumeric character, used for the non-logo symbol badge. */
export function statusLineMonogram(symbol: string): string {
  const match = /[a-z0-9]/i.exec(symbol);
  return match ? match[0].toUpperCase() : "·";
}

/**
 * Build the clean identity header from feed metadata. No chart type,
 * description-by-default, venue suffix or synthetic SIM marker is added.
 */
export function statusLineIdentity(input: StatusLineIdentityInput): StatusLineIdentity {
  const meta = input.meta ?? null;
  const titleVisible = input.titleVisible !== false;
  const titleMode = input.titleMode === "description" ? "description" : "symbol";
  const title = titleVisible
    ? titleMode === "description"
      ? meta?.name?.trim() || input.symbol
      : input.symbol
    : "";
  const timeframe = titleVisible ? input.timeframe : "";
  const exchange = input.marketStatus === false
    ? ""
    : meta?.exchangeShort?.trim() || meta?.exchange?.trim() || "";
  const text = [title, timeframe, exchange].filter(Boolean).join(" · ");
  return {
    title,
    timeframe,
    exchange,
    currency: meta?.currency ?? "",
    monogram: statusLineMonogram(input.symbol),
    text,
    ariaLabel: `${text || input.symbol} chart status line`,
  };
}

export interface IndicatorStatusFlags {
  /** Optional per-study flags supplied by the indicator-plots worker. */
  valuesInStatusLine?: boolean;
  inputsInStatusLine?: boolean;
  titlesInStatusLine?: boolean;
  /** Renderer-owned seam; status-line rows do not change price-scale labels. */
  labelsOnPriceScale?: boolean;
}

export interface IndicatorStatusVisibility {
  titles: boolean;
  inputs: boolean;
  values: boolean;
}

/**
 * Missing flags default to visible. This lets the shell render today while the
 * indicator-plots worker adds per-study toggles without another chrome pass.
 */
export function indicatorStatusVisibility(
  flags: IndicatorStatusFlags | null | undefined,
): IndicatorStatusVisibility {
  return {
    titles: flags?.titlesInStatusLine !== false,
    inputs: flags?.inputsInStatusLine !== false,
    values: flags?.valuesInStatusLine !== false,
  };
}
