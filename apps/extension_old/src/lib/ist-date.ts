/**
 * IST calendar-date helpers, shared by the SW's earnings fetcher and the
 * widgets that render it.
 *
 * NSE publishes board-meeting dates as bare IST calendar dates with no time
 * component, so everything here stays in `YYYY-MM-DD` string space rather
 * than round-tripping through `Date`. That format sorts and compares
 * lexicographically, which keeps "is this in the future" a string compare
 * and sidesteps the usual local-midnight-vs-IST-midnight bugs.
 */

const MONTHS: Readonly<Record<string, string>> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/**
 * Today in Asia/Kolkata as `YYYY-MM-DD`. `en-CA` formats in exactly that
 * shape, so no manual part assembly is needed.
 *
 * Always IST, never the user's local timezone — the calendar is an Indian
 * market artifact, and a user in New York should see the same "today" the
 * exchange does.
 */
export function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** `"10-Aug-2026"` → `"2026-08-10"`, or `null` when unparseable. */
export function parseNseDate(raw: string): string | null {
  const [d, mon, y] = raw.trim().split("-");
  if (d === undefined || mon === undefined || y === undefined) return null;
  const month = MONTHS[mon.toLowerCase().slice(0, 3)];
  if (month === undefined) return null;
  const day = d.padStart(2, "0");
  if (!/^\d{2}$/.test(day) || !/^\d{4}$/.test(y)) return null;
  return `${y}-${month}-${day}`;
}

/** `"2026-08-10"` → `"10-08-2026"`, the form NSE's query params want. */
export function toNseParam(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d ?? ""}-${m ?? ""}-${y ?? ""}`;
}

/** Add whole days to a `YYYY-MM-DD` string. UTC math — IST has no DST. */
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
  );
}

/**
 * `"2026-08-10"` → `"Mon 10 Aug"`. Formatted in UTC deliberately: the string
 * already *is* an IST calendar date, so re-interpreting it in any local zone
 * would shift it by a day for users west of London.
 */
export function formatDayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/**
 * Human distance from today: `"Today"`, `"Tomorrow"`, or `"in 4 days"`.
 * Returns `null` for dates in the past, which callers treat as "don't show".
 */
export function relativeDayLabel(iso: string, today: string): string | null {
  const delta = daysBetween(today, iso);
  if (delta < 0) return null;
  if (delta === 0) return "Today";
  if (delta === 1) return "Tomorrow";
  return `in ${String(delta)} days`;
}

/**
 * Epoch **seconds** at 09:15 IST on the given date — the market open.
 *
 * Used for chart markers: the calendar carries no intraday component, and
 * anchoring at midnight would drop the marker on the previous session's bar
 * on any intraday resolution. 09:15 IST is 03:45 UTC.
 */
export function istOpenEpochSec(iso: string): number {
  return Math.floor(Date.parse(`${iso}T03:45:00Z`) / 1000);
}
