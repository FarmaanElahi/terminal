/**
 * Real-time Candle Builder.
 * Aggregates incoming stream ticks into forming OHLCV candles across arbitrary timeframes.
 * Zero non-null assertions (!).
 */

import type { OHLCV, UpstreamTick } from "./providers/types.js";

/**
 * Converts a timeframe string into duration in milliseconds.
 * Supports:
 * - Minutes: "1", "1m", "5", "5m", "15m", "30m"
 * - Hours: "1h", "60", "2h", "4h"
 * - Days: "1D", "D", "d"
 * - Weeks: "1W", "W", "w"
 * - Months: "1M", "M"
 */
export function parseTimeframeToMs(timeframe: string): number {
  const trimmed = (timeframe || "").trim();

  // Month (capital M, e.g. "1M", "M", "1MONTH")
  if (trimmed === "1M" || trimmed === "M" || trimmed.toUpperCase() === "1MONTH") {
    return 30 * 86_400_000;
  }

  const clean = trimmed.toLowerCase();

  if (clean === "1d" || clean === "d") return 86_400_000;
  if (clean === "1w" || clean === "w") return 7 * 86_400_000;

  if (clean.endsWith("h")) {
    const hours = parseFloat(clean.slice(0, -1)) || 1;
    return Math.floor(hours * 3_600_000);
  }

  if (clean.endsWith("m")) {
    const mins = parseFloat(clean.slice(0, -1)) || 1;
    return Math.floor(mins * 60_000);
  }

  if (clean.endsWith("s")) {
    const secs = parseFloat(clean.slice(0, -1)) || 1;
    return Math.floor(secs * 1_000);
  }

  // Pure numeric string: handle Vela canonical minutes (1440 = 1D, 10080 = 1W, 43200 = 1M) or TV minute numbers
  const numeric = parseFloat(clean);
  if (!isNaN(numeric) && numeric > 0) {
    if (numeric % 43200 === 0) return (numeric / 43200) * 30 * 86_400_000;
    if (numeric % 10080 === 0) return (numeric / 10080) * 7 * 86_400_000;
    if (numeric % 1440 === 0) return (numeric / 1440) * 86_400_000;
    return Math.floor(numeric * 60_000);
  }

  // Fallback default: 1 minute
  return 60_000;
}

/**
 * Calculates the canonical candle open timestamp (epoch ms UTC) for a given tick time and timeframe.
 * Daily bars are aligned to 00:00:00.000 UTC of that calendar date.
 * Weekly bars are aligned to 00:00:00.000 UTC of Monday of that ISO calendar week.
 * Monthly bars are aligned to 00:00:00.000 UTC of the 1st day of that calendar month.
 * Intraday bars are floored to intervalMs boundaries.
 */
export function getBarOpenTime(tickTime: number, timeframe: string): number {
  const trimmed = (timeframe || "").trim();
  const clean = trimmed.toLowerCase();
  const numeric = parseFloat(clean);

  // Monthly: "1M", "M", "1MONTH", Vela canonical 43200 or multiples
  if (
    trimmed === "1M" ||
    trimmed === "M" ||
    trimmed.toUpperCase() === "1MONTH" ||
    (!isNaN(numeric) && numeric % 43200 === 0)
  ) {
    const d = new Date(tickTime);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }

  // Weekly: "1W", "W", Vela canonical 10080 or multiples
  if (
    clean === "1w" ||
    clean === "w" ||
    (!isNaN(numeric) && numeric % 10080 === 0)
  ) {
    const d = new Date(tickTime);
    const day = d.getUTCDay(); // 0 is Sun, 1 is Mon, ..., 6 is Sat
    const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff);
  }

  // Daily: "1D", "D", Vela canonical 1440 or multiples
  if (
    clean === "1d" ||
    clean === "d" ||
    (!isNaN(numeric) && numeric % 1440 === 0)
  ) {
    const d = new Date(tickTime);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  // Intraday (minutes, hours, seconds)
  const intervalMs = parseTimeframeToMs(timeframe);
  return Math.floor(tickTime / intervalMs) * intervalMs;
}

export class CandleBuilder {
  /** Map of key (`${symbol}:${timeframe}`) -> current forming bar */
  private readonly formingBars = new Map<string, OHLCV>();

  /**
   * Seed the last known bar (e.g. from historical data) for a symbol and timeframe.
   * Ensures that real-time ticks mutate or rollover from the latest historical candle.
   */
  seedLastBar(symbol: string, timeframe: string, bar: OHLCV): void {
    const key = `${symbol}:${timeframe}`;
    const existing = this.formingBars.get(key);
    if (!existing || bar.time >= existing.time) {
      this.formingBars.set(key, { ...bar });
    }
  }

  /**
   * Get the current forming bar for a symbol and timeframe, if any.
   */
  getCurrentBar(symbol: string, timeframe: string): OHLCV | undefined {
    const key = `${symbol}:${timeframe}`;
    const bar = this.formingBars.get(key);
    return bar ? { ...bar } : undefined;
  }

  /**
   * Ingests a new tick for a given symbol and timeframe.
   * Updates the current forming candle or creates a new one upon interval rollover.
   * Returns the updated OHLCV forming candle.
   */
  processTick(symbol: string, timeframe: string, tick: UpstreamTick): OHLCV {
    const key = `${symbol}:${timeframe}`;
    const barOpenTime = getBarOpenTime(tick.time, timeframe);

    const current = this.formingBars.get(key);

    if (!current) {
      // First candle initialization
      const newBar: OHLCV = {
        time: barOpenTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: tick.volume || 0,
      };
      this.formingBars.set(key, newBar);
      return { ...newBar };
    }

    if (barOpenTime === current.time) {
      // Still within the current candle period: update H/L/C/V
      current.high = Math.max(current.high, tick.price);
      current.low = Math.min(current.low, tick.price);
      current.close = tick.price;
      if (typeof tick.volume === "number" && tick.volume > 0) {
        current.volume += tick.volume;
      }
      return { ...current };
    }

    if (barOpenTime > current.time) {
      // Interval has rolled over: start a brand new candle
      const newBar: OHLCV = {
        time: barOpenTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: tick.volume || 0,
      };
      this.formingBars.set(key, newBar);
      return { ...newBar };
    }

    // Historical/out-of-order tick prior to current bar: update high/low if applicable
    if (tick.price > current.high) current.high = tick.price;
    if (tick.price < current.low) current.low = tick.price;
    return { ...current };
  }

  /**
   * Clear tracked forming bars for a given symbol.
   */
  clear(symbol?: string): void {
    if (!symbol) {
      this.formingBars.clear();
      return;
    }
    const prefix = `${symbol}:`;
    for (const key of this.formingBars.keys()) {
      if (key.startsWith(prefix)) {
        this.formingBars.delete(key);
      }
    }
  }
}
