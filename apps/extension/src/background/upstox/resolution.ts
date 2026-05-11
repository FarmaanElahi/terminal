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
 * Maximum date range per `/historical-candle` request.
 *
 * Verified empirically: Upstox V3's per-resolution cap is actually
 * a **calendar-month** rule, not a fixed-day rule. Going over
 * triggers HTTP 400 / `UDAPI1148 "Invalid date range"`.
 *
 *   minutes/1 … minutes/15   — 1 calendar month
 *   minutes/30 / 45 + hours  — 3 calendar months
 *   days/1                   — ~10 years
 *   weeks/1, months/1        — ~25 years (effectively unlimited)
 *
 * "1 calendar month" means `to_date <= from_date + 1 month` using
 * same-day arithmetic — so the actual day-span varies by which
 * months are crossed (Feb 28 days → 28-day span; Mar 31 days →
 * 31-day span). We pick the **worst-case (shortest)** day count so
 * the chunkDays value is safe regardless of which months the
 * requested range happens to cross:
 *
 *   minutes/1 … 15           — 28 days  (Feb's worst-case 1-month span)
 *   minutes/30 / 45 + hours  — 89 days  (Feb-Mar-Apr = 28+31+30)
 *   days/1                   — 3650 days  (cap is ~3654; leave margin)
 *   weeks/1, months/1        — 9000 days  (cap is ~9500; leave margin)
 *
 * `makeChunks` walks the requested window in chunks of this width,
 * so scrollback past one chunk fires another request rather than a
 * single oversize request that would HTTP-400 out.
 *
 * Future improvement: switch to true calendar-month arithmetic
 * (`Date.setMonth(±N)`) so chunks crossing wider months can be
 * longer (up to 31 / 92 days). The fixed-day approach below trades
 * ~1–10 % more requests for far simpler chunking logic.
 */
export function upstoxChunkDays(unit: UpstoxUnit, num?: string): number {
  if (unit === "minutes") {
    const n = Number(num);
    if (Number.isFinite(n) && n >= 30) return 89; // 30m / 45m → 3 cal months
    return 28; // 1m / 2m / 3m / 5m / 10m / 15m → 1 cal month (Feb-safe)
  }
  if (unit === "hours") {
    return 89; // 1h–5h → 3 cal months (Feb-safe)
  }
  if (unit === "days") {
    return 3650; // ~10 years (cap is 3654)
  }
  // weeks / months — cap is ~9500 days, well beyond any symbol's
  // listing history. Use 9000 conservatively.
  return 9000;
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
