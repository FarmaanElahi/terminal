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

export function toUpstoxInstrumentKey(
  input: InstrumentKeyInput,
): string | null {
  const { symbol } = input;
  const colon = symbol.indexOf(":");
  if (colon === -1) return null;
  const exchangeRaw = symbol.slice(0, colon).toUpperCase();
  // Normalize "NSE_EQ" / "BSE_INDEX" → "NSE" / "BSE".
  const exchange = exchangeRaw.split("_")[0]!;
  if (exchange !== "NSE" && exchange !== "BSE") return null;

  const ticker =
    input.ticker !== undefined && input.ticker !== null && input.ticker !== ""
      ? input.ticker
      : symbol.slice(colon + 1);

  if (input.type === "index") {
    return `${exchange}_INDEX|${ticker}`;
  }

  if (
    input.isin !== undefined &&
    input.isin !== null &&
    input.isin.length > 0
  ) {
    return `${exchange}_EQ|${input.isin}`;
  }

  return null;
}
