/**
 * Moving-average computation for mini-chart overlays.
 * Pure functions — no chart-library types here, trivially testable.
 *
 * Consumes TvBar = [t_sec, o, h, l, c, v] tuples from tv-realtime.
 * Emits { time, value } records for lightweight-charts LineSeries.setData().
 *
 * EMA seed: classic SMA of the first `length` bars, then exponential.
 * Output starts at index length-1 so the line aligns with the seeding candle.
 */
import type { UTCTimestamp } from "lightweight-charts";
import type { TvBar } from "../../../chart/tv-realtime-transport.js";

export interface MAPoint {
  time: UTCTimestamp;
  value: number;
}

/** Exponential moving average. K = 2 / (length + 1). */
export function computeEMA(
  bars: ReadonlyArray<TvBar>,
  length: number,
): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const k = 2 / (length + 1);

  let seed = 0;
  for (let i = 0; i < length; i++) seed += bars[i]![4];
  let ema = seed / length;

  const out: MAPoint[] = new Array(bars.length - length + 1);
  out[0] = { time: bars[length - 1]![0] as UTCTimestamp, value: ema };

  for (let i = length; i < bars.length; i++) {
    const close = bars[i]![4];
    ema = close * k + ema * (1 - k);
    out[i - length + 1] = { time: bars[i]![0] as UTCTimestamp, value: ema };
  }
  return out;
}

/** Simple moving average (rolling window). */
export function computeSMA(
  bars: ReadonlyArray<TvBar>,
  length: number,
): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const out: MAPoint[] = [];
  let windowSum = 0;
  for (let i = 0; i < bars.length; i++) {
    windowSum += bars[i]![4];
    if (i >= length) windowSum -= bars[i - length]![4];
    if (i >= length - 1) {
      out.push({ time: bars[i]![0] as UTCTimestamp, value: windowSum / length });
    }
  }
  return out;
}

/** Convenience dispatch — maType "ema" | "sma". */
export function computeMA(
  bars: ReadonlyArray<TvBar>,
  length: number,
  maType: "ema" | "sma",
): MAPoint[] {
  return maType === "sma" ? computeSMA(bars, length) : computeEMA(bars, length);
}

// ─── MA config types ───────────────────────────────────────────────────────

export interface MAConfig {
  id: string;
  maType: "ema" | "sma";
  length: number;
  color: string;
  enabled: boolean;
}

/** Default 4-EMA palette — EMA 10/20/50/200. */
export const DEFAULT_MA_CONFIGS: ReadonlyArray<MAConfig> = [
  { id: "ema10", maType: "ema", length: 10, color: "#f97316", enabled: true },
  { id: "ema20", maType: "ema", length: 20, color: "#22c55e", enabled: true },
  { id: "ema50", maType: "ema", length: 50, color: "#ef4444", enabled: true },
  { id: "ema200", maType: "ema", length: 200, color: "#3b82f6", enabled: true },
];

/** Merge bar update into existing array (tick-in-current-bar or new bar). */
export function mergeBar(existing: TvBar[], update: TvBar): TvBar[] {
  if (existing.length === 0) return [update];
  const last = existing[existing.length - 1]!;
  if (update[0] === last[0]) {
    const out = existing.slice();
    out[out.length - 1] = update;
    return out;
  }
  if (update[0] > last[0]) {
    return [...existing, update];
  }
  // Rare: back-fill a bar in the middle
  const idx = existing.findIndex((b) => b[0] === update[0]);
  if (idx !== -1) {
    const out = existing.slice();
    out[idx] = update;
    return out;
  }
  return [...existing, update];
}
