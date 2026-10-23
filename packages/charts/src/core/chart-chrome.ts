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
