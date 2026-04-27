/**
 * Moving-average computation for mini-chart overlays. Pure functions —
 * no chart-library types here so the file is trivially testable.
 *
 * Both functions consume the proxy's raw `Bar = [t,o,h,l,c,v]` shape
 * (timestamp in *seconds*, matching `lightweight-charts`'s
 * `UTCTimestamp`). They emit `{ time, value }` records ready to be passed
 * straight into a `LineSeries.setData()`.
 *
 * EMA seed: classic SMA-of-the-first-`length`-bars, then exponential.
 * Output starts at index `length-1` (i.e. the first valid bar) so the
 * line aligns with the candle whose close was the seed.
 */

import type { UTCTimestamp } from "lightweight-charts";

import type { Bar } from "../../../lib/protocol.js";

export interface MAPoint {
  time: UTCTimestamp;
  value: number;
}

/** Exponential moving average. K = 2 / (length + 1). */
export function computeEMA(bars: ReadonlyArray<Bar>, length: number): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const k = 2 / (length + 1);

  // Seed with SMA of the first `length` bars.
  let seed = 0;
  for (let i = 0; i < length; i++) seed += bars[i]![4];
  let ema = seed / length;

  const out: MAPoint[] = new Array(bars.length - length + 1);
  out[0] = { time: bars[length - 1]![0] as UTCTimestamp, value: ema };

  for (let i = length; i < bars.length; i++) {
    const close = bars[i]![4];
    ema = close * k + ema * (1 - k);
    out[i - length + 1] = {
      time: bars[i]![0] as UTCTimestamp,
      value: ema,
    };
  }
  return out;
}

/** Simple moving average (rolling window). */
export function computeSMA(bars: ReadonlyArray<Bar>, length: number): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const out: MAPoint[] = [];
  let windowSum = 0;
  for (let i = 0; i < bars.length; i++) {
    windowSum += bars[i]![4];
    if (i >= length) windowSum -= bars[i - length]![4];
    if (i >= length - 1) {
      out.push({
        time: bars[i]![0] as UTCTimestamp,
        value: windowSum / length,
      });
    }
  }
  return out;
}

/** Convenience dispatch — `maType` "ema" | "sma". */
export function computeMA(
  bars: ReadonlyArray<Bar>,
  length: number,
  maType: "ema" | "sma",
): MAPoint[] {
  return maType === "sma" ? computeSMA(bars, length) : computeEMA(bars, length);
}

// ─── Default 4-EMA palette ─────────────────────────────────────────

export interface MAConfig {
  id: string;
  maType: "ema" | "sma";
  length: number;
  /** Hex — Tailwind *-500 swatches by default. */
  color: string;
  enabled: boolean;
}

/**
 * Default MA stack — EMA 10/20/50/200 with the user-specified palette.
 * Mirrors what terminal-data ships out-of-the-box so users moving between
 * the two see the same overlays.
 */
export const DEFAULT_MA_CONFIGS: ReadonlyArray<MAConfig> = [
  { id: "ema10", maType: "ema", length: 10, color: "#f97316", enabled: true }, // orange-500
  { id: "ema20", maType: "ema", length: 20, color: "#22c55e", enabled: true }, // green-500
  { id: "ema50", maType: "ema", length: 50, color: "#ef4444", enabled: true }, // red-500
  { id: "ema200", maType: "ema", length: 200, color: "#3b82f6", enabled: true }, // blue-500
];

/**
 * Defensive normaliser for `column.maConfigs` read from prefs.json. Drops
 * malformed entries; returns `DEFAULT_MA_CONFIGS` when the persisted slot
 * is missing or empty.
 */
export function resolveMAConfigs(raw: unknown): MAConfig[] {
  if (!Array.isArray(raw)) return [...DEFAULT_MA_CONFIGS];
  const out: MAConfig[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const c = item as Partial<MAConfig>;
    if (
      typeof c.id !== "string" ||
      (c.maType !== "ema" && c.maType !== "sma") ||
      typeof c.length !== "number" ||
      c.length < 2 ||
      typeof c.color !== "string"
    ) {
      continue;
    }
    out.push({
      id: c.id,
      maType: c.maType,
      length: Math.floor(c.length),
      color: c.color,
      enabled: c.enabled !== false,
    });
  }
  return out.length > 0 ? out : [...DEFAULT_MA_CONFIGS];
}
