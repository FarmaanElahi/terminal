/**
 * Aggregate 1D bars into longer timeframes locally — no separate fetch.
 *
 * Group keys are computed from each 1D bar's UTC timestamp:
 *   - 1W   → ISO year-week         (e.g. "2026-W17")
 *   - 1M   → year-month            (e.g. "2026-04")
 *   - 3M   → year-quarter          (e.g. "2026-Q2")
 *   - 6M   → year-half             (e.g. "2026-H1")
 *   - 12M  → year                  (e.g. "2026")
 *
 * Aggregation rules per group:
 *   t      = first bar's timestamp (TV's convention for the period's open)
 *   open   = first bar's open
 *   high   = max of all highs
 *   low    = min of all lows
 *   close  = last bar's close
 *   volume = sum of all volumes
 *
 * NOTE: ISO week starts on Monday. UTC timestamps are used because TV's
 * 1D bars are session-anchored in the exchange tz; same-day rollover
 * matters more for intraday than for weekly aggregation.
 */

import type { OhlcvView } from "@terminal/shared";
import type { Candle } from "@terminal/shared";

export type DerivedTimeframe = "1W" | "1M" | "3M" | "6M" | "12M";

export const DERIVED_TIMEFRAMES: ReadonlySet<DerivedTimeframe> = new Set([
  "1W",
  "1M",
  "3M",
  "6M",
  "12M",
]);

export function isDerivedTimeframe(tf: string): tf is DerivedTimeframe {
  return DERIVED_TIMEFRAMES.has(tf as DerivedTimeframe);
}

/**
 * How many 1D bars are roughly equivalent to one bar of `tf`. Used to size
 * the underlying 1D fetch when the derived subscription comes in.
 */
export function dailyMultiplier(tf: DerivedTimeframe): number {
  switch (tf) {
    case "1W":
      return 5;
    case "1M":
      return 21;
    case "3M":
      return 63;
    case "6M":
      return 126;
    case "12M":
      return 252;
  }
}

type GroupKeyFn = (timestampSec: number) => string;

const GROUP_KEYS: Record<DerivedTimeframe, GroupKeyFn> = {
  "1W": isoYearWeekKey,
  "1M": yearMonthKey,
  "3M": yearQuarterKey,
  "6M": yearHalfKey,
  "12M": yearKey,
};

/**
 * Aggregate a full 1D series into the requested derived timeframe.
 * Returns an array of Candles with at most `Math.ceil(daily.length / 5)` bars
 * for 1W (and proportionally fewer for monthly+).
 */
export function aggregateBars(
  daily: OhlcvView,
  tf: DerivedTimeframe,
): Candle[] {
  if (daily.length === 0) return [];
  const keyFn = GROUP_KEYS[tf];
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let curKey = "";

  for (let i = 0; i < daily.length; i++) {
    const ts = daily.timestamp?.[i];
    if (ts === undefined) continue;
    const k = keyFn(ts);
    const o = daily.open[i]!;
    const h = daily.high[i]!;
    const l = daily.low[i]!;
    const c = daily.close[i]!;
    const v = daily.volume[i]!;

    if (cur === null || k !== curKey) {
      if (cur !== null) out.push(cur);
      cur = { t: ts, o, h, l, c, v };
      curKey = k;
    } else {
      cur = {
        t: cur.t,
        o: cur.o,
        h: Math.max(cur.h, h),
        l: Math.min(cur.l, l),
        c,
        v: cur.v + v,
      };
    }
  }
  if (cur !== null) out.push(cur);
  return out;
}

/**
 * Recompute only the trailing (in-progress) bar of `tf` from the underlying
 * 1D series. Used when today's 1D close ticks live — we don't need to
 * re-aggregate the whole history.
 */
export function trailingDerivedBar(
  daily: OhlcvView,
  tf: DerivedTimeframe,
): Candle | null {
  if (daily.length === 0) return null;
  const keyFn = GROUP_KEYS[tf];
  const lastTs = daily.timestamp?.[daily.length - 1];
  if (lastTs === undefined) return null;
  const trailingKey = keyFn(lastTs);

  // Walk backwards while we're still in the same group.
  let start = daily.length - 1;
  while (start > 0) {
    const prevTs = daily.timestamp?.[start - 1];
    if (prevTs === undefined) break;
    if (keyFn(prevTs) !== trailingKey) break;
    start--;
  }

  let h = -Infinity;
  let l = Infinity;
  let v = 0;
  for (let i = start; i < daily.length; i++) {
    h = Math.max(h, daily.high[i]!);
    l = Math.min(l, daily.low[i]!);
    v += daily.volume[i]!;
  }
  const startTs = daily.timestamp?.[start];
  if (startTs === undefined) return null;
  return {
    t: startTs,
    o: daily.open[start]!,
    h,
    l,
    c: daily.close[daily.length - 1]!,
    v,
  };
}

// ─── group key functions ────────────────────────────────────────────

/** ISO year + ISO week — Monday-anchored. */
function isoYearWeekKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  // ISO week-numbering: Mon = 1, Sun = 7. Algorithm per Wikipedia.
  const target = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${target.getUTCFullYear()}-W${week.toString().padStart(2, "0")}`;
}

function yearMonthKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  return `${d.getUTCFullYear()}-${(d.getUTCMonth() + 1).toString().padStart(2, "0")}`;
}

function yearQuarterKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `${d.getUTCFullYear()}-Q${q}`;
}

function yearHalfKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  const h = d.getUTCMonth() < 6 ? 1 : 2;
  return `${d.getUTCFullYear()}-H${h}`;
}

function yearKey(timestampSec: number): string {
  return new Date(timestampSec * 1000).getUTCFullYear().toString();
}
