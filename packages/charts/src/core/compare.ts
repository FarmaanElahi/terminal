/** Compare-series normalization and time alignment. Pure; no DOM or chart state. */

import type { Bar } from "./types.js";

export type CompareNormalization = "percent" | "price" | "difference";

export interface CompareSeries {
  id: string;
  symbol: string;
  bars: readonly Bar[];
  color?: string;
  normalization?: CompareNormalization;
}

export interface ComparePoint {
  t: number;
  value: number | null;
}

export interface CompareOverlay {
  id: string;
  symbol: string;
  color: string;
  normalization: CompareNormalization;
  points: ComparePoint[];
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
  const byTime = new Map<number, number>();
  for (const bar of compare.bars) {
    if (Number.isFinite(bar.t) && Number.isFinite(bar.c) && bar.c !== 0) byTime.set(bar.t, bar.c);
  }
  const points: ComparePoint[] = primaryBars.map((bar) => {
    const value = byTime.get(bar.t);
    if (value == null || primaryBase == null || compareBase == null) return { t: bar.t, value: null };
    if (normalization === "price") return { t: bar.t, value };
    if (normalization === "difference") {
      return { t: bar.t, value: primaryBase + (value - compareBase) };
    }
    return { t: bar.t, value: primaryBase * (1 + (value - compareBase) / Math.abs(compareBase)) };
  });
  return {
    id: compare.id,
    symbol: compare.symbol,
    color: compare.color ?? "#7DA9D8",
    normalization,
    points,
  };
}

export function compareValueAt(overlay: CompareOverlay, time: number): number | null {
  const point = overlay.points.find((candidate) => candidate.t === time);
  return point?.value ?? null;
}
