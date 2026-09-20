/**
 * NSE earnings calendar — board-meeting notices companies have actually
 * filed with the exchange, cached in IDB and refreshed once per IST day.
 *
 * Source: `GET https://www.nseindia.com/api/event-calendar`, which returns
 *
 *   [{ symbol, company, purpose, bm_desc, date }]        date = "10-Aug-2026"
 *
 * and honours `from_date` / `to_date` in `DD-MM-YYYY`. It needs no cookie
 * and no Referer — only a User-Agent, which Chrome supplies — so a plain
 * `fetch()` from the SW is enough once `host_permissions` covers the host.
 *
 * Everything here is *filed* data. No estimated or vendor-modelled dates
 * are used, which is also why the forward horizon is short: companies file
 * board-meeting notices roughly two days ahead, so the list typically
 * reaches only ~7-9 days out and grows as more companies file.
 *
 * We fetch **forward-only** (`from_date` = today). Past dates never enter
 * the cache, so a date that has already passed can never be presented as a
 * company's next earnings date.
 *
 * Refresh policy: a 60-minute alarm calls `readCalendar({})`, which no-ops
 * unless the IST day has rolled over since the cached copy was written.
 * That gives "once a day" without depending on an exact daily alarm fire —
 * MV3 reaps the service worker, so a strictly daily alarm cannot be relied
 * on to land.
 */

import { addDays, istToday, parseNseDate, toNseParam } from "../lib/ist-date.js";
import type { EarningsEvent } from "../lib/protocol.js";
import { getOne, putOne, STORE_EARNINGS } from "../lib/storage/idb.js";

const ALARM_NAME = "terminal:earnings-refresh";
const ALARM_INTERVAL_MIN = 60;

const CACHE_KEY = "nse:v1";
const CACHE_VERSION = 1;

const CALENDAR_URL = "https://www.nseindia.com/api/event-calendar";
const NSE_HOME = "https://www.nseindia.com/";

/**
 * How far ahead to ask for. Comfortably beyond what NSE actually holds
 * (~7-9 days of filings) so we never clip the window ourselves — the
 * horizon is set by what companies have filed, not by this number.
 */
const WINDOW_DAYS = 45;

const FETCH_TIMEOUT_MS = 20_000;

/** Only board meetings that include results. Dividends/buybacks/splits are out. */
const RESULTS_PURPOSE = "financial results";

/**
 * Purpose tokens too generic to be worth badging. `"Other business matters"`
 * rides along on roughly a quarter of all filings and says nothing, so it
 * would be pure noise next to a genuinely informative "+ Dividend".
 */
const NOISE_PURPOSES = ["other business matters"];

/** Cached record as stored in IDB. */
interface CalendarRecord {
  key: string;
  version: number;
  /** Epoch ms of the successful fetch. */
  fetchedAt: number;
  /** IST day (`YYYY-MM-DD`) the fetch happened on — the daily-refresh gate. */
  fetchedDay: string;
  events: EarningsEvent[];
}

/** Raw row shape from NSE. Every field is validated before use. */
interface NseRow {
  symbol?: unknown;
  company?: unknown;
  purpose?: unknown;
  bm_desc?: unknown;
  date?: unknown;
}

/**
 * De-dupes concurrent refreshes. The widget, the chart, and the alarm can
 * all ask at once on SW wake-up; without this they would each fire their
 * own request against NSE.
 */
let inFlight: Promise<CalendarRecord> | null = null;

/**
 * Wire up the recurring alarm. Idempotent — safe to call on every SW boot,
 * since `chrome.alarms.create` replaces an alarm of the same name. The
 * listener is attached at top level so it survives suspend/resume.
 */
export function setupEarningsCalendar(): void {
  void scheduleAlarm();
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) return;
    // No-ops unless the IST day rolled over — see the refresh policy above.
    void readCalendar({}).catch((err: unknown) => {
      console.warn("[terminal:earnings] scheduled refresh failed:", err);
    });
  });
}

/**
 * Per-symbol lookup for the tradingview.com content script, which has no
 * Port bus (that's sidepanel-only) and so asks over `sendMessage`.
 *
 * Registered at **module scope**, deliberately — not inside
 * `setupEarningsCalendar()`. That runs from `boot()` in `background/index.ts`
 * after several `await`s, and a content script's `sendMessage` is itself what
 * wakes a reaped MV3 service worker. If the listener is only attached after
 * those awaits, the very message that started the worker arrives before
 * anything is listening, `sendMessage` rejects with "receiving end does not
 * exist", and the note silently never renders. Attaching during module
 * evaluation closes that race.
 */
chrome.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
  if (raw === null || typeof raw !== "object") return undefined;
  const m = raw as { type?: unknown; symbol?: unknown };
  if (m.type !== "earnings-for-symbol") return undefined;
  if (typeof m.symbol !== "string") {
    sendResponse({ date: null, error: "missing symbol" });
    return undefined;
  }
  void lookupSymbol(m.symbol).then(sendResponse);
  // Keeps the message channel open for the async reply above.
  return true;
});

/**
 * Earliest filed future date for one symbol, or `null` when the company has
 * nothing upcoming on file. Never rejects — the content script treats any
 * failure as "show nothing", and an error on tradingview.com should not be
 * louder than that.
 */
async function lookupSymbol(
  symbol: string,
): Promise<{ date: string | null; error?: string }> {
  try {
    const { events } = await readCalendar({});
    const upper = symbol.toUpperCase();
    // TradingView hands back either `NSE:RELIANCE` or a bare `RELIANCE`
    // depending on which API surfaced it, so accept both. Prefixing a bare
    // ticker with `NSE:` is safe: a US ticker simply won't match anything
    // in an NSE-only calendar.
    const candidates = upper.includes(":") ? [upper] : [`NSE:${upper}`];
    // `events` is sorted ascending and already forward-only, so the first
    // match is the next filed date.
    const hit = events.find((e) => candidates.includes(e.symbol.toUpperCase()));
    return { date: hit?.date ?? null };
  } catch (err) {
    return {
      date: null,
      error: err instanceof Error ? err.message : "lookup failed",
    };
  }
}

async function scheduleAlarm(): Promise<void> {
  try {
    await chrome.alarms.create(ALARM_NAME, {
      periodInMinutes: ALARM_INTERVAL_MIN,
      // Warm the cache shortly after boot so the first widget open is
      // instant rather than waiting on a cold fetch.
      delayInMinutes: 1,
    });
  } catch (err) {
    console.warn("[terminal:earnings] failed to create alarm:", err);
  }
}

/**
 * The cached calendar, refetching when the copy is missing, was written on
 * an earlier IST day, or `force` is set.
 *
 * If a refetch fails but a stale copy exists, the stale copy is returned
 * rather than an error — a day-old calendar is far more useful than an
 * empty widget, and its `fetchedAt` tells the UI how old it is.
 */
export async function readCalendar(opts: {
  force?: boolean;
}): Promise<{ events: EarningsEvent[]; fetchedAt: number }> {
  const today = istToday();
  const cached = await readCache();

  const usable =
    cached !== null &&
    cached.version === CACHE_VERSION &&
    cached.fetchedDay === today &&
    opts.force !== true;

  if (usable) {
    return { events: futureOnly(cached.events, today), fetchedAt: cached.fetchedAt };
  }

  try {
    const fresh = await refresh(today);
    return { events: futureOnly(fresh.events, today), fetchedAt: fresh.fetchedAt };
  } catch (err) {
    if (cached !== null && cached.version === CACHE_VERSION) {
      console.warn(
        "[terminal:earnings] refresh failed — serving cached copy from",
        cached.fetchedDay,
        err,
      );
      return { events: futureOnly(cached.events, today), fetchedAt: cached.fetchedAt };
    }
    throw err;
  }
}

/** Fetch + persist, collapsing concurrent callers onto one request. */
function refresh(today: string): Promise<CalendarRecord> {
  if (inFlight !== null) return inFlight;
  inFlight = (async () => {
    const events = await fetchNseCalendar(today);
    const record: CalendarRecord = {
      key: CACHE_KEY,
      version: CACHE_VERSION,
      fetchedAt: Date.now(),
      fetchedDay: today,
      events,
    };
    await putOne(STORE_EARNINGS, record);
    console.log(
      `[terminal:earnings] cached ${String(events.length)} filed result dates across ` +
        `${String(new Set(events.map((e) => e.date)).size)} days`,
    );
    return record;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function readCache(): Promise<CalendarRecord | null> {
  try {
    const rec = await getOne<CalendarRecord>(STORE_EARNINGS, CACHE_KEY);
    if (rec === null || !Array.isArray(rec.events)) return null;
    return rec;
  } catch (err) {
    console.warn("[terminal:earnings] cache read failed:", err);
    return null;
  }
}

/**
 * Hit NSE for `[today, today + WINDOW_DAYS]` and normalize.
 *
 * NSE occasionally answers a cold client with an interstitial instead of
 * JSON. One retry after touching the home page seeds whatever cookie it
 * wanted; beyond that we give up and let the caller fall back to cache.
 */
async function fetchNseCalendar(today: string): Promise<EarningsEvent[]> {
  const url = new URL(CALENDAR_URL);
  url.searchParams.set("from_date", toNseParam(today));
  url.searchParams.set("to_date", toNseParam(addDays(today, WINDOW_DAYS)));

  let rows = await tryFetchRows(url);
  if (rows === null) {
    await warmUpSession();
    rows = await tryFetchRows(url);
  }
  if (rows === null) throw new Error("NSE event-calendar returned no usable JSON");

  return normalize(rows, today);
}

async function tryFetchRows(url: URL): Promise<NseRow[] | null> {
  try {
    const res = await fetch(url, {
      // Attach any nseindia.com cookies the user's browser already holds —
      // closer to a real browser request, and harmless when there are none.
      credentials: "include",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[terminal:earnings] NSE responded HTTP ${String(res.status)}`);
      return null;
    }
    const body: unknown = await res.json();
    return Array.isArray(body) ? (body as NseRow[]) : null;
  } catch (err) {
    console.warn("[terminal:earnings] NSE fetch failed:", err);
    return null;
  }
}

async function warmUpSession(): Promise<void> {
  try {
    await fetch(NSE_HOME, {
      credentials: "include",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    // Best-effort only — the retry may still succeed without it.
  }
}

/**
 * Keep result-bearing board meetings, convert to our shape, drop anything
 * already in the past, and sort nearest-first.
 *
 * `purpose` is a slash-joined list (`"Financial Results/Dividend"`), so we
 * substring-match rather than compare exactly. The remaining tokens are
 * preserved in `extras` — they annotate an earnings row rather than adding
 * a separate event.
 */
function normalize(rows: NseRow[], today: string): EarningsEvent[] {
  const out: EarningsEvent[] = [];
  for (const row of rows) {
    if (typeof row.symbol !== "string" || row.symbol === "") continue;
    if (typeof row.purpose !== "string") continue;
    if (!row.purpose.toLowerCase().includes(RESULTS_PURPOSE)) continue;
    if (typeof row.date !== "string") continue;

    const date = parseNseDate(row.date);
    if (date === null || date < today) continue;

    const ticker = row.symbol.trim();
    out.push({
      symbol: `NSE:${ticker}`,
      ticker,
      company: typeof row.company === "string" ? row.company.trim() : ticker,
      date,
      extras: extrasOf(row.purpose),
      note: typeof row.bm_desc === "string" ? row.bm_desc.trim() : "",
    });
  }
  out.sort((a, b) => (a.date === b.date ? a.ticker.localeCompare(b.ticker) : a.date < b.date ? -1 : 1));
  return out;
}

/** `"Financial Results/Dividend"` → `["Dividend"]`. Empty for plain results. */
function extrasOf(purpose: string): string[] {
  return purpose
    .split("/")
    .map((p) => p.trim())
    .filter((p) => {
      if (p === "") return false;
      const lower = p.toLowerCase();
      if (lower.includes(RESULTS_PURPOSE)) return false;
      return !NOISE_PURPOSES.includes(lower);
    });
}

/** Drop events that have fallen behind `today` since the cache was written. */
function futureOnly(events: EarningsEvent[], today: string): EarningsEvent[] {
  return events.filter((e) => e.date >= today);
}
