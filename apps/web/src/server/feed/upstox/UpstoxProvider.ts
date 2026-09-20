/**
 * UpstoxProvider — fetches historical & intraday candles from Upstox REST API v3.
 * Returns compact bar tuples: [time, open, high, low, close, volume].
 * Instrument key resolution is private to this provider.
 * Zero non-null assertions (!).
 */
import type {
  BackendSymbolItem,
  CompactBar,
  FetchBarsParams,
  MarketDataProvider,
} from "../../shared/market-data-provider";

const UPSTOX_API_BASE = "https://api.upstox.com/v3";

const KNOWN_UPSTOX_INDICES: Record<string, string> = {
  "NSE:NIFTY": "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY": "NSE_INDEX|Nifty Bank",
  "NSE:FINNIFTY": "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY": "NSE_INDEX|NIFTY MID SELECT",
  "BSE:SENSEX": "BSE_INDEX|SENSEX",
  "BSE:BANKEX": "BSE_INDEX|BANKEX",
};

export function normalizeUpstoxCandleTime(
  rawTime: string,
  isDailyOrAbove: boolean,
): number {
  if (isDailyOrAbove) {
    const datePart = rawTime.slice(0, 10);
    const [year, month, day] = datePart.split("-").map(Number);
    if (!year || !month || !day) return Date.parse(rawTime);
    return Date.UTC(year, month - 1, day);
  }
  return Date.parse(rawTime);
}

function parseResolution(resolution: string): {
  unit: string;
  interval: number;
  isDailyOrAbove: boolean;
} {
  const resUpper = resolution.toUpperCase().trim();
  if (resUpper === "D" || resUpper === "1D") {
    return { unit: "days", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "W" || resUpper === "1W") {
    return { unit: "weeks", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "M" || resUpper === "1M") {
    return { unit: "months", interval: 1, isDailyOrAbove: true };
  }
  let num = parseInt(resolution, 10);
  if (isNaN(num) || num <= 0) num = 1;
  return { unit: "minutes", interval: num, isDailyOrAbove: false };
}

function toDateString(toSec: number): string {
  // Indian market sessions are anchored in Asia/Kolkata
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(toSec * 1000),
  );
}

export class UpstoxProvider implements MarketDataProvider {
  readonly id = "upstox";

  resolveInstrumentKey(symbol: string, symbolItem?: BackendSymbolItem): string {
    if (symbolItem) {
      if (!symbolItem.exch) {
        throw new Error(
          `Symbol "${symbolItem.s || symbol}" is missing required exchange property`,
        );
      }
      const exch = symbolItem.exch.toUpperCase();

      if (symbolItem.type === "index") {
        const known = KNOWN_UPSTOX_INDICES[symbolItem.s];
        if (known) return known;
        if (symbolItem.providers?.upstox) return symbolItem.providers.upstox;
        return `${exch}_INDEX|${symbolItem.n}`;
      }

      if (symbolItem.isin) {
        return `${exch}_EQ|${symbolItem.isin}`;
      }

      if (symbolItem.providers?.upstox) {
        return symbolItem.providers.upstox;
      }

      return `${exch}_EQ|${symbolItem.n}`;
    }

    // Direct symbol resolution without catalog item
    const known = KNOWN_UPSTOX_INDICES[symbol];
    if (known) return known;

    if (!symbol.includes(":")) {
      throw new Error(
        `Invalid symbol format: "${symbol}". Expected "EXCHANGE:TICKER" (e.g. "NSE:INFY")`,
      );
    }

    const parts = symbol.split(":");
    const rawExch = parts[0]?.trim();
    const ticker = parts[1]?.trim();

    if (!rawExch || !ticker) {
      throw new Error(
        `Invalid symbol format: "${symbol}". Both exchange and ticker must be non-empty`,
      );
    }

    const exch = rawExch.toUpperCase();
    return `${exch}_EQ|${ticker}`;
  }

  async fetchBars(
    params: FetchBarsParams,
    symbolItem?: BackendSymbolItem,
  ): Promise<CompactBar[]> {
    const instrumentKey = this.resolveInstrumentKey(params.symbol, symbolItem);

    const { unit, interval, isDailyOrAbove } = parseResolution(params.tf);
    const toDate = toDateString(params.toSec);
    const todayIst = toDateString(Date.now() / 1000);
    const isRequestingToday = toDate >= todayIst;

    // 1. Fetch completed historical candles up to toDate
    const histUrl = `${UPSTOX_API_BASE}/historical-candle/${encodeURIComponent(
      instrumentKey,
    )}/${unit}/${interval}/${toDate}`;

    const resp = await fetch(histUrl, {
      headers: { Accept: "application/json" },
    });

    let bars: CompactBar[] = [];
    if (resp.ok) {
      const json = (await resp.json()) as any;
      const rawCandles = json?.data?.candles;
      if (Array.isArray(rawCandles)) {
        bars = this.parseCandles(rawCandles, isDailyOrAbove);
      }
    }

    // 2. Only fetch intraday endpoint for minute-based intraday resolutions, never for daily/weekly/monthly
    if (isRequestingToday && !isDailyOrAbove) {
      const intradayUrl = `${UPSTOX_API_BASE}/historical-candle/intraday/${encodeURIComponent(
        instrumentKey,
      )}/${unit}/${interval}`;

      const intraResp = await fetch(intradayUrl, {
        headers: { Accept: "application/json" },
      });

      if (intraResp.ok) {
        const intraJson = (await intraResp.json()) as any;
        const intraCandles = intraJson?.data?.candles;
        if (Array.isArray(intraCandles) && intraCandles.length > 0) {
          const intraBars = this.parseCandles(intraCandles, isDailyOrAbove);
          const barMap = new Map<number, CompactBar>();
          for (const b of bars) barMap.set(b[0], b);
          for (const b of intraBars) barMap.set(b[0], b);
          bars = Array.from(barMap.values()).sort((a, b) => a[0] - b[0]);
        }
      }
    }

    return bars;
  }

  private parseCandles(rawCandles: unknown[], isDailyOrAbove: boolean): CompactBar[] {
    const out: CompactBar[] = [];
    for (const c of rawCandles) {
      if (!Array.isArray(c) || c.length < 6) continue;
      const time = normalizeUpstoxCandleTime(String(c[0]), isDailyOrAbove);
      if (isNaN(time)) continue;

      out.push([
        time,
        Number(c[1]),
        Number(c[2]),
        Number(c[3]),
        Number(c[4]),
        Number(c[5]) || 0,
      ]);
    }
    // Upstox returns newest-first; sort ascending by time
    return out.sort((a, b) => a[0] - b[0]);
  }
}
