/** Session/timezone helpers. Pure; uses Intl for DST-safe local time conversion. */

import type { Bar, SessionInfo } from "./types.js";

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
  weekday: number;
  dateKey: string;
  minuteOfDay: number;
}

const WEEKDAYS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const existing = formatterCache.get(timeZone);
  if (existing) return existing;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  });
  formatterCache.set(timeZone, created);
  return created;
}

export function zonedParts(timestamp: number, timeZone: string): ZonedParts {
  const parts = formatter(timeZone).formatToParts(new Date(timestamp));
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "0";
  const year = Number(read("year"));
  const month = Number(read("month"));
  const day = Number(read("day"));
  const hour = Number(read("hour")) % 24;
  const minute = Number(read("minute"));
  const second = Number(read("second"));
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    millisecond: ((timestamp % 1000) + 1000) % 1000,
    weekday: WEEKDAYS[read("weekday")] ?? 0,
    dateKey: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    minuteOfDay: hour * 60 + minute,
  };
}

function timezoneOffsetMs(timestamp: number, timeZone: string): number {
  const parts = zonedParts(timestamp, timeZone);
  const wall = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond,
  );
  return wall - timestamp;
}

/**
 * Convert a wall-clock value encoded as `Date.UTC(...)` in the target zone to
 * a UTC epoch millisecond. Uses a bounded fixed-point iteration so DST offsets
 * resolve without relying on the host/browser timezone.
 */
export function zonedTimeToUtc(wallMs: number, timeZone: string): number {
  let guess = wallMs;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = wallMs - timezoneOffsetMs(guess, timeZone);
    if (next === guess) return next;
    guess = next;
  }
  return guess;
}

/** UTC timestamp of the exchange session open on the timestamp's local date. */
export function sessionOpenTimestamp(timestamp: number, session: SessionInfo): number {
  const parts = zonedParts(timestamp, session.timezone);
  const open = parseClock(session.open);
  return zonedTimeToUtc(
    Date.UTC(parts.year, parts.month - 1, parts.day, Math.floor(open / 60), open % 60),
    session.timezone,
  );
}

export function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map((part) => Number(part));
  return (Number.isFinite(hours) ? hours ?? 0 : 0) * 60 + (Number.isFinite(minutes) ? minutes ?? 0 : 0);
}

export function isSessionOpen(timestamp: number, session: SessionInfo): boolean {
  const parts = zonedParts(timestamp, session.timezone);
  if (!session.weekdays.includes(parts.weekday)) return false;
  return parts.minuteOfDay >= parseClock(session.open) && parts.minuteOfDay < parseClock(session.close);
}

export function sessionDateKey(timestamp: number, session: SessionInfo): string {
  return zonedParts(timestamp, session.timezone).dateKey;
}

export function groupBarsBySession(
  bars: readonly Bar[],
  session: SessionInfo,
): Map<string, Bar[]> {
  const groups = new Map<string, Bar[]>();
  for (const bar of bars) {
    const key = sessionDateKey(bar.t, session);
    const group = groups.get(key);
    if (group) group.push(bar);
    else groups.set(key, [bar]);
  }
  return groups;
}

export function previousSessionBars(
  bars: readonly Bar[],
  index: number,
  session: SessionInfo,
): Bar[] {
  const target = bars[index];
  if (!target) return [];
  const targetKey = sessionDateKey(target.t, session);
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const bar = bars[cursor];
    if (!bar) break;
    const key = sessionDateKey(bar.t, session);
    if (key !== targetKey) return groupBarsBySession(bars.slice(0, cursor + 1), session).get(key) ?? [];
  }
  return [];
}
