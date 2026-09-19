/**
 * TradingView Scanner Ingestion Service.
 *
 * Scans India (NSE, BSE) and America (NASDAQ, NYSE, AMEX) universes,
 * extracts ISINs, tickers, logos, and types, merges curated indices,
 * and formats both client catalog and compact DO lookup tables.
 */

import type { BackendSymbolItem } from "../providers/market-data-provider";

export interface CompactSymbolLookup {
  s: string;
  exch: string;
  type: string;
  isin?: string;
  n?: string;
  providers?: Record<string, string>;
}

export interface SymbolsCatalogBackend {
  exchanges: Record<string, { name: string; timezone: string; currency: string }>;
  symbols: BackendSymbolItem[];
}

export interface SymbolsCatalogClient {
  exchanges: Record<string, { name: string; timezone: string; currency: string }>;
  symbols: Omit<BackendSymbolItem, "providers">[];
}

const EXCHANGES_CONFIG: Record<
  string,
  { name: string; timezone: string; currency: string }
> = {
  NSE: {
    name: "National Stock Exchange of India",
    timezone: "Asia/Kolkata",
    currency: "INR",
  },
  BSE: {
    name: "Bombay Stock Exchange",
    timezone: "Asia/Kolkata",
    currency: "INR",
  },
  NASDAQ: {
    name: "NASDAQ",
    timezone: "America/New_York",
    currency: "USD",
  },
  NYSE: {
    name: "New York Stock Exchange",
    timezone: "America/New_York",
    currency: "USD",
  },
  AMEX: {
    name: "American Stock Exchange",
    timezone: "America/New_York",
    currency: "USD",
  },
};

const CURATED_INDICES: BackendSymbolItem[] = [
  {
    s: "NSE:NIFTY",
    n: "NIFTY 50",
    d: "Nifty 50 Index",
    type: "index",
    exch: "NSE",
    logoid: "indices/nifty-50",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "NSE_INDEX|Nifty 50",
    },
  },
  {
    s: "NSE:BANKNIFTY",
    n: "BANK NIFTY",
    d: "Nifty Bank Index",
    type: "index",
    exch: "NSE",
    logoid: "indices/nifty-50",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "NSE_INDEX|Nifty Bank",
    },
  },
  {
    s: "BSE:SENSEX",
    n: "SENSEX",
    d: "BSE SENSEX Index",
    type: "index",
    exch: "BSE",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "BSE_INDEX|SENSEX",
    },
  },
  {
    s: "NSE:FINNIFTY",
    n: "FIN NIFTY",
    d: "Nifty Financial Services Index",
    type: "index",
    exch: "NSE",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "NSE_INDEX|Nifty Fin Service",
    },
  },
  {
    s: "NSE:MIDCPNIFTY",
    n: "MIDCPNIFTY",
    d: "NIFTY Midcap Select Index",
    type: "index",
    exch: "NSE",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "NSE_INDEX|NIFTY MID SELECT",
    },
  },
  {
    s: "NSE:CNXIT",
    n: "NIFTY IT",
    d: "Nifty IT Index",
    type: "index",
    exch: "NSE",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "NSE_INDEX|Nifty IT",
    },
  },
  {
    s: "BSE:BANKEX",
    n: "BANKEX",
    d: "BSE BANKEX Index",
    type: "index",
    exch: "BSE",
    session: "0915-1530",
    pricescale: 100,
    minmov: 5,
    providers: {
      upstox: "BSE_INDEX|BANKEX",
    },
  },
  {
    s: "SP:SPX",
    n: "S&P 500",
    d: "S&P 500 Index",
    type: "index",
    exch: "NASDAQ",
    session: "0930-1600",
    pricescale: 100,
    minmov: 1,
  },
  {
    s: "NASDAQ:NDX",
    n: "NASDAQ 100",
    d: "Nasdaq 100 Index",
    type: "index",
    exch: "NASDAQ",
    session: "0930-1600",
    pricescale: 100,
    minmov: 1,
  },
  {
    s: "DJ:DJI",
    n: "DOW JONES",
    d: "Dow Jones Industrial Average",
    type: "index",
    exch: "NYSE",
    session: "0930-1600",
    pricescale: 100,
    minmov: 1,
  },
];

const SCAN_PAGE_SIZE = 5000;

interface ScannerResponse {
  totalCount: number;
  data: Array<{
    s: string;
    d: (string | number | null | string[])[];
  }>;
}

async function fetchScannerScope(
  market: "india" | "america",
  exchanges?: string[],
): Promise<BackendSymbolItem[]> {
  const filter: Array<{ left: string; operation: string; right: unknown }> = [
    { left: "is_primary", operation: "equal", right: true },
  ];
  if (exchanges && exchanges.length > 0) {
    filter.push({
      left: "exchange",
      operation: "in_range",
      right: exchanges,
    });
  }

  const columns = [
    "name",             // 0
    "description",      // 1
    "logoid",           // 2
    "type",             // 3
    "typespecs",        // 4
    "close",            // 5
    "volume",           // 6
    "market_cap_basic", // 7
    "isin",             // 8
    "exchange",         // 9
  ];

  const results: BackendSymbolItem[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;

  while (offset < total) {
    const body = {
      filter,
      columns,
      sort: { sortBy: "market_cap_basic", sortOrder: "desc" },
      range: [offset, offset + SCAN_PAGE_SIZE],
    };

    const resp = await fetch(`https://scanner.tradingview.com/${market}/scan`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Origin: "https://www.tradingview.com",
        Referer: "https://www.tradingview.com/",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      throw new Error(`Scanner ${market} HTTP ${resp.status}: ${await resp.text()}`);
    }

    const data = (await resp.json()) as ScannerResponse;
    total = data.totalCount;

    for (const row of data.data) {
      if (!row.s || !Array.isArray(row.d)) continue;

      const rawTicker = typeof row.d[0] === "string" ? row.d[0] : "";
      const rawDesc = typeof row.d[1] === "string" ? row.d[1] : "";
      const rawLogo = typeof row.d[2] === "string" ? row.d[2] : undefined;
      const rawType = typeof row.d[3] === "string" ? row.d[3] : "stock";
      const rawIsin = typeof row.d[8] === "string" ? row.d[8] : undefined;
      const rawExch = typeof row.d[9] === "string" ? row.d[9] : row.s.split(":")[0];

      const exchUpper = (rawExch || "").toUpperCase().trim();
      const isIndiaExch = exchUpper === "NSE" || exchUpper === "BSE";

      const item: BackendSymbolItem = {
        s: row.s,
        n: rawTicker || row.s.split(":")[1] || row.s,
        d: rawDesc || rawTicker || row.s,
        type: rawType || "stock",
        exch: exchUpper,
        logoid: rawLogo,
        isin: rawIsin,
        session: isIndiaExch ? "0915-1530" : "0930-1600",
        pricescale: 100,
        minmov: isIndiaExch ? 5 : 1,
        // providers intentionally omitted: UpstoxProvider resolves NSE_EQ|<isin>
        // and BSE_EQ|<isin> from the isin field alone at fetch-time.
      };

      results.push(item);
    }

    offset += SCAN_PAGE_SIZE;
    if (data.data.length < SCAN_PAGE_SIZE) {
      break;
    }
  }

  return results;
}

export async function harvestAllSymbols(): Promise<{
  backendCatalog: SymbolsCatalogBackend;
  clientCatalog: SymbolsCatalogClient;
  compactLookup: CompactSymbolLookup[];
}> {
  // 1. Fetch India (NSE, BSE)
  const indiaSymbols = await fetchScannerScope("india", ["NSE", "BSE"]);

  // 2. Fetch America (NASDAQ, NYSE, AMEX)
  const americaSymbols = await fetchScannerScope("america", ["NASDAQ", "NYSE", "AMEX"]);

  // 3. Deduplicate and merge with curated indices
  const symbolMap = new Map<string, BackendSymbolItem>();

  // Add curated indices first
  for (const idx of CURATED_INDICES) {
    symbolMap.set(idx.s, idx);
  }

  // Add India equities
  for (const item of indiaSymbols) {
    if (!symbolMap.has(item.s)) {
      symbolMap.set(item.s, item);
    }
  }

  // Add America equities
  for (const item of americaSymbols) {
    if (!symbolMap.has(item.s)) {
      symbolMap.set(item.s, item);
    }
  }

  const allSymbols = Array.from(symbolMap.values());

  // 4. Construct Backend Catalog
  const backendCatalog: SymbolsCatalogBackend = {
    exchanges: EXCHANGES_CONFIG,
    symbols: allSymbols,
  };

  // 5. Construct Client Catalog (stripping providers for opacity)
  const clientCatalog: SymbolsCatalogClient = {
    exchanges: EXCHANGES_CONFIG,
    symbols: allSymbols.map((item) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { providers, ...clientFields } = item;
      return clientFields;
    }),
  };

  // 6. Construct Compact Lookup (for Durable Object in-memory fast routing)
  const compactLookup: CompactSymbolLookup[] = allSymbols.map((item) => {
    const compact: CompactSymbolLookup = {
      s: item.s,
      exch: item.exch,
      type: item.type,
      n: item.n,
    };
    if (item.isin) compact.isin = item.isin;
    if (item.providers) compact.providers = item.providers;
    return compact;
  });

  return { backendCatalog, clientCatalog, compactLookup };
}
