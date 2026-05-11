/**
 * Resolution → bucket math for the LiveBucketBuilder.
 *
 * All boundary functions anchor to IST (UTC+5:30, no DST), matching
 * the timestamps Upstox returns from its REST historical/intraday
 * endpoints. The chart datafeed serves these resolutions natively;
 * the builder uses the same boundaries so the in-progress bar's
 * `ts` aligns with whatever the most recent historical bar reports.
 */
import type { UpstoxRes } from "./resolution.js";

export type BucketKind =
  | "passthrough-1m" // 1-min chart — emit I1 ticks straight to TV.
  | "passthrough-1d" // 1-day chart — emit `1d` ticks straight to TV.
  | "minute-bucket"  // any other intraday — aggregate I1 ticks into N-min buckets.
  | "day-bucket"     // weekly / monthly variants — aggregate `1d` ticks.
  | "unsupported";   // resolution our datafeed doesn't model (shouldn't happen with TV)

/**
 * Decide how `subscribeBars` should drive the realtime channel for a
 * given resolution. `bucketSizeMs` is set for minute-bucket; for
 * day-bucket the boundary is week-aware / month-aware (use
 * `weekBucketStart` / `monthBucketStart` instead).
 */
export interface BucketStrategy {
  kind: BucketKind;
  /** Set only for minute-bucket. */
  bucketSizeMs?: number;
  /** Set only for day-bucket — how many calendar months a bucket spans. */
  monthCount?: number;
  /** Set only for day-bucket of weekly. */
  weekly?: boolean;
}

export function bucketStrategyForResolution(
  res: UpstoxRes | null,
): BucketStrategy {
  if (res === null) return { kind: "unsupported" };
  if (res.unit === "minutes") {
    if (res.num === "1") return { kind: "passthrough-1m" };
    const n = Number(res.num);
    return Number.isFinite(n) && n > 0
      ? { kind: "minute-bucket", bucketSizeMs: n * 60_000 }
      : { kind: "unsupported" };
  }
  if (res.unit === "hours") {
    const n = Number(res.num);
    return Number.isFinite(n) && n > 0
      ? { kind: "minute-bucket", bucketSizeMs: n * 60 * 60_000 }
      : { kind: "unsupported" };
  }
  if (res.unit === "days") {
    // Only `days/1` is meaningful on a chart — Upstox emits `1d`
    // ticks for exactly that.
    if (res.num === "1") return { kind: "passthrough-1d" };
    return { kind: "unsupported" };
  }
  if (res.unit === "weeks") {
    return { kind: "day-bucket", weekly: true };
  }
  if (res.unit === "months") {
    const n = Number(res.num);
    return Number.isFinite(n) && n > 0
      ? { kind: "day-bucket", monthCount: n }
      : { kind: "unsupported" };
  }
  return { kind: "unsupported" };
}

// ── IST anchor helpers ──────────────────────────────────────────────

const IST_OFFSET_MS = 5.5 * 60 * 60_000;
const DAY_MS = 86_400_000;

/** UTC ms → Date-like object whose UTC components reflect the IST date. */
function istComponents(tsMs: number): {
  year: number;
  month: number;
  date: number;
  day: number;
} {
  const d = new Date(tsMs + IST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    date: d.getUTCDate(),
    day: d.getUTCDay(),
  };
}

/** UTC ms for the previous Monday at 00:00 IST containing `tsMs`. */
export function weekBucketStart(tsMs: number): number {
  const c = istComponents(tsMs);
  const offsetDays = (c.day + 6) % 7;
  const istMidnight = Date.UTC(c.year, c.month, c.date);
  const istMondayMidnight = istMidnight - offsetDays * DAY_MS;
  return istMondayMidnight - IST_OFFSET_MS;
}

/** Start of the N-month group containing `tsMs`, at 00:00 IST. */
export function monthBucketStart(tsMs: number, monthCount: number): number {
  const c = istComponents(tsMs);
  const groupStart = Math.floor(c.month / monthCount) * monthCount;
  const istFirst = Date.UTC(c.year, groupStart, 1);
  return istFirst - IST_OFFSET_MS;
}

/** Strict next bucket start (one week / N months later). */
export function nextWeekBucketStart(bucketStartMs: number): number {
  return bucketStartMs + 7 * DAY_MS;
}

export function nextMonthBucketStart(
  bucketStartMs: number,
  monthCount: number,
): number {
  const c = istComponents(bucketStartMs);
  // bucketStartMs is the IST 1st-of-month at 00:00 expressed in UTC,
  // so istComponents recovers the same date.
  const istFirstNext = Date.UTC(c.year, c.month + monthCount, 1);
  return istFirstNext - IST_OFFSET_MS;
}

/** Floor for minute-buckets. */
export function minuteBucketStart(tsMs: number, bucketSizeMs: number): number {
  return Math.floor(tsMs / bucketSizeMs) * bucketSizeMs;
}

/** UTC ms for 00:00 IST of the day containing `tsMs`. Matches the
 *  `ts` Upstox returns on `days/1` historical bars. */
export function istDayStart(tsMs: number): number {
  const c = istComponents(tsMs);
  return Date.UTC(c.year, c.month, c.date) - IST_OFFSET_MS;
}

/**
 * TradingView's chart library identifies daily / weekly / monthly bars
 * by the **UTC date** of their `time` value (not by their chart-timezone
 * date). Upstox's daily/weekly/monthly responses anchor the timestamp
 * to "00:00 IST of the trading day", which `Date.parse` converts to
 * "18:30 UTC of the PREVIOUS calendar day" — TV then plots the bar on
 * the wrong day, looking like a gap or off-by-one shift.
 *
 * `toTvDailyTs` re-anchors any IST-derived timestamp to **12:00 UTC of
 * the IST calendar date** of that timestamp. Noon UTC is the
 * conventional "safe centre of the day" used across TV's reference
 * implementations: it survives DST shifts and timezone re-targeting
 * (any chart timezone identifies the same calendar date for noon UTC).
 *
 *   Input:  any UTC-ms timestamp that represents an instant on
 *           a specific IST trading day (Upstox's daily ts,
 *           `weekBucketStart` output, `monthBucketStart` output,
 *           an LTT timestamp during market hours, etc.).
 *   Output: UTC ms for 12:00:00 UTC of the matching IST calendar
 *           date (year/month/day in IST).
 *
 * Intraday bars (minutes / hours) are NOT touched — TV expects them
 * in UTC ms verbatim, and our existing pipeline produces those
 * correctly via `Date.parse` on Upstox's ISO-with-offset strings.
 */
export function toTvDailyTs(istAnchoredUtcMs: number): number {
  const c = istComponents(istAnchoredUtcMs);
  return Date.UTC(c.year, c.month, c.date, 12, 0, 0);
}
