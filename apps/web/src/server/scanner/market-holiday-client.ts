/**
 * Market Holiday & Trading Session Client.
 * Queries Upstox Market Holidays API to detect exchange closures and special trading sessions.
 * Zero non-null assertions (!).
 */

export interface UpstoxExchangeTiming {
  exchange: string;
  start_time: number;
  end_time: number;
}

export interface UpstoxHolidayItem {
  date: string;
  description: string;
  holiday_type: "TRADING_HOLIDAY" | "SETTLEMENT_HOLIDAY" | "SPECIAL_TIMING" | string;
  closed_exchanges: string[];
  open_exchanges: UpstoxExchangeTiming[];
}

export interface UpstoxHolidayResponse {
  status: string;
  data?: UpstoxHolidayItem[];
}

const UPSTOX_HOLIDAY_BASE_URL = "https://api.upstox.com/v2/market/holidays";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface CacheEntry {
  isTradingDay: boolean;
  expiresAt: number;
}

const holidayCache = new Map<string, CacheEntry>();

/**
 * Parses Upstox holiday items for a specific date and determines if NSE is open for trading.
 */
export function evaluateUpstoxHolidayData(
  dateStr: string,
  data: UpstoxHolidayItem[],
  dayOfWeek: number, // 0 = Sun, 1 = Mon, ..., 6 = Sat
): boolean {
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  if (Array.isArray(data) && data.length > 0) {
    // 1. Check if NSE is explicitly open (e.g. special session / Muhurat trading / settlement holiday)
    const nseOpen = data.some(
      (item) =>
        Array.isArray(item.open_exchanges) &&
        item.open_exchanges.some((e) => e.exchange === "NSE"),
    );
    if (nseOpen) return true;

    // 2. Check if NSE is explicitly closed (e.g. full trading holiday)
    const nseClosed = data.some(
      (item) =>
        Array.isArray(item.closed_exchanges) &&
        item.closed_exchanges.includes("NSE"),
    );
    if (nseClosed) return false;
  }

  // 3. Default: weekdays are regular trading days, weekends are closed
  return !isWeekend;
}

/**
 * Checks whether the given date (YYYY-MM-DD) is an active trading session for the target market.
 * For Indian Equities ("india"), queries the Upstox Holidays API.
 */
export async function isTradingDay(
  dateStr: string,
  market = "india",
): Promise<boolean> {
  // US Equities fallback: standard Mon-Fri weekday check
  if (market !== "india" && market !== "in") {
    const parts = dateStr.split("-").map(Number);
    const d = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
    const day = d.getUTCDay();
    return day >= 1 && day <= 5;
  }

  const cached = holidayCache.get(dateStr);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.isTradingDay;
  }

  // Determine day of week in Indian standard time
  const [year, month, day] = dateStr.split("-").map(Number);
  const dateObj = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1));
  const dayOfWeek = dateObj.getUTCDay();

  try {
    const url = `${UPSTOX_HOLIDAY_BASE_URL}/${encodeURIComponent(dateStr)}`;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (resp.ok) {
      const json = (await resp.json()) as UpstoxHolidayResponse;
      const items = Array.isArray(json.data) ? json.data : [];
      const result = evaluateUpstoxHolidayData(dateStr, items, dayOfWeek);
      holidayCache.set(dateStr, { isTradingDay: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    }
  } catch (err) {
    console.warn(`[market-holiday-client] Failed to fetch Upstox holidays for ${dateStr}:`, err);
  }

  // Fallback if API is unreachable: standard Mon-Fri weekday
  const fallback = dayOfWeek >= 1 && dayOfWeek <= 5;
  holidayCache.set(dateStr, { isTradingDay: fallback, expiresAt: Date.now() + 60_000 }); // Retry in 1m on error
  return fallback;
}
