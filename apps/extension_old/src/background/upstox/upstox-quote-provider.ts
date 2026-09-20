/**
 * Real-time quote provider powered by Upstox V3 Market Data Feed.
 *
 * Sits inside the Background Service Worker and feeds real-time ticks
 * into `QuoteHub` for all supported Indian instruments (NSE & BSE
 * equities + indices).
 *
 * Responsibilities:
 *   1. Symbol resolution: TradingView symbol (`NSE:RELIANCE`) ↔ Upstox
 *      instrument key (`NSE_EQ|INE002A01018`, `NSE_INDEX|Nifty 50`).
 *   2. Preloading ISINs from IndexedDB (`STORE_SYMBOLS`) + caller hints.
 *   3. Subscribing/unsubscribing on the shared `UpstoxFeed` in `"full"` mode.
 *   4. Translating Protobuf `FeedUpdate` frames into standard `QuoteData`.
 *   5. Dispatched quotes flow directly into `QuoteHub.dispatchQuote`.
 */

import type { QuoteData } from "../../lib/protocol.js";
import { getOne, STORE_SYMBOLS } from "../../lib/storage/idb.js";
import type { SymbolMeta } from "../../lib/symbols-cache.js";
import {
  INDIAN_INDEX_MAP,
  toUpstoxInstrumentKey,
} from "../../lib/upstox-instrument-key.js";
import type { FeedUpdate } from "./feed-decoder.js";
import type { UpstoxFeed } from "./upstox-feed.js";

export interface SymbolHint {
  isin?: string | null;
  type?: string | null;
  ticker?: string | null;
}

export interface UpstoxQuoteProviderDeps {
  feed: UpstoxFeed;
  onQuote: (symbol: string, data: QuoteData) => void;
}

/**
 * Transform a Protobuf FeedUpdate from Upstox into standard QuoteData.
 */
export function feedUpdateToQuoteData(
  update: FeedUpdate,
  prev?: QuoteData,
): QuoteData {
  const quote: QuoteData = prev ? { ...prev } : {};

  if (update.ltpc !== undefined) {
    if (typeof update.ltpc.ltp === "number" && Number.isFinite(update.ltpc.ltp)) {
      quote.lp = update.ltpc.ltp;
    }
    if (typeof update.ltpc.ltt === "number" && update.ltpc.ltt > 0) {
      quote.lp_time = Math.floor(update.ltpc.ltt / 1000);
    }
    if (typeof update.ltpc.cp === "number" && Number.isFinite(update.ltpc.cp)) {
      quote.regular_close = update.ltpc.cp;
    }
    if (
      typeof update.ltpc.ltp === "number" &&
      typeof update.ltpc.cp === "number" &&
      update.ltpc.cp > 0 &&
      update.ltpc.ltp > 0
    ) {
      const ch = update.ltpc.ltp - update.ltpc.cp;
      const chp = (ch / update.ltpc.cp) * 100;
      quote.ch = Number(ch.toFixed(2));
      quote.chp = Number(chp.toFixed(2));
    }
  }

  if (typeof update.vtt === "number" && update.vtt > 0) {
    quote.volume = update.vtt;
  }

  // Multi-resolution OHLC — extract daily bar (open, high, low)
  const dayOhlc = update.ohlc.find(
    (o) =>
      o.interval === "1d" ||
      o.interval === "1D" ||
      o.interval === "I1D" ||
      o.interval.toLowerCase() === "day",
  );
  if (dayOhlc !== undefined) {
    if (typeof dayOhlc.open === "number" && dayOhlc.open > 0) {
      quote.open_price = dayOhlc.open;
    }
    if (typeof dayOhlc.high === "number" && dayOhlc.high > 0) {
      quote.high_price = dayOhlc.high;
    }
    if (typeof dayOhlc.low === "number" && dayOhlc.low > 0) {
      quote.low_price = dayOhlc.low;
    }
    if (quote.volume === undefined && typeof dayOhlc.vol === "number" && dayOhlc.vol > 0) {
      quote.volume = dayOhlc.vol;
    }
  }

  return quote;
}

export class UpstoxQuoteProvider {
  /** TradingView symbol → Upstox instrument key (e.g. "NSE:RELIANCE" → "NSE_EQ|INE002A01018"). */
  private readonly tvToUpstox = new Map<string, string>();
  /** Upstox instrument key → Set of TradingView symbols. */
  private readonly upstoxToTv = new Map<string, Set<string>>();

  /** In-memory cache of TV symbol → ISIN loaded from IDB. */
  private readonly symbolToIsin = new Map<string, string>();
  private idbPreloaded = false;
  private idbPreloadPromise: Promise<void> | null = null;

  /** Active ref-counts per instrument key on Upstox. */
  private readonly activeKeys = new Map<string, number>();
  /** Per-symbol active ref-counts. */
  private readonly symbolRefs = new Map<string, number>();

  private removeListener: (() => void) | null = null;

  constructor(private readonly deps: UpstoxQuoteProviderDeps) {
    this.removeListener = this.deps.feed.addUpdateListener((update) => {
      this.handleFeedUpdate(update);
    });
    void this.preloadIdbSymbols();
  }

  dispose(): void {
    if (this.removeListener !== null) {
      this.removeListener();
      this.removeListener = null;
    }
    this.tvToUpstox.clear();
    this.upstoxToTv.clear();
    this.activeKeys.clear();
    this.symbolRefs.clear();
  }

  /** Preload ISIN mappings from IndexedDB symbols store on SW boot. */
  async preloadIdbSymbols(): Promise<void> {
    if (this.idbPreloaded) return;
    if (this.idbPreloadPromise !== null) return this.idbPreloadPromise;

    this.idbPreloadPromise = (async () => {
      try {
        if (typeof indexedDB === "undefined") {
          this.idbPreloaded = true;
          return;
        }
        const nseCache = await getOne<{ symbols: SymbolMeta[] }>(
          STORE_SYMBOLS,
          "india_NSE",
        );
        if (nseCache?.symbols) {
          for (const s of nseCache.symbols) {
            if (s.s && s.isin) this.symbolToIsin.set(s.s.toUpperCase(), s.isin);
          }
        }
        const bseCache = await getOne<{ symbols: SymbolMeta[] }>(
          STORE_SYMBOLS,
          "india_BSE",
        );
        if (bseCache?.symbols) {
          for (const s of bseCache.symbols) {
            if (s.s && s.isin) this.symbolToIsin.set(s.s.toUpperCase(), s.isin);
          }
        }
        this.idbPreloaded = true;
      } catch (err) {
        console.warn("[upstox-quote-provider] preloadIdbSymbols failed:", err);
      } finally {
        this.idbPreloadPromise = null;
      }
    })();

    return this.idbPreloadPromise;
  }

  /**
   * Register a symbol ISIN/type hint dynamically (e.g. passed from screener).
   */
  registerHint(symbol: string, hint: SymbolHint): void {
    const upperSym = symbol.toUpperCase().trim();
    if (hint.isin) {
      this.symbolToIsin.set(upperSym, hint.isin);
    }
  }

  /**
   * Resolve a TradingView symbol to an Upstox V3 instrument key.
   */
  resolveInstrumentKey(
    symbol: string,
    hint?: SymbolHint,
  ): string | null {
    const upperSym = symbol.toUpperCase().trim();

    // 1. Check direct index map
    const directIndex = INDIAN_INDEX_MAP[upperSym];
    if (directIndex !== undefined) return directIndex;

    const colon = upperSym.indexOf(":");
    if (colon === -1) return null;
    const exchange = upperSym.slice(0, colon);
    if (exchange !== "NSE" && exchange !== "BSE") return null;

    const ticker = hint?.ticker?.toUpperCase().trim() || upperSym.slice(colon + 1);

    // 2. Check prefixed index map (e.g. NSE:BANKNIFTY)
    const prefixedIndex = INDIAN_INDEX_MAP[`${exchange}:${ticker}`];
    if (prefixedIndex !== undefined) return prefixedIndex;

    if (hint?.type === "index") {
      return `${exchange}_INDEX|${ticker}`;
    }

    // 3. Resolve ISIN from hint or IDB cache
    const isin = hint?.isin || this.symbolToIsin.get(upperSym);
    if (isin && isin.length > 0) {
      return toUpstoxInstrumentKey({
        symbol: upperSym,
        isin,
        type: hint?.type,
        ticker,
      });
    }

    return null;
  }

  /**
   * Test whether a symbol can be handled by Upstox.
   */
  canHandle(symbol: string, hint?: SymbolHint): boolean {
    const upperSym = symbol.toUpperCase().trim();
    if (INDIAN_INDEX_MAP[upperSym] !== undefined) return true;
    const colon = upperSym.indexOf(":");
    if (colon === -1) return false;
    const exch = upperSym.slice(0, colon);
    if (exch !== "NSE" && exch !== "BSE") return false;

    return this.resolveInstrumentKey(symbol, hint) !== null;
  }

  /**
   * Subscribe a TradingView symbol to the Upstox feed.
   * Returns true if successfully routed to Upstox.
   */
  subscribe(symbol: string, hint?: SymbolHint): boolean {
    const upperSym = symbol.toUpperCase().trim();
    if (hint) this.registerHint(upperSym, hint);

    const key = this.resolveInstrumentKey(upperSym, hint);
    if (key === null) return false;

    this.tvToUpstox.set(upperSym, key);

    let tvSet = this.upstoxToTv.get(key);
    if (tvSet === undefined) {
      tvSet = new Set();
      this.upstoxToTv.set(key, tvSet);
    }
    tvSet.add(upperSym);

    const prevSymCount = this.symbolRefs.get(upperSym) ?? 0;
    this.symbolRefs.set(upperSym, prevSymCount + 1);

    const prevCount = this.activeKeys.get(key) ?? 0;
    this.activeKeys.set(key, prevCount + 1);

    if (prevCount === 0) {
      this.deps.feed.subscribe([key], "full", "quotes");
    }

    return true;
  }

  /**
   * Unsubscribe a TradingView symbol from the Upstox feed.
   */
  unsubscribe(symbol: string): void {
    const upperSym = symbol.toUpperCase().trim();
    const key = this.tvToUpstox.get(upperSym);
    if (key === undefined) return;

    const symCount = this.symbolRefs.get(upperSym) ?? 0;
    if (symCount <= 0) return;

    if (symCount > 1) {
      this.symbolRefs.set(upperSym, symCount - 1);
    } else {
      this.symbolRefs.delete(upperSym);
      this.tvToUpstox.delete(upperSym);

      const tvSet = this.upstoxToTv.get(key);
      if (tvSet !== undefined) {
        tvSet.delete(upperSym);
        if (tvSet.size === 0) {
          this.upstoxToTv.delete(key);
        }
      }
    }

    const cur = this.activeKeys.get(key);
    if (cur !== undefined) {
      if (cur > 1) {
        this.activeKeys.set(key, cur - 1);
      } else {
        this.activeKeys.delete(key);
        this.deps.feed.unsubscribe([key], "quotes");
      }
    }
  }

  private handleFeedUpdate(update: FeedUpdate): void {
    const tvSymbols = this.upstoxToTv.get(update.instrumentKey);
    if (tvSymbols === undefined || tvSymbols.size === 0) return;

    const data = feedUpdateToQuoteData(update);

    for (const sym of tvSymbols) {
      try {
        this.deps.onQuote(sym, data);
      } catch (err) {
        console.warn("[upstox-quote-provider] onQuote failed for", sym, err);
      }
    }
  }
}
