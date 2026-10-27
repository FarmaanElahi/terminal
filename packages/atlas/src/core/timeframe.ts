import type { Timeframe } from "./types.js";

/** Canonical timeframe string. Atlas timeframes are already strings. */
export function formatTimeframe(timeframe: Timeframe): string {
  return timeframe;
}
