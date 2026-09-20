/**
 * Map a TradingView symbol + cached metadata to an Upstox V3 instrument
 * key. Ports `UpstoxClient.get_candle_feed_token` from
 * terminal-data/src/terminal/candles/upstox.py.
 *
 * Format (string passed to both REST candle endpoints and the WS feed):
 *   stocks  → "<EXCH>_EQ|<ISIN>"          e.g. "NSE_EQ|INE002A01018"
 *   indices → "<EXCH>_INDEX|<NAME>"       e.g. "NSE_INDEX|Nifty 50"
 *
 * Returns `null` for symbols Upstox cannot serve — non-NSE/BSE
 * exchanges, or stocks without an ISIN. The chart widget treats `null`
 * as "Upstox can't draw this symbol; show the placeholder".
 */

export interface InstrumentKeyInput {
  /** TradingView symbol, e.g. `NSE:RELIANCE`. */
  symbol: string;
  /** TradingView `type` field — `"stock"`, `"fund"`, `"index"`, … */
  type?: string | null;
  /** Bare ticker after the colon, e.g. `RELIANCE` (or the index name). */
  ticker?: string | null;
  /** ISIN from the worker's scan response. */
  isin?: string | null;
}

export const INDIAN_INDEX_MAP: Record<string, string> = {
  // NSE standard indices
  "NSE:NIFTY": "NSE_INDEX|Nifty 50",
  "NSE:NIFTY50": "NSE_INDEX|Nifty 50",
  "NSE:NIFTY 50": "NSE_INDEX|Nifty 50",
  "NSE:CNXNIFTY": "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY": "NSE_INDEX|Nifty Bank",
  "NSE:NIFTYBANK": "NSE_INDEX|Nifty Bank",
  "NSE:NIFTY BANK": "NSE_INDEX|Nifty Bank",
  "NSE:FINNIFTY": "NSE_INDEX|Nifty Fin Service",
  "NSE:NIFTYFIN": "NSE_INDEX|Nifty Fin Service",
  "NSE:NIFTY FIN SERVICE": "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY": "NSE_INDEX|NIFTY MID SELECT",
  "NSE:NIFTYMID50": "NSE_INDEX|NIFTY MID SELECT",
  "NSE:NIFTY MID SELECT": "NSE_INDEX|NIFTY MID SELECT",
  "NSE:NIFTYNEXT50": "NSE_INDEX|NIFTY NEXT 50",
  "NSE:NIFTY NEXT 50": "NSE_INDEX|NIFTY NEXT 50",
  "NSE:NIFTY 100": "NSE_INDEX|Nifty 100",
  "NSE:NIFTY100": "NSE_INDEX|Nifty 100",
  "NSE:NIFTY 200": "NSE_INDEX|Nifty 200",
  "NSE:NIFTY200": "NSE_INDEX|Nifty 200",
  "NSE:NIFTY 500": "NSE_INDEX|Nifty 500",
  "NSE:NIFTY500": "NSE_INDEX|Nifty 500",
  "NSE:NIFTY IT": "NSE_INDEX|Nifty IT",
  "NSE:NIFTYIT": "NSE_INDEX|Nifty IT",
  "NSE:CNXIT": "NSE_INDEX|Nifty IT",
  "NSE:NIFTY AUTO": "NSE_INDEX|Nifty Auto",
  "NSE:NIFTYAUTO": "NSE_INDEX|Nifty Auto",
  "NSE:NIFTY PHARMA": "NSE_INDEX|Nifty Pharma",
  "NSE:NIFTYPHARMA": "NSE_INDEX|Nifty Pharma",
  "NSE:NIFTY FMCG": "NSE_INDEX|Nifty FMCG",
  "NSE:NIFTYFMCG": "NSE_INDEX|Nifty FMCG",
  "NSE:NIFTY METAL": "NSE_INDEX|Nifty Metal",
  "NSE:NIFTYMETAL": "NSE_INDEX|Nifty Metal",
  "NSE:INDIAVIX": "NSE_INDEX|India VIX",
  "NSE:INDIA VIX": "NSE_INDEX|India VIX",

  // BSE standard indices
  "BSE:SENSEX": "BSE_INDEX|SENSEX",
  "BSE:BANKEX": "BSE_INDEX|BANKEX",
  "BSE:BSE100": "BSE_INDEX|BSE 100",
  "BSE:BSE500": "BSE_INDEX|BSE 500",
};

export function toUpstoxInstrumentKey(
  input: InstrumentKeyInput,
): string | null {
  const { symbol } = input;
  const upperSym = symbol.toUpperCase().trim();
  const directIndex = INDIAN_INDEX_MAP[upperSym];
  if (directIndex !== undefined) return directIndex;

  const colon = upperSym.indexOf(":");
  if (colon === -1) return null;
  const exchangeRaw = upperSym.slice(0, colon);
  // Normalize "NSE_EQ" / "BSE_INDEX" → "NSE" / "BSE".
  const exchange = exchangeRaw.split("_")[0]!;
  if (exchange !== "NSE" && exchange !== "BSE") return null;

  const ticker =
    input.ticker !== undefined && input.ticker !== null && input.ticker !== ""
      ? input.ticker.toUpperCase().trim()
      : upperSym.slice(colon + 1);

  const prefixedIndex = INDIAN_INDEX_MAP[`${exchange}:${ticker}`];
  if (prefixedIndex !== undefined) return prefixedIndex;

  if (input.type === "index") {
    return `${exchange}_INDEX|${input.ticker || ticker}`;
  }

  if (
    input.isin !== undefined &&
    input.isin !== null &&
    input.isin.length > 0
  ) {
    return `${exchange}_EQ|${input.isin.trim().toUpperCase()}`;
  }

  return null;
}
