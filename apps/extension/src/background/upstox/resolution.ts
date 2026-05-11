/**
 * TradingView resolution string ↔ Upstox V3 (unit, num) mapping.
 * Ports `tv_resolution_to_upstox`, `is_intraday_unit`, `upstox_chunk_days`
 * from terminal-data/src/terminal/candles/models.py.
 */

export type UpstoxUnit = "minutes" | "hours" | "days" | "weeks" | "months";

export interface UpstoxRes {
  unit: UpstoxUnit;
  num: string;
}

const SUFFIX_RE = /^(\d+)([DdWwM])$/;
const INT_SUFFIX_RE = /^(\d+)([mhdwM])$/;

export function tvResolutionToUpstox(resolution: string): UpstoxRes | null {
  if (resolution === "") return null;
  const res = resolution.trim();

  const m = SUFFIX_RE.exec(res);
  if (m !== null) {
    const num = m[1]!;
    const suffix = m[2]!;
    if (suffix === "D" || suffix === "d") return { unit: "days", num };
    if (suffix === "W" || suffix === "w") return { unit: "weeks", num };
    if (suffix === "M") return { unit: "months", num };
  }

  if (res === "D" || res === "d") return { unit: "days", num: "1" };
  if (res === "W" || res === "w") return { unit: "weeks", num: "1" };
  if (res === "M") return { unit: "months", num: "1" };

  if (/^\d+$/.test(res)) {
    const minutes = Number(res);
    if (minutes >= 60 && minutes % 60 === 0) {
      return { unit: "hours", num: String(minutes / 60) };
    }
    return { unit: "minutes", num: res };
  }

  const m2 = INT_SUFFIX_RE.exec(res);
  if (m2 !== null) {
    const num = m2[1]!;
    const c = m2[2]!;
    if (c === "m") return { unit: "minutes", num };
    if (c === "h") return { unit: "hours", num };
    if (c === "d") return { unit: "days", num };
    if (c === "w") return { unit: "weeks", num };
    if (c === "M") return { unit: "months", num };
  }

  return null;
}

export function isIntradayUnit(unit: UpstoxUnit): boolean {
  return unit === "minutes" || unit === "hours" || unit === "days";
}

/**
 * Maximum date range per `/historical-candle` request, per Upstox V3's
 * documented limits. Larger chunks = fewer HTTP requests per chart
 * load → less rate-limit pressure (Upstox: 50 req/sec, 500 req/min,
 * 2000 req/30min for "other standard APIs" including historical
 * candle).
 *
 *   minutes/1   — 30 days  (Upstox caps 1-min queries at ~1 month)
 *   minutes/N   — 90 days  (multi-min has wider caps; conservative)
 *   hours/N     — 365 days (Upstox supports up to 1 year)
 *   days+       — 1825 days (5 years — practical maximum for our
 *                 chart's first paint range)
 */
export function upstoxChunkDays(unit: UpstoxUnit, num?: string): number {
  if (unit === "minutes") return num === "1" ? 30 : 90;
  if (unit === "hours") return 365;
  if (unit === "days") return 1825;
  return 1825;
}

/**
 * Decode a feed-side interval string ("I1", "1d", "1month", …) into a
 * normalized resolution suitable for matching subscriber intent.
 * Mirrors the "Upstox feed interval → (unit, num)" branch in feed.py.
 */
export function feedIntervalToUpstox(raw: string): UpstoxRes | null {
  if (raw.startsWith("I") && /^\d+$/.test(raw.slice(1))) {
    return { unit: "minutes", num: raw.slice(1) };
  }
  const std = tvResolutionToUpstox(raw);
  if (std !== null) return std;
  const low = raw.toLowerCase();
  if (low === "1d" || low === "day") return { unit: "days", num: "1" };
  if (low === "1w" || low === "week") return { unit: "weeks", num: "1" };
  if (low === "1month" || low === "month") return { unit: "months", num: "1" };
  return null;
}
