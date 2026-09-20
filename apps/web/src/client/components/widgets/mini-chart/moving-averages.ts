/**
 * Moving-average computation for mini-chart overlays. Pure functions.
 * Consumes CompactBar = [t, o, h, l, c, v].
 * Emits { time, value } records ready to be passed to LineSeries.setData().
 * Zero non-null assertions (!).
 */

import type { UTCTimestamp } from "lightweight-charts";
import type { CompactBar } from "../../../chart/ws-chart-transport.js";

export interface MAPoint {
  time: UTCTimestamp;
  value: number;
}

function toSec(timeVal: number): UTCTimestamp {
  return (timeVal > 1e11 ? Math.floor(timeVal / 1000) : timeVal) as UTCTimestamp;
}

/** Exponential moving average. K = 2 / (length + 1). */
export function computeEMA(bars: ReadonlyArray<CompactBar>, length: number): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const k = 2 / (length + 1);

  // Seed with SMA of the first `length` bars.
  let seed = 0;
  for (let i = 0; i < length; i++) {
    const bar = bars[i];
    if (bar) seed += bar[4];
  }
  let ema = seed / length;

  const firstValidBar = bars[length - 1];
  if (!firstValidBar) return [];

  const out: MAPoint[] = [{ time: toSec(firstValidBar[0]), value: ema }];

  for (let i = length; i < bars.length; i++) {
    const bar = bars[i];
    if (!bar) continue;
    const close = bar[4];
    ema = close * k + ema * (1 - k);
    out.push({
      time: toSec(bar[0]),
      value: ema,
    });
  }
  return out;
}

/** Simple moving average (rolling window). */
export function computeSMA(bars: ReadonlyArray<CompactBar>, length: number): MAPoint[] {
  if (length <= 1 || bars.length < length) return [];
  const out: MAPoint[] = [];
  let windowSum = 0;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (!bar) continue;
    windowSum += bar[4];
    if (i >= length) {
      const oldBar = bars[i - length];
      if (oldBar) windowSum -= oldBar[4];
    }
    if (i >= length - 1) {
      out.push({
        time: toSec(bar[0]),
        value: windowSum / length,
      });
    }
  }
  return out;
}

/** Convenience dispatch — `maType` "ema" | "sma". */
export function computeMA(
  bars: ReadonlyArray<CompactBar>,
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
 * Default MA stack — EMA 10/20/50/200 with the default palette.
 */
export const DEFAULT_MA_CONFIGS: ReadonlyArray<MAConfig> = [
  { id: "ema10", maType: "ema", length: 10, color: "#f97316", enabled: true }, // orange-500
  { id: "ema20", maType: "ema", length: 20, color: "#22c55e", enabled: true }, // green-500
  { id: "ema50", maType: "ema", length: 50, color: "#ef4444", enabled: true }, // red-500
  { id: "ema200", maType: "ema", length: 200, color: "#3b82f6", enabled: true }, // blue-500
];

/**
 * Defensive normaliser for MA configs. Drops malformed entries;
 * returns `DEFAULT_MA_CONFIGS` when the persisted slot is missing or empty.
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
