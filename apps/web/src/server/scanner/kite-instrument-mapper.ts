/**
 * Kite Instrument Mapper & Symbol Discovery Service.
 * Resolves TradingView symbols to Kite composite external symbol strings:
 * "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>" from https://api.kite.trade/instruments.
 * Zero non-null assertions (!).
 */

export const KITE_INSTRUMENTS_URL = "https://api.kite.trade/instruments";

export const CURATED_KITE_INDEX_SYMBOLS: Record<string, string> = {
  "NSE:NIFTY": "NSE:NIFTY 50:256265",
  "NSE:BANKNIFTY": "NSE:NIFTY BANK:260105",
  "BSE:SENSEX": "BSE:SENSEX:265",
  "NSE:FINNIFTY": "NSE:NIFTY FIN SERVICE:257801",
  "NSE:MIDCPNIFTY": "NSE:NIFTY MID SELECT:288009",
  "NSE:CNXIT": "NSE:NIFTY IT:259849",
  "BSE:BANKEX": "BSE:BANKEX:274441",
};

// Backwards-compatible export
export const CURATED_KITE_INDEX_TOKENS = CURATED_KITE_INDEX_SYMBOLS;

const SERIES_SUFFIXES: readonly string[] = [
  "-BE",
  "-BZ",
  "-SM",
  "-ST",
  "-IV",
  "-RR",
] as const;

/**
 * Parses Kite instruments CSV text into a lookup Map of:
 * exchange:tradingsymbol -> "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>"
 * Handles NSE/BSE equities (instrument_type === 'EQ') and index segments (segment === 'INDICES').
 */
export function parseKiteCsv(csv: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!csv || typeof csv !== "string") return map;

  const lines = csv.split(/\r?\n/);
  // Header: instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    const parts = line.split(",");
    if (parts.length < 12) continue;

    const rawToken = parts[0]?.trim();
    const rawTradingsymbol = parts[2]?.trim();
    const rawInstrumentType = parts[9]?.trim();
    const rawSegment = parts[10]?.trim();
    const rawExchange = parts[11]?.trim();

    if (!rawToken || !rawTradingsymbol || !rawExchange) continue;

    const exchUpper = rawExchange.toUpperCase();
    if (exchUpper !== "NSE" && exchUpper !== "BSE") continue;

    // We only care about equities and indices for TradingView symbol matching
    const isEquity = rawInstrumentType === "EQ";
    const isIndex = rawSegment === "INDICES";

    if (isEquity || isIndex) {
      // Store full "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>" as value
      const compositeValue = `${exchUpper}:${rawTradingsymbol}:${rawToken}`;
      map.set(`${exchUpper}:${rawTradingsymbol.toUpperCase()}`, compositeValue);
    }
  }

  return map;
}

/**
 * Downloads and parses Kite instruments master list from https://api.kite.trade/instruments.
 */
export async function fetchKiteInstrumentsMap(
  url = KITE_INSTRUMENTS_URL,
): Promise<Map<string, string>> {
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "text/csv",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
    });

    if (!resp.ok) {
      console.warn(
        `[kite-instrument-mapper] HTTP ${resp.status} fetching Kite instruments from ${url}`,
      );
      return new Map();
    }

    const csvText = await resp.text();
    return parseKiteCsv(csvText);
  } catch (err) {
    console.warn(
      `[kite-instrument-mapper] Failed to fetch Kite instruments:`,
      err instanceof Error ? err.message : String(err),
    );
    return new Map();
  }
}

/**
 * Resolves a TradingView symbol (e.g. "NSE:RELIANCE", "NSE:BAJAJ_AUTO", "NSE:NIFTY")
 * to its corresponding Kite composite symbol string: "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>".
 *
 * Normalizes differences between TradingView and Kite naming conventions:
 * 1. Pre-configured curated index symbols (e.g. "NSE:NIFTY" -> "NSE:NIFTY 50:256265").
 * 2. Exact match on "${exch}:${ticker}".
 * 3. Underscore to hyphen conversion (e.g. "BAJAJ_AUTO" -> "NSE:BAJAJ-AUTO:4267265").
 * 4. Underscore to ampersand conversion (e.g. "M_M" -> "NSE:M&M:519937").
 * 5. Dot to hyphen conversion (e.g. "EMBASSY.RR" -> "NSE:EMBASSY-RR:3845889").
 * 6. NSE Trade-for-trade / SME / InvIT series suffixes ("-BE", "-BZ", "-SM", "-ST", "-IV", "-RR").
 */
export function resolveKiteSymbol(
  sym: string,
  exch: string,
  ticker: string,
  kiteMap: Map<string, string>,
): string | undefined {
  const cleanSym = sym.toUpperCase().trim();
  const cleanExch = exch.toUpperCase().trim();
  const cleanTicker = ticker.toUpperCase().trim();

  // 1. Check curated index symbols first
  const curatedIndexSymbol = CURATED_KITE_INDEX_SYMBOLS[cleanSym];
  if (curatedIndexSymbol !== undefined) {
    return curatedIndexSymbol;
  }

  if (kiteMap.size === 0) {
    return undefined;
  }

  // 2. Direct exact match
  const direct = kiteMap.get(cleanSym);
  if (direct !== undefined) {
    return direct;
  }

  // 3. Underscore / dot / ampersand normalizations
  if (cleanTicker.includes("_")) {
    const withHyphen = `${cleanExch}:${cleanTicker.replace(/_/g, "-")}`;
    const symbolHyphen = kiteMap.get(withHyphen);
    if (symbolHyphen !== undefined) return symbolHyphen;

    const withAmp = `${cleanExch}:${cleanTicker.replace(/_/g, "&")}`;
    const symbolAmp = kiteMap.get(withAmp);
    if (symbolAmp !== undefined) return symbolAmp;
  }

  if (cleanTicker.includes(".")) {
    const withHyphen = `${cleanExch}:${cleanTicker.replace(/\./g, "-")}`;
    const symbolDot = kiteMap.get(withHyphen);
    if (symbolDot !== undefined) return symbolDot;
  }

  // 4. Series suffixes (e.g. STLTECH-BE, HFCL-BE, XYZ-SM)
  for (const suffix of SERIES_SUFFIXES) {
    const withSuffix = `${cleanExch}:${cleanTicker}${suffix}`;
    const symbolSuffix = kiteMap.get(withSuffix);
    if (symbolSuffix !== undefined) return symbolSuffix;

    if (cleanTicker.includes("_")) {
      const normWithSuffix = `${cleanExch}:${cleanTicker.replace(/_/g, "-")}${suffix}`;
      const symbolNormSuffix = kiteMap.get(normWithSuffix);
      if (symbolNormSuffix !== undefined) return symbolNormSuffix;
    }
  }

  return undefined;
}

// Backwards-compatible alias
export const resolveKiteToken = resolveKiteSymbol;
