/**
 * Upstox Instrument Mapper & Discovery Service.
 * Resolves symbols to Upstox instrument keys (<EXCH>_EQ|<ISIN>) and curated index keys.
 * Zero non-null assertions (!).
 */

export const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export const CURATED_INDEX_KEYS: Record<string, string> = {
  "NSE:NIFTY": "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY": "NSE_INDEX|Nifty Bank",
  "BSE:SENSEX": "BSE_INDEX|SENSEX",
  "NSE:FINNIFTY": "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY": "NSE_INDEX|NIFTY MID SELECT",
};

export interface InstrumentMappingFile {
  market: string;
  updatedAt: number;
  count: number;
  instruments: Record<string, string>; // symbol -> instrumentKey
}

/**
 * Formats a valid Upstox equity instrument key: <EXCH>_EQ|<ISIN>
 * Returns null if the ISIN does not match standard 12-char international regex.
 */
export function formatInstrumentKey(symbol: string, isin?: string): string | null {
  if (!isin || typeof isin !== "string") return null;
  const cleanIsin = isin.trim().toUpperCase();
  if (!ISIN_REGEX.test(cleanIsin)) return null;

  const prefix = symbol.split(":")[0]?.trim().toUpperCase() || "NSE";
  return `${prefix}_EQ|${cleanIsin}`;
}

/**
 * Builds a clean dictionary mapping symbol -> instrumentKey.
 * Only includes symbols with valid ISINs and curated index keys.
 */
export function buildInstrumentMapping(
  stocks: ReadonlyArray<{ s: string; isin?: string }>,
): Record<string, string> {
  const instruments: Record<string, string> = {};

  // Add curated index keys first
  for (const [sym, key] of Object.entries(CURATED_INDEX_KEYS)) {
    instruments[sym] = key;
  }

  // Add equities
  for (const stock of stocks) {
    if (!stock.s) continue;
    const key = formatInstrumentKey(stock.s, stock.isin);
    if (key) {
      instruments[stock.s] = key;
    }
  }

  return instruments;
}

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
  Origin: "https://www.tradingview.com",
  Referer: "https://www.tradingview.com/",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

/**
 * Fetches the stock universe with ISINs from TradingView India screener once during bootstrap.
 */
export async function harvestTvInstruments(
  market = "india",
  exchanges: string[] = market === "india" ? ["NSE"] : [],
): Promise<Record<string, string>> {
  const SCAN_PAGE_SIZE = 1000;
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  const rawStocks: Array<{ s: string; isin?: string }> = [];

  const filter: Array<{ left: string; operation: string; right: unknown }> = [
    { left: "is_primary", operation: "equal", right: true },
    { left: "type", operation: "equal", right: "stock" },
    { left: "typespecs", operation: "has_none_of", right: ["pref"] },
  ];

  if (exchanges.length > 0) {
    filter.push({
      left: "exchange",
      operation: "in_range",
      right: exchanges,
    });
  }

  const columns = ["name", "isin"];

  while (offset < total) {
    const body = {
      filter,
      columns,
      sort: { sortBy: "market_cap_basic", sortOrder: "desc" },
      range: [offset, offset + SCAN_PAGE_SIZE],
      markets: [market],
    };

    const resp = await fetch(`https://scanner.tradingview.com/${market}/scan`, {
      method: "POST",
      headers: DEFAULT_HEADERS,
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      throw new Error(`[upstox-instrument-mapper] TV Scan HTTP ${resp.status}: ${await resp.text()}`);
    }

    const data = (await resp.json()) as {
      totalCount: number;
      data: Array<{ s: string; d: (string | null)[] }>;
    };

    total = data.totalCount;
    for (const row of data.data) {
      if (!row.s || !Array.isArray(row.d)) continue;
      const rawIsin = typeof row.d[1] === "string" ? row.d[1] : undefined;
      rawStocks.push({ s: row.s, isin: rawIsin });
    }

    offset += SCAN_PAGE_SIZE;
    if (data.data.length < SCAN_PAGE_SIZE) {
      break;
    }
  }

  return buildInstrumentMapping(rawStocks);
}

/**
 * Loads instruments mapping from R2 (e.g. scanner/india/instruments.json).
 */
export async function loadInstrumentsFromR2(
  bucket: R2Bucket | undefined,
  market: string,
): Promise<Record<string, string> | null> {
  if (!bucket) return null;
  try {
    const obj = await bucket.get(`scanner/${market}/instruments.json`);
    if (!obj) return null;
    const json = (await obj.json()) as InstrumentMappingFile | Record<string, string>;
    if ("instruments" in json && typeof json.instruments === "object") {
      return json.instruments;
    }
    return json as Record<string, string>;
  } catch (err) {
    console.warn(`[upstox-instrument-mapper] Failed to load instruments from R2:`, err);
    return null;
  }
}

/**
 * Saves instruments mapping to R2 (e.g. scanner/india/instruments.json).
 */
export async function saveInstrumentsToR2(
  bucket: R2Bucket | undefined,
  market: string,
  instruments: Record<string, string>,
): Promise<void> {
  if (!bucket) return;
  const count = Object.keys(instruments).length;
  const payload: InstrumentMappingFile = {
    market,
    updatedAt: Date.now(),
    count,
    instruments,
  };

  await bucket.put(`scanner/${market}/instruments.json`, JSON.stringify(payload), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: {
      market,
      count: String(count),
      updatedAt: String(Date.now()),
    },
  });
  console.log(`[upstox-instrument-mapper] Saved ${count} instruments to R2 for market:${market}`);
}
