/**
 * Timeframe planning and bar aggregation for the local chart engine.
 *
 * The broker adapter fetches the source interval; this module converts the
 * source bars into the chart's target timeframe. Weekly/monthly targets are
 * always built from daily source bars, which makes the current period
 * deterministic and avoids broker-specific partial-period behaviour.
 */

import type { Bar, TimeframePlan } from "./types.js";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** Provider ids → Vela canonical ids (`1m` → `1`, `1D` → `D`, …). */
export function toVelaTimeframe(timeframe: string): string {
  const raw = timeframe.trim();
  const minutes = /^(\d+)m$/.exec(raw);
  if (minutes?.[1]) return minutes[1];
  const hours = /^(\d+)h$/.exec(raw);
  if (hours?.[1]) return String(Number(hours[1]) * 60);
  if (raw === "1D" || raw === "1d") return "D";
  if (raw === "1W" || raw === "1w") return "W";
  if (raw === "1M") return "M";
  return raw;
}

/** Fixed Monday used to anchor 2W/3W buckets consistently. */
const EPOCH_MONDAY_MS = Date.UTC(1970, 0, 5);

function minutesPlan(minutes: number): TimeframePlan {
  if (minutes <= 300) {
    return {
      id: `${minutes}m`,
      kind: "intraday",
      sourceUnit: "minutes",
      sourceInterval: minutes,
      targetMs: minutes * MINUTE_MS,
      aggregation: "none",
      multiplier: 1,
    };
  }
  return {
    id: `${minutes}m`,
    kind: "intraday",
    sourceUnit: "minutes",
    sourceInterval: 1,
    targetMs: minutes * MINUTE_MS,
    aggregation: "intraday",
    multiplier: 1,
  };
}

function hoursPlan(hours: number): TimeframePlan {
  if (hours <= 5) {
    return {
      id: `${hours}h`,
      kind: "intraday",
      sourceUnit: "hours",
      sourceInterval: hours,
      targetMs: hours * 3_600_000,
      aggregation: "none",
      multiplier: 1,
    };
  }
  return {
    id: `${hours}h`,
    kind: "intraday",
    sourceUnit: "hours",
    sourceInterval: 1,
    targetMs: hours * 3_600_000,
    aggregation: "intraday",
    multiplier: 1,
  };
}

function daysPlan(days: number): TimeframePlan {
  return {
    id: `${days}D`,
    kind: "daily",
    sourceUnit: "days",
    sourceInterval: 1,
    targetMs: days * DAY_MS,
    aggregation: days > 1 ? "intraday" : "none",
    multiplier: days,
  };
}

function weeksPlan(weeks: number): TimeframePlan {
  return {
    id: `${weeks}W`,
    kind: "weekly",
    sourceUnit: "days",
    sourceInterval: 1,
    targetMs: 0,
    aggregation: "daily-to-week",
    multiplier: weeks,
  };
}

function monthsPlan(months: number): TimeframePlan {
  return {
    id: `${months}M`,
    kind: "monthly",
    sourceUnit: "days",
    sourceInterval: 1,
    targetMs: 0,
    aggregation: "daily-to-month",
    multiplier: months,
  };
}

/**
 * Parses Vela/TradingView timeframe strings and numeric minute counts.
 * Returns null for unsupported values rather than guessing.
 */
export function parseTimeframe(input: string): TimeframePlan | null {
  const raw = (input || "").trim();
  if (!raw) return null;
  if (raw === "D") return daysPlan(1);
  if (raw === "W") return weeksPlan(1);
  if (raw === "M") return monthsPlan(1);

  if (/^\d+$/.test(raw)) {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    if (value % 43_200 === 0) return monthsPlan(value / 43_200);
    if (value % 10_080 === 0) return weeksPlan(value / 10_080);
    if (value % 1_440 === 0) return daysPlan(value / 1_440);
    if (value % 60 === 0 && value / 60 <= 5) return hoursPlan(value / 60);
    return minutesPlan(value);
  }

  const amount = Number.parseInt(raw.slice(0, -1), 10);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  const suffix = raw.slice(-1);

  if (suffix === "m") return minutesPlan(amount);
  if (suffix === "h" || suffix === "H") return hoursPlan(amount);
  if (suffix === "D" || suffix === "d") return daysPlan(amount);
  if (suffix === "W" || suffix === "w") return weeksPlan(amount);
  if (suffix === "M") return monthsPlan(amount);

  return null;
}

/** Duration of one source bar in milliseconds. */
export function sourceDurationMs(plan: TimeframePlan): number {
  if (plan.sourceUnit === "minutes") return plan.sourceInterval * MINUTE_MS;
  if (plan.sourceUnit === "hours") return plan.sourceInterval * 3_600_000;
  return DAY_MS;
}

/** Target bar duration for intraday/daily plans. Weekly/monthly targets are calendar periods. */
export function targetDurationMs(plan: TimeframePlan): number {
  if (plan.kind === "weekly" || plan.kind === "monthly") return 0;
  return plan.targetMs > 0 ? plan.targetMs : sourceDurationMs(plan);
}

export function isHigherThanDaily(plan: TimeframePlan): boolean {
  return plan.kind === "weekly" || plan.kind === "monthly";
}

/**
 * Number of source bars needed to satisfy a target limit.
 * Weekly/monthly use daily source bars, so the source count is larger.
 */
export function sourceLimitFor(plan: TimeframePlan, targetLimit: number): number {
  const limit = Math.max(1, Math.floor(targetLimit));
  if (plan.kind === "weekly") return limit * 7 * plan.multiplier + 14;
  if (plan.kind === "monthly") return limit * 31 * plan.multiplier + 31;
  if (plan.aggregation === "intraday") {
    const duration = targetDurationMs(plan);
    const source = sourceDurationMs(plan);
    if (source > 0 && duration > 0) {
      return Math.ceil(limit * (duration / source)) + 2;
    }
  }
  return limit;
}

/**
 * Conservative calendar lookback for a source request. The adapter chunks
 * long ranges further if the broker has a per-request span limit.
 */
export function lookbackDaysFor(plan: TimeframePlan, targetLimit: number): number {
  const limit = sourceLimitFor(plan, targetLimit);
  if (plan.sourceUnit === "minutes") {
    const barsPerSession = Math.max(1, Math.floor(375 / plan.sourceInterval));
    const sessions = Math.ceil(limit / barsPerSession);
    return Math.max(7, Math.ceil(sessions * 1.6) + 7);
  }
  if (plan.sourceUnit === "hours") {
    const minutes = plan.sourceInterval * 60;
    const barsPerSession = Math.max(1, Math.floor(375 / minutes));
    const sessions = Math.ceil(limit / barsPerSession);
    return Math.max(7, Math.ceil(sessions * 1.6) + 7);
  }
  return Math.max(31, Math.ceil(limit * 1.6) + 31);
}

function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value);
}

/** Normalizes a bar to valid OHLC invariants; returns null for unusable data. */
export function normalizeBar(bar: Bar): Bar | null {
  if (
    !isFiniteNumber(bar.time) ||
    !isFiniteNumber(bar.open) ||
    !isFiniteNumber(bar.high) ||
    !isFiniteNumber(bar.low) ||
    !isFiniteNumber(bar.close)
  ) {
    return null;
  }
  if (bar.time <= 0 || bar.open <= 0 || bar.close <= 0) return null;

  const high = Math.max(bar.high, bar.open, bar.close);
  const low = Math.min(bar.low, bar.open, bar.close);
  return {
    time: bar.time,
    open: bar.open,
    high,
    low,
    close: bar.close,
    volume: isFiniteNumber(bar.volume) && bar.volume > 0 ? bar.volume : 0,
  };
}

/** Deduplicates by open time (later entries win), validates and sorts. */
export function normalizeBars(bars: readonly Bar[]): Bar[] {
  const map = new Map<number, Bar>();
  for (const bar of bars) {
    const normalized = normalizeBar(bar);
    if (normalized) map.set(normalized.time, normalized);
  }
  return [...map.values()].sort((left, right) => left.time - right.time);
}

/** Merges historical + intraday bars; intraday wins when open times collide. */
export function mergeBars(
  historical: readonly Bar[],
  intraday: readonly Bar[],
): Bar[] {
  const map = new Map<number, Bar>();
  for (const bar of historical) {
    const normalized = normalizeBar(bar);
    if (normalized) map.set(normalized.time, normalized);
  }
  for (const bar of intraday) {
    const normalized = normalizeBar(bar);
    if (normalized) map.set(normalized.time, normalized);
  }
  return [...map.values()].sort((left, right) => left.time - right.time);
}

/** UTC Monday 00:00 for the week containing `time`. */
export function mondayOfWeekUtc(time: number): number {
  const date = new Date(time);
  const day = date.getUTCDay();
  const diff = date.getUTCDate() - day + (day === 0 ? -6 : 1);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), diff);
}

/** First day of the UTC month containing `time`. */
export function firstOfMonthUtc(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function weekBucket(time: number, multiplier: number): number {
  const monday = mondayOfWeekUtc(time);
  if (multiplier <= 1) return monday;
  const span = WEEK_MS * multiplier;
  return EPOCH_MONDAY_MS + Math.floor((monday - EPOCH_MONDAY_MS) / span) * span;
}

function monthBucket(time: number, multiplier: number): number {
  const date = new Date(time);
  const monthIndex = date.getUTCFullYear() * 12 + date.getUTCMonth();
  if (multiplier <= 1) {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  }
  const startMonth = Math.floor(monthIndex / multiplier) * multiplier;
  const year = Math.floor(startMonth / 12);
  const month = startMonth % 12;
  return Date.UTC(year, month, 1);
}

/** UTC date key for a bar; Indian sessions do not cross UTC midnight. */
function sessionKey(time: number): string {
  const date = new Date(time);
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
}

interface BarGroup {
  key: number;
  bars: Bar[];
}

function settleGroup(group: BarGroup): Bar | null {
  const first = group.bars[0];
  const last = group.bars[group.bars.length - 1];
  if (!first || !last) return null;

  let high = first.high;
  let low = first.low;
  let volume = 0;
  for (const bar of group.bars) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    volume += bar.volume;
  }

  return {
    time: group.key,
    open: first.open,
    high,
    low,
    close: last.close,
    volume,
  };
}

function groupByKey(bars: readonly Bar[], keyFor: (bar: Bar) => number): Bar[] {
  const groups = new Map<number, Bar[]>();
  for (const bar of bars) {
    const key = keyFor(bar);
    const group = groups.get(key);
    if (group) group.push(bar);
    else groups.set(key, [bar]);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([key, groupBars]) => settleGroup({ key, bars: groupBars }))
    .filter((bar): bar is Bar => bar !== null);
}

function aggregateIntraday(
  bars: readonly Bar[],
  targetMs: number,
  resetPerSession: boolean,
): Bar[] {
  if (targetMs <= 0) return normalizeBars(bars);
  const result: Bar[] = [];
  let current: Bar | null = null;
  let currentSession = "";

  for (const bar of normalizeBars(bars)) {
    const key = sessionKey(bar.time);
    if (!current || (resetPerSession && key !== currentSession)) {
      if (current) result.push(current);
      current = { ...bar };
      currentSession = key;
      continue;
    }

    const bucket: number = current.time + Math.floor((bar.time - current.time) / targetMs) * targetMs;
    if (bucket === current.time) {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
    } else {
      result.push(current);
      current = { ...bar, time: bucket };
    }
  }

  if (current) result.push(current);
  return result;
}

/**
 * Aggregates source bars into the target timeframe.
 * Weekly/monthly always aggregate daily bars, including the current day.
 */
export function aggregateBars(
  sourceBars: readonly Bar[],
  plan: TimeframePlan,
): Bar[] {
  const bars = normalizeBars(sourceBars);
  if (bars.length === 0) return [];

  if (plan.aggregation === "none") return bars;
  if (plan.aggregation === "daily-to-week") {
    return groupByKey(bars, (bar) => weekBucket(bar.time, plan.multiplier));
  }
  if (plan.aggregation === "daily-to-month") {
    return groupByKey(bars, (bar) => monthBucket(bar.time, plan.multiplier));
  }
  return aggregateIntraday(
    bars,
    targetDurationMs(plan),
    plan.sourceUnit !== "days",
  );
}

/**
 * Returns the target bucket that contains `time`, anchored to `anchor`.
 * Used for live tick rollover so 2m/10m/1h bars follow the market's own
 * timestamps instead of UTC midnight boundaries.
 */
export function anchoredBucket(anchor: number, durationMs: number, time: number): number {
  if (durationMs <= 0) return anchor;
  if (time < anchor + durationMs) return anchor;
  return anchor + Math.floor((time - anchor) / durationMs) * durationMs;
}

/** UTC-date bucket for a daily source bar/tick. */
export function utcDateBucket(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** IST calendar-date key (`YYYY-M-D`) for a timestamp. */
export function istDateKey(time: number): string {
  const ist = new Date(time + 330 * 60_000);
  return `${ist.getUTCFullYear()}-${ist.getUTCMonth()}-${ist.getUTCDate()}`;
}

/**
 * Session anchor in UTC for an Indian exchange on the tick's IST date.
 * NSE/BSE open at 09:15 IST (03:45 UTC); MCX at 09:00 IST (03:30 UTC).
 * This prevents 2m/10m buckets from being anchored to yesterday's last bar
 * across the overnight session gap.
 */
export function sessionAnchorUtc(time: number, exchange: string): number {
  const ist = new Date(time + 330 * 60_000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth();
  const day = ist.getUTCDate();
  const openMinutes = exchange.toUpperCase() === "MCX" ? 9 * 60 : 9 * 60 + 15;
  return Date.UTC(year, month, day) + (openMinutes - 330) * 60_000;
}
