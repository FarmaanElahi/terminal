/**
 * Server-side service for market-scoped Earnings Calendar.
 * Fetches filed board-meeting results and official outcome announcements from exchanges.
 * Persists to Cloudflare R2 under: earnings/${market}/calendar.json
 * All timestamps and dates stored in strictly UTC.
 * Zero non-null assertions (!).
 */

import {
  getIstToday,
  parseNseDateTimeToUtc,
  parseNseDateToUtc,
  type EarningsEvent,
} from "@terminal/shared";
import type { Env } from "../env";

export interface NseEventRow {
  symbol?: unknown;
  company?: unknown;
  purpose?: unknown;
  bm_desc?: unknown;
  date?: unknown;
}

export interface NseAnnouncementRow {
  symbol?: unknown;
  desc?: unknown;
  attchmntText?: unknown;
  an_dt?: unknown;
  sort_date?: unknown;
}

export interface StoredCalendarData {
  fetchedAt: number;
  events: EarningsEvent[];
}

const NSE_EVENT_URL = "https://www.nseindia.com/api/event-calendar";
const NSE_ANN_URL = "https://www.nseindia.com/api/corporate-announcements";
const NSE_HOME_URL = "https://www.nseindia.com/";
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/**
 * Format a Date object into NSE's required DD-MM-YYYY param in Asia/Kolkata timezone.
 */
function toNseParamDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata" })
    .format(date)
    .replace(/\//g, "-");
}

/**
 * Checks if a corporate announcement is an official financial results submission.
 */
export function isResultsAnnouncement(row: NseAnnouncementRow): boolean {
  if (!row || typeof row !== "object") return false;
  const desc = typeof row.desc === "string" ? row.desc.toLowerCase() : "";
  const txt = typeof row.attchmntText === "string" ? row.attchmntText.toLowerCase() : "";

  if (desc.includes("financial results")) return true;
  if (
    (desc.includes("outcome of board meeting") || desc.includes("financial")) &&
    (txt.includes("financial result") ||
      txt.includes("results for the period") ||
      txt.includes("quarterly result") ||
      txt.includes("audited result") ||
      txt.includes("unaudited result") ||
      txt.includes("half yearly result") ||
      txt.includes("financial results for the period"))
  ) {
    return true;
  }
  return txt.includes("financial results for the period");
}

/**
 * Normalizes scheduled events and correlates them with exact announcement filing timestamps.
 * All dates and timestamps are stored in strictly UTC.
 */
export function normalizeNseRows(
  calRows: NseEventRow[],
  annRows: NseAnnouncementRow[] = [],
): EarningsEvent[] {
  // 1. Index official results announcements by ticker
  const announcementsByTicker = new Map<
    string,
    { timestamp: number; iso: string; note: string }
  >();

  for (const ann of annRows) {
    if (!ann || typeof ann !== "object") continue;
    if (typeof ann.symbol !== "string" || !ann.symbol.trim()) continue;
    if (!isResultsAnnouncement(ann)) continue;

    const ticker = ann.symbol.trim().toUpperCase();
    const rawTime =
      typeof ann.sort_date === "string" && ann.sort_date.trim()
        ? ann.sort_date.trim()
        : typeof ann.an_dt === "string" && ann.an_dt.trim()
          ? ann.an_dt.trim()
          : "";

    if (!rawTime) continue;
    const parsed = parseNseDateTimeToUtc(rawTime);
    if (!parsed) continue;

    const note =
      typeof ann.attchmntText === "string" && ann.attchmntText.trim()
        ? ann.attchmntText.trim()
        : typeof ann.desc === "string" && ann.desc.trim()
          ? ann.desc.trim()
          : "";

    const existing = announcementsByTicker.get(ticker);
    // Keep the latest announcement if multiple exist
    if (!existing || parsed.timestamp > existing.timestamp) {
      announcementsByTicker.set(ticker, {
        timestamp: parsed.timestamp,
        iso: parsed.iso,
        note,
      });
    }
  }

  // 2. Process scheduled board-meeting calendar events
  const events: EarningsEvent[] = [];
  const processedTickers = new Set<string>();

  for (const row of calRows) {
    if (!row || typeof row !== "object") continue;
    if (typeof row.symbol !== "string" || !row.symbol.trim()) continue;
    if (
      typeof row.purpose !== "string" ||
      !row.purpose.toLowerCase().includes("financial results")
    ) {
      continue;
    }
    if (typeof row.date !== "string") continue;

    const parsedDate = parseNseDateToUtc(row.date);
    if (!parsedDate) continue;

    const ticker = row.symbol.trim().toUpperCase();
    const ann = announcementsByTicker.get(ticker);
    const company =
      typeof row.company === "string" && row.company.trim() ? row.company.trim() : ticker;
    const bmDesc = typeof row.bm_desc === "string" ? row.bm_desc.trim() : "";

    if (ann) {
      events.push({
        symbol: `NSE:${ticker}`,
        ticker,
        company,
        date: parsedDate.iso,
        timestamp: parsedDate.timestamp,
        announcedAt: ann.iso,
        announcedTimestamp: ann.timestamp,
        status: "announced",
        note: ann.note || bmDesc,
      });
    } else {
      events.push({
        symbol: `NSE:${ticker}`,
        ticker,
        company,
        date: parsedDate.iso,
        timestamp: parsedDate.timestamp,
        announcedAt: null,
        announcedTimestamp: null,
        status: "scheduled",
        note: bmDesc,
      });
    }

    processedTickers.add(ticker);
  }

  // 3. Catch surprise filings: companies that announced results today but had no forward calendar entry
  for (const [ticker, ann] of announcementsByTicker.entries()) {
    if (processedTickers.has(ticker)) continue;

    // Scheduled date falls back to the UTC midnight of announcement day
    const annDate = new Date(ann.timestamp);
    const scheduledMidnight = Date.UTC(
      annDate.getUTCFullYear(),
      annDate.getUTCMonth(),
      annDate.getUTCDate(),
    );

    events.push({
      symbol: `NSE:${ticker}`,
      ticker,
      company: ticker,
      date: new Date(scheduledMidnight).toISOString(),
      timestamp: scheduledMidnight,
      announcedAt: ann.iso,
      announcedTimestamp: ann.timestamp,
      status: "announced",
      note: ann.note,
    });
  }

  // 4. Sort chronologically ascending by scheduled date, then announced first, then ticker
  events.sort((a, b) => {
    if (a.timestamp !== b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    if (a.status !== b.status) {
      return a.status === "announced" ? -1 : 1;
    }
    if (a.status === "announced" && b.status === "announced") {
      const aAnn = a.announcedTimestamp ?? 0;
      const bAnn = b.announcedTimestamp ?? 0;
      if (aAnn !== bAnn) return bAnn - aAnn; // Most recently announced first
    }
    return a.ticker.localeCompare(b.ticker);
  });

  return events;
}

/**
 * Fetches fresh results and announcements from NSE and updates R2 bucket under earnings/${market}/calendar.json.
 */
export async function syncEarningsCalendar(
  env: Env,
  market = "india",
): Promise<{ count: number; fetchedAt: number }> {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 86_400_000);
  const fromDate = toNseParamDate(yesterday);
  const toDate = toNseParamDate(new Date(now.getTime() + 45 * 86_400_000));
  // Look back 2 days for corporate announcements to capture today's and yesterday's filings
  const annFromDate = toNseParamDate(new Date(now.getTime() - 2 * 86_400_000));

  let cookie = "";
  try {
    const warmRes = await fetch(NSE_HOME_URL, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
    });
    cookie = warmRes.headers.get("set-cookie") || "";
  } catch (err) {
    console.warn("[earnings-service] NSE warm-up notice:", err);
  }

  const commonHeaders = {
    "User-Agent": BROWSER_UA,
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: "https://www.nseindia.com/companies-listing/corporate-filings-event-calendar",
    ...(cookie ? { Cookie: cookie } : {}),
  };

  const calUrl = `${NSE_EVENT_URL}?from_date=${fromDate}&to_date=${toDate}`;
  const annUrl = `${NSE_ANN_URL}?index=equities&from_date=${annFromDate}&to_date=${fromDate}`;

  // Fetch scheduled calendar and corporate announcements concurrently
  const [calRes, annRes] = await Promise.all([
    fetch(calUrl, { headers: commonHeaders, signal: AbortSignal.timeout(20_000) }),
    fetch(annUrl, {
      headers: {
        ...commonHeaders,
        Referer: "https://www.nseindia.com/companies-listing/corporate-filings-announcements",
      },
      signal: AbortSignal.timeout(20_000),
    }).catch((err) => {
      console.warn("[earnings-service] Corporate announcements fetch failed (non-fatal):", err);
      return null;
    }),
  ]);

  if (!calRes.ok) {
    throw new Error(`NSE event-calendar responded with HTTP ${calRes.status}`);
  }

  const calRaw = await calRes.json();
  if (!Array.isArray(calRaw)) {
    throw new Error("NSE event-calendar returned non-array payload");
  }

  let annRaw: NseAnnouncementRow[] = [];
  if (annRes && annRes.ok) {
    try {
      const parsedAnn = await annRes.json();
      if (Array.isArray(parsedAnn)) {
        annRaw = parsedAnn as NseAnnouncementRow[];
      }
    } catch (err) {
      console.warn("[earnings-service] Failed to parse announcements JSON:", err);
    }
  }

  const events = normalizeNseRows(calRaw as NseEventRow[], annRaw);
  const fetchedAt = Date.now();
  const data: StoredCalendarData = { fetchedAt, events };

  if (env.BUCKET) {
    const key = `earnings/${market}/calendar.json`;
    await env.BUCKET.put(key, JSON.stringify(data), {
      httpMetadata: { contentType: "application/json" },
    });
    console.log(
      `[earnings-service] Synced ${events.length} earnings events (${events.filter((e) => e.status === "announced").length} announced) to R2: ${key}`,
    );
  }

  return { count: events.length, fetchedAt };
}

/**
 * Retrieves earnings calendar from R2, triggering sync on cold start or when force=true.
 * Always returns upcoming dates relative to current market day.
 */
export async function getEarningsCalendar(
  env: Env,
  market = "india",
  force = false,
): Promise<{ events: EarningsEvent[]; fetchedAt: number }> {
  const key = `earnings/${market}/calendar.json`;
  const todayIst = getIstToday();
  const todayParsed = parseNseDateToUtc(todayIst);
  const todayTimestamp = todayParsed ? todayParsed.timestamp : 0;
  // Retain yesterday's earnings so yesterday's earnings remain visible alongside today and future dates
  const minTimestamp = todayTimestamp - 86_400_000;

  // Try reading from R2 if not forcing fresh fetch
  if (!force && env.BUCKET) {
    try {
      const obj = await env.BUCKET.get(key);
      if (obj) {
        const text = await obj.text();
        const data = JSON.parse(text) as StoredCalendarData;
        if (data && Array.isArray(data.events)) {
          const upcoming = data.events.filter((e) => e.timestamp >= minTimestamp);
          return { events: upcoming, fetchedAt: data.fetchedAt };
        }
      }
    } catch (err) {
      console.warn(`[earnings-service] Failed to read ${key} from R2:`, err);
    }
  }

  // If cold or forced, fetch live from exchange
  try {
    const syncRes = await syncEarningsCalendar(env, market);
    if (env.BUCKET) {
      const obj = await env.BUCKET.get(key);
      if (obj) {
        const text = await obj.text();
        const data = JSON.parse(text) as StoredCalendarData;
        const upcoming = data.events.filter((e) => e.timestamp >= minTimestamp);
        return { events: upcoming, fetchedAt: data.fetchedAt };
      }
    }
    return { events: [], fetchedAt: syncRes.fetchedAt };
  } catch (err) {
    console.error("[earnings-service] Live sync failed, checking stale fallback:", err);

    // Stale fallback
    if (env.BUCKET) {
      try {
        const obj = await env.BUCKET.get(key);
        if (obj) {
          const text = await obj.text();
          const data = JSON.parse(text) as StoredCalendarData;
          if (data && Array.isArray(data.events)) {
            const upcoming = data.events.filter((e) => e.timestamp >= minTimestamp);
            return { events: upcoming, fetchedAt: data.fetchedAt };
          }
        }
      } catch {}
    }

    throw err;
  }
}
