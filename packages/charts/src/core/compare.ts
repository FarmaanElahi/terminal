/** Compare-series normalization and time alignment. Pure; no DOM or chart state. */

import type { Bar } from "./types.js";

export type CompareNormalization = "percent" | "price" | "difference";
/** Compare can render scalar closes or the aligned OHLC values it already has. */
export type CompareRenderType = "line" | "columns" | "ohlc" | "candle";

export interface CompareSeries {
  id: string;
  symbol: string;
  bars: readonly Bar[];
  color?: string;
  normalization?: CompareNormalization;
  renderType?: CompareRenderType;
  /** Owning pane; omitted means the main pane. */
  paneId?: string;
  /** Target pane scale; omitted means the main primary scale. */
  scaleId?: string;
}

export interface ComparePoint {
  t: number;
  value: number | null;
}

export interface CompareOhlcPoint {
  t: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface CompareOverlay {
  id: string;
  symbol: string;
  paneId: string;
  scaleId?: string;
  color: string;
  normalization: CompareNormalization;
  renderType: CompareRenderType;
  /** Baseline used by column rendering (the primary close at the compare origin). */
  baseline: number | null;
  points: ComparePoint[];
  bars: CompareOhlcPoint[];
}

function baseClose(bars: readonly Bar[], from: number): number | null {
  const start = bars[Math.max(0, Math.min(from, bars.length - 1))];
  if (start && Number.isFinite(start.c) && start.c !== 0) return start.c;
  const first = bars.find((bar) => Number.isFinite(bar.c) && bar.c !== 0);
  return first?.c ?? null;
}

/** Normalize close values to percent, absolute price, or difference from base. */
export function normalizeCompare(
  bars: readonly Bar[],
  from = 0,
  normalization: CompareNormalization = "percent",
): ComparePoint[] {
  const base = baseClose(bars, from);
  return bars.map((bar) => {
    if (base == null || !Number.isFinite(bar.c)) return { t: bar.t, value: null };
    if (normalization === "price") return { t: bar.t, value: bar.c };
    if (normalization === "difference") return { t: bar.t, value: bar.c - base };
    return { t: bar.t, value: ((bar.c - base) / Math.abs(base)) * 100 };
  });
}

/**
 * Align a comparison series by timestamp and map normalized compare values into
 * the primary price domain. This keeps the primary price axis intact while
 * showing an overlay normalized to the first visible primary close.
 */
export function buildCompareOverlay(
  primaryBars: readonly Bar[],
  compare: CompareSeries,
  visibleFrom: number,
): CompareOverlay {
  const primaryBase = baseClose(primaryBars, visibleFrom);
  const primaryStart = primaryBars[Math.max(0, Math.min(visibleFrom, primaryBars.length - 1))];
  const compareStart = primaryStart
    ? compare.bars.find((bar) => bar.t === primaryStart.t)
    : undefined;
  const compareBase = compareStart && Number.isFinite(compareStart.c) && compareStart.c !== 0
    ? compareStart.c
    : baseClose(compare.bars, 0);
  const normalization = compare.normalization ?? "percent";
  const independent = compare.scaleId !== undefined;
  const byTime = new Map<number, Bar>();
  for (const bar of compare.bars) {
    if (Number.isFinite(bar.t) && Number.isFinite(bar.c) && bar.c !== 0) byTime.set(bar.t, bar);
  }

  const mapValue = (value: number): number | null => {
    if (compareBase == null || !Number.isFinite(value)) return null;
    if (independent) {
      if (normalization === "price") return value;
      if (normalization === "difference") return value - compareBase;
      return ((value - compareBase) / Math.abs(compareBase)) * 100;
    }
    if (primaryBase == null) return null;
    if (normalization === "price") return value;
    if (normalization === "difference") return primaryBase + (value - compareBase);
    return primaryBase * (1 + (value - compareBase) / Math.abs(compareBase));
  };

  const bars: CompareOhlcPoint[] = primaryBars.map((bar) => {
    const comparison = byTime.get(bar.t);
    if (!comparison) {
      return { t: bar.t, open: null, high: null, low: null, close: null, volume: null };
    }
    return {
      t: bar.t,
      open: mapValue(comparison.o),
      high: mapValue(comparison.h),
      low: mapValue(comparison.l),
      close: mapValue(comparison.c),
      volume: Number.isFinite(comparison.v) ? comparison.v : null,
    };
  });
  const points: ComparePoint[] = bars.map((bar) => ({ t: bar.t, value: bar.close }));
  const baseline = independent
    ? normalization === "price"
      ? compareBase
      : 0
    : normalization === "price"
      ? compareBase
      : primaryBase;
  return {
    id: compare.id,
    symbol: compare.symbol,
    paneId: compare.paneId ?? "main",
    ...(compare.scaleId !== undefined ? { scaleId: compare.scaleId } : {}),
    color: compare.color ?? "#7DA9D8",
    normalization,
    renderType: compare.renderType ?? "line",
    baseline,
    points,
    bars,
  };
}

export function compareValueAt(overlay: CompareOverlay, time: number): number | null {
  const point = overlay.points.find((candidate) => candidate.t === time);
  return point?.value ?? null;
}
