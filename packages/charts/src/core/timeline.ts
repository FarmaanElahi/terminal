/**
 * Logical timeline projection for the empty margins on either side of the
 * loaded bars. The chart is index-based, so drawings and the crosshair need a
 * deterministic real timestamp for indexes outside [0, bars.length - 1].
 *
 * The projection is derived only from the loaded bars, timeframe and exchange
 * session. It does not invent OHLC bars or extend the study arrays.
 */

import { zonedParts } from "./session.js";
import { timeframeAmount, timeframeStepMs, timeframeUnit } from "./timeframe.js";
import type { Bar, SessionInfo, Timeframe } from "./types.js";

const DAY_MS = 86_400_000;

export interface TimelineProjectionOptions {
  bars: readonly Bar[];
  timeframe: Timeframe;
  session: SessionInfo;
  /** Empty logical bars exposed before index 0. */
  pastBars?: number;
  /** Empty logical bars exposed after the last data bar. */
  futureBars?: number;
}

export interface TimelineProjection {
  /** Real timestamp for a display index; fractional indexes interpolate. */
  timeAt(index: number): number;
  /** Nearest display index for a timestamp, including projected margins. */
  indexForTime(time: number): number;
  readonly pastBars: number;
  readonly futureBars: number;
}

function nearestIndex(times: readonly number[], time: number): number {
  if (!times.length) return -1;
  let lo = 0;
  let hi = times.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const value = times[mid];
    if (value == null) break;
    if (value === time) return mid;
    if (value < time) lo = mid + 1;
    else hi = mid - 1;
  }
  if (hi < 0) return 0;
  if (lo >= times.length) return times.length - 1;
  const before = times[hi];
  const after = times[lo];
  if (before == null || after == null) return lo;
  return time - before <= after - time ? hi : lo;
}

function averageBarGap(bars: readonly Bar[]): number {
  const count = Math.min(80, bars.length - 1);
  if (count <= 0) return DAY_MS;
  let total = 0;
  let samples = 0;
  for (let index = bars.length - count; index < bars.length; index += 1) {
    const previous = bars[index - 1];
    const current = bars[index];
    if (!previous || !current) continue;
    const gap = current.t - previous.t;
    if (gap > 0) {
      total += gap;
      samples += 1;
    }
  }
  return samples ? total / samples : DAY_MS;
}

function addCalendarMonths(timestamp: number, months: number): number {
  const date = new Date(timestamp);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + months,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
}

function isTradingDay(timestamp: number, session: SessionInfo): boolean {
  return session.weekdays.includes(zonedParts(timestamp, session.timezone).weekday);
}

function stepTimestamp(
  timestamp: number,
  direction: 1 | -1,
  timeframe: Timeframe,
  session: SessionInfo,
  fallbackStepMs: number,
): number {
  const unit = timeframeUnit(timeframe);
  const amount = timeframeAmount(timeframe) ?? 1;
  if (unit === "M") return addCalendarMonths(timestamp, direction * amount);
  const stepMs = timeframeStepMs(timeframe) ?? fallbackStepMs;
  let next = timestamp + direction * stepMs;
  if (unit === "D") {
    let guard = 0;
    while (!isTradingDay(next, session) && guard < 14) {
      next += direction * DAY_MS;
      guard += 1;
    }
  }
  return next;
}

/**
 * Build a deterministic timestamp map for the configured empty margins.
 * Times are ascending; every virtual index is exactly one timeframe step from
 * its neighbour, with weekends skipped for day bars.
 */
export function createTimelineProjection(options: TimelineProjectionOptions): TimelineProjection {
  const { bars, timeframe, session } = options;
  const pastBars = Math.max(0, Math.round(options.pastBars ?? 500));
  const futureBars = Math.max(0, Math.round(options.futureBars ?? 500));
  if (!bars.length) {
    return {
      pastBars,
      futureBars,
      timeAt: () => 0,
      indexForTime: () => -1,
    };
  }

  const first = bars[0]!;
  const last = bars[bars.length - 1]!;
  const fallbackStepMs = averageBarGap(bars);
  const dataTimes = bars.map((bar) => bar.t);

  const pastTimes = new Array<number>(pastBars);
  let cursor = first.t;
  for (let index = pastBars - 1; index >= 0; index -= 1) {
    cursor = stepTimestamp(cursor, -1, timeframe, session, fallbackStepMs);
    pastTimes[index] = cursor;
  }

  const futureTimes = new Array<number>(futureBars);
  cursor = last.t;
  for (let index = 0; index < futureBars; index += 1) {
    cursor = stepTimestamp(cursor, 1, timeframe, session, fallbackStepMs);
    futureTimes[index] = cursor;
  }

  function integerTimeAt(index: number): number {
    if (index < 0) {
      const offset = Math.max(0, pastBars + index);
      return pastTimes[offset] ?? first.t;
    }
    if (index >= bars.length) {
      const offset = Math.min(futureBars - 1, index - bars.length);
      return futureTimes[offset] ?? last.t;
    }
    return dataTimes[index] ?? last.t;
  }

  function timeAt(index: number): number {
    if (!Number.isFinite(index)) return 0;
    const clampedIndex = Math.max(-pastBars, Math.min(bars.length - 1 + futureBars, index));
    const lower = Math.floor(clampedIndex);
    const fraction = clampedIndex - lower;
    if (fraction === 0) return integerTimeAt(lower);
    const upper = lower + 1;
    const start = integerTimeAt(lower);
    const end = integerTimeAt(upper);
    return start + (end - start) * fraction;
  }

  function indexForTime(time: number): number {
    if (!Number.isFinite(time)) return -1;
    if (time < first.t) {
      if (!pastTimes.length) return 0;
      return nearestIndex(pastTimes, time) - pastBars;
    }
    if (time > last.t) {
      if (!futureTimes.length) return bars.length - 1;
      return bars.length + nearestIndex(futureTimes, time);
    }
    return nearestIndex(dataTimes, time);
  }

  return { timeAt, indexForTime, pastBars, futureBars };
}
