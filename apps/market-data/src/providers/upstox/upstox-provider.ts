import type {
  BackendSymbolItem,
  MarketDataProvider,
  RawBar,
} from "../market-data-provider";

const UPSTOX_API_BASE = "https://api.upstox.com/v3";

const KNOWN_UPSTOX_INDICES: Record<string, string> = {
  "NSE:NIFTY": "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY": "NSE_INDEX|Nifty Bank",
  "NSE:FINNIFTY": "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY": "NSE_INDEX|NIFTY MID SELECT",
  "BSE:SENSEX": "BSE_INDEX|SENSEX",
  "BSE:BANKEX": "BSE_INDEX|BANKEX",
};

/**
 * Normalizes Upstox candle timestamp into UTC milliseconds.
 * - Daily/weekly/monthly bars are anchored to 00:00:00 UTC of that date (TradingView spec).
 * - Intraday minute bars parse the full ISO string (e.g. "2024-03-01T09:15:00+05:30") to UTC ms.
 */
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

export class UpstoxProvider implements MarketDataProvider {
  readonly id = "upstox";

  supportsExchange(exchange: string): boolean {
    const exch = (exchange || "").toUpperCase();
    return exch === "NSE" || exch === "BSE";
  }

  resolveInstrumentKey(symbol: BackendSymbolItem): string | null {
    const exch = symbol.exch.toUpperCase();

    // 1. Indices
    if (symbol.type === "index") {
      const known = KNOWN_UPSTOX_INDICES[symbol.s];
      if (known) return known;
      if (symbol.providers?.upstox) return symbol.providers.upstox;
      return `${exch}_INDEX|${symbol.n}`;
    }

    // 2. Equities / Stocks
    if (symbol.isin) {
      return `${exch}_EQ|${symbol.isin}`;
    }

    if (symbol.providers?.upstox) {
      return symbol.providers.upstox;
    }

    return `${exch}_EQ|${symbol.n}`;
  }

  async fetchHistoricalCandles(
    instrumentKey: string,
    unit: string,
    interval: number,
    toDate: string,
    isDailyOrAbove: boolean,
    _countBack?: number,
    _firstDataRequest?: boolean,
  ): Promise<RawBar[]> {
    // When fromDate is omitted, Upstox automatically returns the maximum allowed record
    // window leading up to toDate (e.g. 1 full decade for days, 1 month for minutes).
    // Specifying an explicit fromDate that exceeds Upstox's limit causes UDAPI1148 "Invalid date range".
    const url = `${UPSTOX_API_BASE}/historical-candle/${encodeURIComponent(
      instrumentKey,
    )}/${unit}/${interval}/${toDate}`;

    const resp = await fetch(url, {
      headers: { Accept: "application/json" },
    });

    if (!resp.ok) {
      return [];
    }

    const json = (await resp.json()) as any;
    const rawCandles = json?.data?.candles;
    if (!Array.isArray(rawCandles)) {
      return [];
    }

    const out: RawBar[] = [];
    for (const c of rawCandles) {
      if (!Array.isArray(c) || c.length < 6) continue;
      const time = normalizeUpstoxCandleTime(String(c[0]), isDailyOrAbove);
      if (isNaN(time)) continue;

      out.push({
        time,
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        volume: Number(c[5]) || 0,
      });
    }

    return out;
  }

  async fetchIntradayCandles(
    instrumentKey: string,
    unit: string,
    interval: number,
    isDailyOrAbove: boolean,
  ): Promise<RawBar[]> {
    const url = `${UPSTOX_API_BASE}/historical-candle/intraday/${encodeURIComponent(
      instrumentKey,
    )}/${unit}/${interval}`;

    const resp = await fetch(url, {
      headers: { Accept: "application/json" },
    });

    if (!resp.ok) {
      return [];
    }

    const json = (await resp.json()) as any;
    const rawCandles = json?.data?.candles;
    if (!Array.isArray(rawCandles)) {
      return [];
    }

    const out: RawBar[] = [];
    for (const c of rawCandles) {
      if (!Array.isArray(c) || c.length < 6) continue;
      const time = normalizeUpstoxCandleTime(String(c[0]), isDailyOrAbove);
      if (isNaN(time)) continue;

      out.push({
        time,
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        volume: Number(c[5]) || 0,
      });
    }

    return out;
  }
}
