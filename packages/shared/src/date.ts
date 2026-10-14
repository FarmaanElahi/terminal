/**
 * Standard date helpers for market dates and calendars.
 * All persistence and server comparisons are strictly UTC.
 * Client display helpers convert UTC timestamps into the user's local timezone.
 * Zero non-null assertions (!).
 */

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/**
 * Returns current date in Asia/Kolkata as "YYYY-MM-DD".
 */
export function getIstToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Returns yesterday's date in Asia/Kolkata as "YYYY-MM-DD".
 */
export function getIstYesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Returns today's UTC midnight epoch ms.
 */
export function getUtcTodayMidnight(now = new Date()): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Returns today's UTC date as ISO "YYYY-MM-DDTHH:mm:ss.sssZ" at midnight.
 */
export function getUtcTodayIso(now = new Date()): string {
  return new Date(getUtcTodayMidnight(now)).toISOString();
}

/**
 * Parses raw NSE calendar date ("13-Oct-2026", "2026-10-13", or "13-10-2026")
 * into strictly UTC midnight timestamp and ISO string.
 */
export function parseNseDateToUtc(
  raw: string,
): { iso: string; timestamp: number } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const s = raw.trim();

  // Match "13-Oct-2026" or "1-Oct-2026"
  const wordMatch = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (wordMatch) {
    const day = Number(wordMatch[1]);
    const monthKey = wordMatch[2]?.toLowerCase();
    const month = monthKey && monthKey in MONTHS ? MONTHS[monthKey] : undefined;
    const year = Number(wordMatch[3]);
    if (month !== undefined && !Number.isNaN(day) && !Number.isNaN(year)) {
      const ts = Date.UTC(year, month, day);
      return { iso: new Date(ts).toISOString(), timestamp: ts };
    }
  }

  // Match "2026-10-13"
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (!Number.isNaN(year) && !Number.isNaN(month) && !Number.isNaN(day)) {
      const ts = Date.UTC(year, month, day);
      return { iso: new Date(ts).toISOString(), timestamp: ts };
    }
  }

  // Match "13-10-2026"
  const numMatch = s.match(/^(\d{1,2})-(\d{2})-(\d{4})$/);
  if (numMatch) {
    const day = Number(numMatch[1]);
    const month = Number(numMatch[2]) - 1;
    const year = Number(numMatch[3]);
    if (!Number.isNaN(day) && !Number.isNaN(month) && !Number.isNaN(year)) {
      const ts = Date.UTC(year, month, day);
      return { iso: new Date(ts).toISOString(), timestamp: ts };
    }
  }

  return null;
}

/**
 * Parses raw NSE calendar date ("13-Oct-2026") into ISO "YYYY-MM-DD".
 * Maintained for backward compatibility.
 */
export function parseNseDate(raw: string): string | null {
  const parsed = parseNseDateToUtc(raw);
  return parsed ? parsed.iso.slice(0, 10) : null;
}

/**
 * Parses raw NSE corporate announcement timestamp ("13-Oct-2026 21:18:37" or "2026-10-13 21:18:37")
 * which is recorded in Asia/Kolkata (IST = UTC+05:30) into exact UTC epoch ms and ISO string.
 */
export function parseNseDateTimeToUtc(
  raw: string,
): { iso: string; timestamp: number } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const s = raw.trim();

  let d: Date;
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(s)) {
    d = new Date(s.replace(" ", "T") + "+05:30");
  } else if (/^\d{1,2}-[A-Za-z]{3}-\d{4}\s+\d{2}:\d{2}:\d{2}$/.test(s)) {
    d = new Date(`${s} GMT+0530`);
  } else {
    d = new Date(s);
  }

  if (Number.isNaN(d.getTime())) return null;
  return { iso: d.toISOString(), timestamp: d.getTime() };
}

/**
 * Formats a UTC timestamp into client's local time (e.g. "21:18" or "09:18").
 */
export function formatLocalTime(timestampMs: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestampMs));
}

/**
 * Formats a date (timestamp ms or ISO string) into short weekday, day, and month (e.g. "Tue 13 Oct").
 */
export function formatLocalDateLabel(val: number | string): string {
  const d = typeof val === "number" ? new Date(val) : new Date(val);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

/**
 * Formats "YYYY-MM-DD" or ISO string as "Tue 13 Oct" in UTC.
 * Kept for backward compatibility.
 */
export function formatDayLabel(val: string): string {
  const [y, m, d] = val.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return val;
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

/**
 * Returns human-readable relative distance from today in client's local calendar:
 * "Today", "Tomorrow", "in 4 days", or null for past dates.
 */
export function getRelativeDayLabel(
  dateOrIso: string | number,
  todayIsoOrTs?: string | number,
): string | null {
  const targetDate = typeof dateOrIso === "number" ? new Date(dateOrIso) : new Date(dateOrIso);
  const baseDate =
    todayIsoOrTs !== undefined
      ? typeof todayIsoOrTs === "number"
        ? new Date(todayIsoOrTs)
        : new Date(todayIsoOrTs)
      : new Date();

  // Reset to midnight in local timezone for day comparison
  const targetMidnight = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
  ).getTime();
  const baseMidnight = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
  ).getTime();

  const diffDays = Math.round((targetMidnight - baseMidnight) / 86_400_000);
  if (diffDays < -1) return null;
  if (diffDays === -1) return "Yesterday";
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  return `in ${diffDays} days`;
}
