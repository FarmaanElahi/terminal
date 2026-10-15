/**
 * UpstreamProviderRegistry — Manages and routes to heterogeneous market data providers.
 * Decouples ChartDO from specific brokers or asset classes (NSE, BSE, Crypto, Futures, etc.).
 * Zero non-null assertions (!).
 */

import type {
  AssetClass,
  ExchangeCalendarInfo,
  IUpstreamDataProvider,
  ParsedSymbol,
  SymbolDescriptor,
} from "./types.js";

const CRYPTO_EXCHANGES = new Set(["BINANCE", "CRYPTO", "COINBASE", "KRAKEN", "BYBIT"]);
const FUTURES_EXCHANGES = new Set(["NSE_FO", "MCX", "CME"]);
const INDEX_TICKERS = new Set(["NIFTY", "BANKNIFTY", "SENSEX", "FINNIFTY", "MIDCPNIFTY", "SPX", "NDX", "DJI"]);

/**
 * Parses any incoming ticker string into a normalized ParsedSymbol.
 * Examples:
 * - "NSE:RELIANCE"   -> { exchange: "NSE", ticker: "RELIANCE", raw: "NSE:RELIANCE", assetClass: "equity" }
 * - "NSE:NIFTY"      -> { exchange: "NSE", ticker: "NIFTY", raw: "NSE:NIFTY", assetClass: "index" }
 * - "BINANCE:BTCUSDT"-> { exchange: "BINANCE", ticker: "BTCUSDT", raw: "BINANCE:BTCUSDT", assetClass: "crypto" }
 * - "RELIANCE"       -> { exchange: "NSE", ticker: "RELIANCE", raw: "NSE:RELIANCE", assetClass: "equity" }
 */
export function parseTicker(rawTicker: string): ParsedSymbol {
  const clean = (rawTicker || "").trim();
  const colonIndex = clean.indexOf(":");

  let exchange: string;
  let ticker: string;

  if (colonIndex > 0) {
    exchange = clean.slice(0, colonIndex).toUpperCase();
    ticker = clean.slice(colonIndex + 1).toUpperCase();
  } else {
    // Default to NSE when no exchange prefix is provided
    exchange = "NSE";
    ticker = clean.toUpperCase();
  }

  const raw = `${exchange}:${ticker}`;

  // Infer asset class
  let assetClass: AssetClass = "equity";
  if (CRYPTO_EXCHANGES.has(exchange) || ticker.endsWith("USDT") || ticker.endsWith("BTC")) {
    assetClass = "crypto";
  } else if (FUTURES_EXCHANGES.has(exchange) || ticker.endsWith("FUT")) {
    assetClass = "futures";
  } else if (INDEX_TICKERS.has(ticker) || ticker.includes("INDEX")) {
    assetClass = "index";
  }

  return { exchange, ticker, raw, assetClass };
}

export class UpstreamProviderRegistry {
  private readonly providers = new Map<string, IUpstreamDataProvider>();
  private readonly exchangeMap = new Map<string, IUpstreamDataProvider>();

  /**
   * Register an upstream data provider.
   * Maps each of the provider's supported exchanges to the instance.
   */
  register(provider: IUpstreamDataProvider): void {
    this.providers.set(provider.id, provider);
    for (const exch of provider.supportedExchanges) {
      this.exchangeMap.set(exch.toUpperCase(), provider);
    }
  }

  /**
   * Unregister a provider by its id.
   */
  unregister(providerId: string): void {
    const provider = this.providers.get(providerId);
    if (!provider) return;

    this.providers.delete(providerId);
    for (const [exch, p] of this.exchangeMap.entries()) {
      if (p.id === providerId) {
        this.exchangeMap.delete(exch);
      }
    }
  }

  /**
   * Resolve which provider can handle the given symbol.
   * 1. Checks direct exchange mapping (e.g. "NSE" -> Upstox).
   * 2. Falls back to checking `provider.supports(symbol)` across all providers.
   */
  getProviderFor(symbol: ParsedSymbol): IUpstreamDataProvider | undefined {
    const directMatch = this.exchangeMap.get(symbol.exchange.toUpperCase());
    if (directMatch && directMatch.supports(symbol)) {
      return directMatch;
    }

    // Secondary scan in case of custom matching logic
    for (const provider of this.providers.values()) {
      if (provider.supports(symbol)) {
        return provider;
      }
    }

    return undefined;
  }

  /**
   * Aggregate symbol catalogs from all registered providers concurrently.
   * Returns a unified list of SymbolDescriptors with deduplication.
   */
  async getAllSymbols(): Promise<SymbolDescriptor[]> {
    const allProviders = Array.from(this.providers.values());
    const results = await Promise.allSettled(
      allProviders.map(async (p) => p.listSymbols()),
    );

    const merged = new Map<string, SymbolDescriptor>();

    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      if (res && res.status === "fulfilled" && Array.isArray(res.value)) {
        for (const item of res.value) {
          if (item?.ticker) {
            merged.set(item.ticker, item);
          }
        }
      } else if (res && res.status === "rejected") {
        const p = allProviders[i];
        console.warn(`[UpstreamProviderRegistry] Provider ${p?.id} listSymbols failed:`, res.reason);
      }
    }

    return Array.from(merged.values());
  }

  /**
   * Aggregate calendar and trading session info across all registered providers concurrently.
   * Merges into a single list covering all exchanges.
   */
  async getAllCalendars(range?: { from?: number; to?: number }): Promise<ExchangeCalendarInfo[]> {
    const allProviders = Array.from(this.providers.values());
    const results = await Promise.allSettled(
      allProviders.map(async (p) => p.getCalendar(range)),
    );

    const merged = new Map<string, ExchangeCalendarInfo>();

    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      if (res && res.status === "fulfilled" && Array.isArray(res.value)) {
        for (const item of res.value) {
          if (item?.exchange) {
            merged.set(item.exchange.toUpperCase(), item);
          }
        }
      } else if (res && res.status === "rejected") {
        const p = allProviders[i];
        console.warn(`[UpstreamProviderRegistry] Provider ${p?.id} getCalendar failed:`, res.reason);
      }
    }

    return Array.from(merged.values());
  }

  /**
   * Clean up and dispose all registered providers concurrently.
   */
  async disposeAll(): Promise<void> {
    const allProviders = Array.from(this.providers.values());
    await Promise.allSettled(
      allProviders.map(async (p) => {
        if (typeof p.dispose === "function") {
          await p.dispose();
        }
      }),
    );
    this.providers.clear();
    this.exchangeMap.clear();
  }

  /**
   * List all registered providers.
   */
  listProviders(): ReadonlyArray<IUpstreamDataProvider> {
    return Array.from(this.providers.values());
  }
}
