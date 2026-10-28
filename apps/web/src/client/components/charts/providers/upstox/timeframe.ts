import type { Timeframe } from "./types.js";

/** Canonical timeframe string. Provider timeframes are already strings. */
export function formatTimeframe(timeframe: Timeframe): string {
  return timeframe;
}

/** Fixed milliseconds for seconds/minutes/hours/days/weeks. Months are calendar. */
export function timeframeStepMs(timeframe: Timeframe): number | null {
  const match = /^(\d+)([smhDWM])$/.exec(timeframe);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  switch (match[2]) {
    case "s": return amount * 1000;
    case "m": return amount * 60_000;
    case "h": return amount * 3_600_000;
    case "D": return amount * 86_400_000;
    case "W": return amount * 7 * 86_400_000;
    default: return null;
  }
}
