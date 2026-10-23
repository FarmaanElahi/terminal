/**
 * Pure, deterministic bar resampling.
 *
 * Time-based buckets are anchored to the exchange session open, never UTC
 * midnight or the host browser timezone. Calendar buckets (day/week/month/
 * quarter/year) use the exchange-local calendar date. Holidays and half-days
 * are intentionally out of scope; no bars are invented or dropped.
 *
 * Tick/volume/range bars are built from an ordered trade stream. A trade that
 * crosses a threshold closes the current bar (volume/range bars can therefore
 * exceed their nominal threshold by one trade). A final partial bar is kept.
 */

import type { Bar, SessionInfo, Timeframe } from "./types.js";
import { parseClock, zonedParts, zonedTimeToUtc } from "./session.js";
import {
  formatTimeframe,
  isCustomTimeframe,
  isIntradayTimeframe,
  parseTimeframe,
  timeframeStepMs,
  timeframeUnit,
} from "./timeframe.js";

export interface Trade {
  /** Trade time, UTC epoch milliseconds. */
  t: number;
  price: number;
  /** Traded size in base units. */
  volume: number;
}

export interface ResampleOptions {
  /** Exchange session/timezone used to anchor intraday buckets. */
  session?: SessionInfo;
}

/** Explicit, deterministic fallback when no exchange session is supplied. */
export const UTC_SESSION: SessionInfo = {
  timezone: "UTC",
  open: "00:00",
  close: "23:59",
  weekdays: [0, 1, 2, 3, 4, 5, 6],
};

type MaybeBar = Bar | null | undefined;
type MaybeTrade = Trade | null | undefined;

function isFiniteBar(bar: MaybeBar): bar is Bar {
  return (
    bar != null &&
    Number.isFinite(bar.t) &&
    Number.isFinite(bar.o) &&
    Number.isFinite(bar.h) &&
    Number.isFinite(bar.l) &&
    Number.isFinite(bar.c)
  );
}

function isFiniteTrade(trade: MaybeTrade): trade is Trade {
  return (
    trade != null &&
    Number.isFinite(trade.t) &&
    Number.isFinite(trade.price) &&
    Number.isFinite(trade.volume)
  );
}

function sortBars(bars: readonly MaybeBar[]): Bar[] {
  return bars
    .filter(isFiniteBar)
    .slice()
    .sort((a, b) => a.t - b.t);
}

function sortTrades(trades: readonly MaybeTrade[]): Trade[] {
  return trades
    .filter(isFiniteTrade)
    .slice()
    .sort((a, b) => a.t - b.t);
}

function aggregateBars(group: readonly Bar[], timestamp?: number): Bar {
  const first = group[0];
  const last = group[group.length - 1];
  if (!first || !last) throw new Error("Cannot aggregate an empty bar group");
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const bar of group) {
    high = Math.max(high, bar.h);
    low = Math.min(low, bar.l);
    volume += Number.isFinite(bar.v) ? Math.max(0, bar.v) : 0;
  }
  return {
    t: timestamp ?? first.t,
    o: first.o,
    h: high,
    l: low,
    c: last.c,
    v: volume,
  };
}

function localParts(timestamp: number, session: SessionInfo) {
  return zonedParts(timestamp, session.timezone);
}

function dayKey(timestamp: number, session: SessionInfo): string {
  return localParts(timestamp, session).dateKey;
}

function weekKey(timestamp: number, session: SessionInfo): string {
  const parts = localParts(timestamp, session);
  const ordinal = Date.UTC(parts.year, parts.month - 1, parts.day);
  const monday = ordinal - ((parts.weekday + 6) % 7) * 86_400_000;
  return String(monday);
}

function monthKey(timestamp: number, session: SessionInfo): string {
  const parts = localParts(timestamp, session);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}`;
}

function quarterKey(timestamp: number, session: SessionInfo): string {
  const parts = localParts(timestamp, session);
  return `${parts.year}-Q${Math.floor((parts.month - 1) / 3) + 1}`;
}

function yearKey(timestamp: number, session: SessionInfo): string {
  return String(localParts(timestamp, session).year);
}

function calendarKey(timestamp: number, timeframe: Timeframe, session: SessionInfo): string {
  if (timeframe === "1W") return weekKey(timestamp, session);
  if (timeframe === "1M") return monthKey(timestamp, session);
  if (timeframe === "3M") return quarterKey(timestamp, session);
  if (timeframe === "12M") return yearKey(timestamp, session);
  return dayKey(timestamp, session);
}

function intradayBucketStart(timestamp: number, stepMs: number, session: SessionInfo): number {
  const parts = localParts(timestamp, session);
  const wallDate = Date.UTC(parts.year, parts.month - 1, parts.day);
  const openMs = parseClock(session.open) * 60_000;
  const elapsedMs =
    (parts.hour * 60 + parts.minute) * 60_000 +
    parts.second * 1000 +
    parts.millisecond -
    openMs;
  const bucket = Math.floor(elapsedMs / stepMs);
  const wallBucket = wallDate + openMs + bucket * stepMs;
  return zonedTimeToUtc(wallBucket, session.timezone);
}

/**
 * Resample time-based bars. Intraday buckets align to the exchange session
 * open; daily/weekly/monthly/quarterly/yearly buckets use exchange-local
 * calendar dates. Input may be unsorted, contain nulls, or have gaps.
 */
export function resampleBars(
  bars: readonly MaybeBar[],
  timeframe: Timeframe,
  options: ResampleOptions = {},
): Bar[] {
  if (isCustomTimeframe(timeframe)) {
    throw new Error(
      `Timeframe ${formatTimeframe(timeframe)} requires a trade stream; use buildTradeBars().`,
    );
  }
  const session = options.session ?? UTC_SESSION;
  const sorted = sortBars(bars);
  if (!sorted.length) return [];

  const unit = timeframeUnit(timeframe);
  if (unit === "M" || timeframe === "1D" || timeframe === "1W") {
    const groups = new Map<string, Bar[]>();
    for (const bar of sorted) {
      const key = calendarKey(bar.t, timeframe, session);
      const group = groups.get(key);
      if (group) group.push(bar);
      else groups.set(key, [bar]);
    }
    return [...groups.values()].map((group) => aggregateBars(group));
  }

  if (!isIntradayTimeframe(timeframe)) {
    throw new Error(`Unsupported time-based timeframe: ${formatTimeframe(timeframe)}`);
  }
  const stepMs = timeframeStepMs(timeframe);
  if (!stepMs) throw new Error(`Timeframe ${formatTimeframe(timeframe)} has no fixed step`);

  const groups = new Map<number, Bar[]>();
  for (const bar of sorted) {
    const key = intradayBucketStart(bar.t, stepMs, session);
    const group = groups.get(key);
    if (group) group.push(bar);
    else groups.set(key, [bar]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([timestamp, group]) => aggregateBars(group, timestamp));
}

function aggregateTrades(group: readonly Trade[]): Bar {
  const first = group[0];
  const last = group[group.length - 1];
  if (!first || !last) throw new Error("Cannot aggregate an empty trade group");
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const trade of group) {
    high = Math.max(high, trade.price);
    low = Math.min(low, trade.price);
    volume += Math.max(0, trade.volume);
  }
  return { t: first.t, o: first.price, h: high, l: low, c: last.price, v: volume };
}

function customDefinition(timeframe: Timeframe) {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null || typeof parsed === "string") {
    throw new Error(`Timeframe ${String(timeframe)} is not a custom tick/volume/range definition.`);
  }
  return parsed;
}

/**
 * Build tick, volume or range bars from trades. Trades are sorted first, so
 * out-of-order feeds produce the same deterministic result. Remainders are
 * emitted as a final partial bar.
 */
export function buildTradeBars(
  trades: readonly MaybeTrade[],
  timeframe: Timeframe,
): Bar[] {
  const definition = customDefinition(timeframe);
  const sorted = sortTrades(trades);
  if (!sorted.length) return [];
  const out: Bar[] = [];

  if (definition.type === "tick") {
    const size = Math.max(1, Math.round(definition.value));
    for (let index = 0; index < sorted.length; index += size) {
      out.push(aggregateTrades(sorted.slice(index, index + size)));
    }
    return out;
  }

  if (definition.type === "volume") {
    const threshold = Math.max(Number.EPSILON, definition.value);
    let group: Trade[] = [];
    let volume = 0;
    for (const trade of sorted) {
      group.push(trade);
      volume += Math.max(0, trade.volume);
      if (volume >= threshold) {
        out.push(aggregateTrades(group));
        group = [];
        volume = 0;
      }
    }
    if (group.length) out.push(aggregateTrades(group));
    return out;
  }

  const threshold = Math.max(Number.EPSILON, definition.value);
  let group: Trade[] = [];
  let high = -Infinity;
  let low = Infinity;
  for (const trade of sorted) {
    group.push(trade);
    high = Math.max(high, trade.price);
    low = Math.min(low, trade.price);
    if (high - low >= threshold) {
      out.push(aggregateTrades(group));
      group = [];
      high = -Infinity;
      low = Infinity;
    }
  }
  if (group.length) out.push(aggregateTrades(group));
  return out;
}
