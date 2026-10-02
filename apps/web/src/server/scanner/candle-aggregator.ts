/**
 * High-performance candle aggregator for multi-timeframe screener data.
 * Converts raw daily bars into properly structured Daily (500), ISO Weekly (200),
 * and Calendar Monthly (100) candles.
 *
 * Rules:
 * - Weekly: Monday 00:00:00 UTC through Sunday 23:59:59 UTC (ISO 8601).
 *   Captures regular sessions, holidays, and special weekend sessions into the week.
 * - Monthly: Calendar months (January through December).
 * - Aggregation:
 *   - Open: Open of the first trading session in the period.
 *   - High: Highest price across all sessions in the period.
 *   - Low: Lowest price across all sessions in the period.
 *   - Close: Close of the latest trading session in the period.
 *   - Volume: Cumulative sum of volumes across all sessions in the period.
 * Zero non-null assertions (!).
 */

import {
  BAR_COUNT_1D,
  BAR_COUNT_1W,
  BAR_COUNT_1M,
  type CompactBarInput,
  type MultiTimeframeCandles,
} from "./types.js";

/**
 * Returns the Monday-to-Sunday ISO calendar week key for a UTC timestamp (e.g. "2026-W40").
 */
export function getIsoWeekKey(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  // ISO week date: Thursday determines the year
  const target = new Date(d.valueOf());
  const dayNr = (d.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  const weekNum = 1 + Math.ceil((firstThursday - target.valueOf()) / 604_800_000);
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

/**
 * Returns an absolute month key (year * 12 + monthIndex 0..11) for integer comparison.
 */
export function getMonthKey(timestampSec: number): number {
  const d = new Date(timestampSec * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/**
 * Aggregates a chronological array of raw daily bars into Daily, Weekly, and Monthly slices.
 */
export function aggregateMultiTimeframeBars(
  dailyBars: ReadonlyArray<CompactBarInput>,
): MultiTimeframeCandles {
  if (dailyBars.length === 0) {
    return {
      daily: [],
      weekly: [],
      monthly: [],
    };
  }

  const weeklyBars: CompactBarInput[] = [];
  const monthlyBars: CompactBarInput[] = [];

  let curWeek: CompactBarInput | null = null;
  let curWeekKey = "";

  let curMonth: CompactBarInput | null = null;
  let curMonthKey = -1;

  for (let i = 0; i < dailyBars.length; i++) {
    const bar = dailyBars[i];
    if (!bar) continue;

    const wKey = getIsoWeekKey(bar.t);
    const mKey = getMonthKey(bar.t);

    // ── Weekly Aggregation (Monday - Sunday) ───────────────────────────
    if (curWeek === null || curWeekKey !== wKey) {
      if (curWeek !== null) {
        weeklyBars.push(curWeek);
      }
      curWeek = {
        t: bar.t,
        o: bar.o,
        h: bar.h,
        l: bar.l,
        c: bar.c,
        v: bar.v,
      };
      curWeekKey = wKey;
    } else {
      if (bar.h > curWeek.h) curWeek.h = bar.h;
      if (bar.l < curWeek.l) curWeek.l = bar.l;
      curWeek.c = bar.c;
      curWeek.v += bar.v;
    }

    // ── Monthly Aggregation (Calendar Month) ───────────────────────────
    if (curMonth === null || curMonthKey !== mKey) {
      if (curMonth !== null) {
        monthlyBars.push(curMonth);
      }
      curMonth = {
        t: bar.t,
        o: bar.o,
        h: bar.h,
        l: bar.l,
        c: bar.c,
        v: bar.v,
      };
      curMonthKey = mKey;
    } else {
      if (bar.h > curMonth.h) curMonth.h = bar.h;
      if (bar.l < curMonth.l) curMonth.l = bar.l;
      curMonth.c = bar.c;
      curMonth.v += bar.v;
    }
  }

  if (curWeek !== null) weeklyBars.push(curWeek);
  if (curMonth !== null) monthlyBars.push(curMonth);

  return {
    daily: dailyBars.slice(-BAR_COUNT_1D),
    weekly: weeklyBars.slice(-BAR_COUNT_1W),
    monthly: monthlyBars.slice(-BAR_COUNT_1M),
  };
}
