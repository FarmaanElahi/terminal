/**
 * Upstox Upstream Market Data Provider.
 * Encapsulates all Upstox-specific APIs, token mapping, WebSocket feed,
 * and historical candle retrieval for Indian exchanges (NSE & BSE).
 * Zero leakage of Upstox internals to common or outer layers.
 * Zero non-null assertions (!).
 */

import type { Env } from "../../env.js";
import {
  CURATED_INDEX_KEYS,
  formatInstrumentKey,
  loadInstrumentsFromR2,
} from "../../scanner/upstox-instrument-mapper.js";
import { getUpstoxToken } from "../../scanner/upstox-token.js";
import { UpstoxWsFeed } from "../../scanner/upstox-ws-feed.js";
import type { LtpcTick } from "../../scanner/feed-decoder.js";
import type {
  BarRange,
  ExchangeCalendarInfo,
  HolidayEntry,
  IUpstreamDataProvider,
  OHLCV,
  ParsedSymbol,
  SymbolDescriptor,
  UpstreamTick,
} from "./types.js";

const UPSTOX_HISTORICAL_URL = "https://api.upstox.com/v2/historical-candle";
const UPSTOX_HOLIDAYS_URL = "https://api.upstox.com/v2/market/holidays";

const SUPPORTED_EXCHANGES = ["NSE", "BSE"] as const;

export interface UpstoxProviderOptions {
  env?: Env;
  token?: string;
}

export class UpstoxDataProvider implements IUpstreamDataProvider {
  readonly id = "upstox";
  readonly supportedExchanges = SUPPORTED_EXCHANGES;

  private env?: Env;
  private token: string | null = null;
  private wsFeed: UpstoxWsFeed | null = null;

  /** Map standard raw ticker (e.g. "NSE:RELIANCE") -> Upstox instrument key ("NSE_EQ|INE002A01018") */
  private readonly symbolToKey = new Map<string, string>();
  /** Map Upstox instrument key -> standard raw ticker */
  private readonly keyToSymbol = new Map<string, string>();
  /** Active subscriptions: instrumentKey -> Set of tick callbacks */
  private readonly activeSubscribers = new Map<string, Set<(tick: UpstreamTick) => void>>();

  private isHydrated = false;
  private hydratePromise: Promise<void> | null = null;

  constructor(opts?: UpstoxProviderOptions) {
    if (opts?.env) this.env = opts.env;
    if (opts?.token) this.token = opts.token;
  }

  supports(symbol: ParsedSymbol): boolean {
    const exch = symbol.exchange.toUpperCase();
    return exch === "NSE" || exch === "BSE";
  }

  async init(env?: unknown): Promise<void> {
    if (env) {
      this.env = env as Env;
    }

    if (!this.token && this.env) {
      this.token = await getUpstoxToken(this.env);
    }

    await this.ensureHydrated();
    this.ensureWsFeed();
  }

  /**
   * Hydrates instrument key mappings from R2 scanner mapping and curated indices.
   * Runs once and deduplicates in-flight calls.
   */
  async ensureHydrated(): Promise<void> {
    if (this.isHydrated) return;
    if (this.hydratePromise) return this.hydratePromise;

    this.hydratePromise = (async () => {
      try {
        // 1. Curated indices
        for (const [sym, key] of Object.entries(CURATED_INDEX_KEYS)) {
          this.symbolToKey.set(sym, key);
          this.keyToSymbol.set(key, sym);
        }

        // 2. Hydrate from R2 scanner instruments mapping
        if (this.env?.SYMBOLS_BUCKET) {
          const mapping = await loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, "india");
          if (mapping) {
            for (const [sym, key] of Object.entries(mapping)) {
              if (sym && key) {
                this.symbolToKey.set(sym, key);
                this.keyToSymbol.set(key, sym);
              }
            }
          }
        }

        this.isHydrated = true;
      } catch (err) {
        console.warn("[UpstoxDataProvider] Failed to hydrate instruments mapping:", err);
      } finally {
        this.hydratePromise = null;
      }
    })();

    return this.hydratePromise;
  }

  /**
   * Resolves standard ParsedSymbol to Upstox instrument key.
   */
  resolveInstrumentKey(symbol: ParsedSymbol): string | null {
    const direct = this.symbolToKey.get(symbol.raw);
    if (direct) return direct;

    // Check if it's an index
    const upperSym = symbol.ticker.toUpperCase();
    if (symbol.exchange === "NSE" && CURATED_INDEX_KEYS[`NSE:${upperSym}`]) {
      return CURATED_INDEX_KEYS[`NSE:${upperSym}`] || null;
    }
    if (symbol.exchange === "BSE" && CURATED_INDEX_KEYS[`BSE:${upperSym}`]) {
      return CURATED_INDEX_KEYS[`BSE:${upperSym}`] || null;
    }

    return null;
  }

  /**
   * Returns list of symbols supported by Upstox for autocomplete / search.
   */
  async listSymbols(): Promise<SymbolDescriptor[]> {
    await this.ensureHydrated();
    const result: SymbolDescriptor[] = [];

    for (const [ticker, key] of this.symbolToKey.entries()) {
      const parts = ticker.split(":");
      const exchange = parts[0] || "NSE";
      const name = parts[1] || ticker;
      const isIndex = key.includes("_INDEX");

      result.push({
        ticker,
        name,
        description: isIndex ? `${name} Index` : name,
        exchange,
        type: isIndex ? "index" : "equity",
        pricescale: 100,
        minmov: 5,
        currency: "INR",
      });
    }

    return result;
  }

  /**
   * Returns exchange session schedule and holiday calendar for NSE & BSE.
   */
  async getCalendar(_range?: { from?: number; to?: number }): Promise<ExchangeCalendarInfo[]> {
    let holidays: HolidayEntry[] = [];
    try {
      const resp = await fetch(UPSTOX_HOLIDAYS_URL, {
        headers: { Accept: "application/json" },
      });
      if (resp.ok) {
        const body = (await resp.json()) as { status: string; data?: any[] };
        if (Array.isArray(body?.data)) {
          holidays = body.data.map((item) => ({
            date: item.date,
            description: item.description || "Market Holiday",
            holidayType: item.holiday_type || "TRADING_HOLIDAY",
          }));
        }
      }
    } catch (err) {
      console.warn("[UpstoxDataProvider] Failed to fetch market holidays:", err);
    }

    const nseCalendar: ExchangeCalendarInfo = {
      exchange: "NSE",
      timezone: "Asia/Kolkata",
      isOpen: this.isMarketOpenNow("Asia/Kolkata", 9, 15, 15, 30),
      session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
      holidays,
    };

    const bseCalendar: ExchangeCalendarInfo = {
      exchange: "BSE",
      timezone: "Asia/Kolkata",
      isOpen: this.isMarketOpenNow("Asia/Kolkata", 9, 15, 15, 30),
      session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
      holidays,
    };

    return [nseCalendar, bseCalendar];
  }

  /**
   * Fetches historical OHLCV bars via Upstox V2 Historical Candle API.
   */
  async getBars(symbol: ParsedSymbol, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    await this.ensureHydrated();
    const instrumentKey = this.resolveInstrumentKey(symbol);
    if (!instrumentKey) {
      throw new Error(`[UpstoxDataProvider] Unknown instrument key for symbol: ${symbol.raw}`);
    }

    const intervalMapping = this.mapTimeframeToUpstoxInterval(timeframe);
    const toDate = range.to ? this.formatDate(new Date(range.to)) : this.formatDate(new Date());
    const fromDate = range.from ? this.formatDate(new Date(range.from)) : this.calculateDefaultFromDate(toDate, intervalMapping.upstoxInterval);

    const encodedKey = encodeURIComponent(instrumentKey);
    const url = `${UPSTOX_HISTORICAL_URL}/${encodedKey}/${intervalMapping.upstoxInterval}/${toDate}/${fromDate}`;

    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`[UpstoxDataProvider] Historical candle fetch failed HTTP ${resp.status}: ${errText}`);
    }

    const json = (await resp.json()) as {
      status?: string;
      data?: { candles?: Array<[string, number, number, number, number, number, number]> };
    };

    const rawCandles = json.data?.candles || [];
    let bars: OHLCV[] = rawCandles.map((c) => ({
      time: new Date(c[0]).getTime(),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]) || 0,
    }));

    // Upstox returns candles sorted descending (newest first). Vela requires ascending.
    bars.sort((a, b) => a.time - b.time);

    // If client requested a non-native interval (e.g. 5m from 1m), aggregate bars
    if (intervalMapping.aggregateIntervalMs > 0) {
      bars = this.aggregateBars(bars, intervalMapping.aggregateIntervalMs);
    }

    // Apply limit if specified
    if (typeof range.limit === "number" && range.limit > 0 && bars.length > range.limit) {
      bars = bars.slice(bars.length - range.limit);
    }

    return bars;
  }

  /**
   * Subscribes to live market data feed for symbol.
   */
  subscribe(symbol: ParsedSymbol, onTick: (tick: UpstreamTick) => void): () => void {
    const instrumentKey = this.resolveInstrumentKey(symbol);
    if (!instrumentKey) {
      console.warn(`[UpstoxDataProvider] Cannot subscribe: unknown instrument key for ${symbol.raw}`);
      return () => {};
    }

    let subs = this.activeSubscribers.get(instrumentKey);
    if (!subs) {
      subs = new Set();
      this.activeSubscribers.set(instrumentKey, subs);
    }
    subs.add(onTick);

    this.ensureWsFeed();
    this.syncWsSubscriptions();

    return () => {
      const currentSubs = this.activeSubscribers.get(instrumentKey);
      if (currentSubs) {
        currentSubs.delete(onTick);
        if (currentSubs.size === 0) {
          this.activeSubscribers.delete(instrumentKey);
          this.syncWsSubscriptions();
        }
      }
    };
  }

  dispose(): void {
    if (this.wsFeed) {
      this.wsFeed.dispose();
      this.wsFeed = null;
    }
    this.activeSubscribers.clear();
  }

  // ── Internal Helpers ────────────────────────────────────────────────────────

  private ensureWsFeed(): void {
    if (this.wsFeed || !this.token) return;

    this.wsFeed = new UpstoxWsFeed({
      onTick: (tick: LtpcTick) => {
        this.handleUpstoxTick(tick);
      },
      onStatus: (status) => {
        console.log(`[UpstoxDataProvider] WS status: ${status}`);
      },
    });

    this.wsFeed.setToken(this.token);
    this.syncWsSubscriptions();
  }

  private syncWsSubscriptions(): void {
    if (!this.wsFeed) return;
    const keys = Array.from(this.activeSubscribers.keys());
    this.wsFeed.subscribe(keys);
  }

  private handleUpstoxTick(tick: LtpcTick): void {
    const subs = this.activeSubscribers.get(tick.instrumentKey);
    if (!subs || subs.size === 0) return;

    const rawSymbol = this.keyToSymbol.get(tick.instrumentKey) || tick.instrumentKey;
    const upstreamTick: UpstreamTick = {
      symbol: rawSymbol,
      price: tick.ltp,
      time: tick.ltt,
      volume: tick.ltq,
    };

    for (const callback of subs) {
      try {
        callback(upstreamTick);
      } catch (err) {
        console.warn("[UpstoxDataProvider] Tick callback error:", err);
      }
    }
  }

  private mapTimeframeToUpstoxInterval(tf: string): {
    upstoxInterval: string;
    aggregateIntervalMs: number;
  } {
    const clean = tf.trim().toLowerCase();
    switch (clean) {
      case "1":
      case "1m":
        return { upstoxInterval: "1minute", aggregateIntervalMs: 0 };
      case "3":
      case "3m":
        return { upstoxInterval: "1minute", aggregateIntervalMs: 3 * 60_000 };
      case "5":
      case "5m":
        return { upstoxInterval: "1minute", aggregateIntervalMs: 5 * 60_000 };
      case "10":
      case "10m":
        return { upstoxInterval: "1minute", aggregateIntervalMs: 10 * 60_000 };
      case "15":
      case "15m":
        return { upstoxInterval: "1minute", aggregateIntervalMs: 15 * 60_000 };
      case "30":
      case "30m":
        return { upstoxInterval: "30minute", aggregateIntervalMs: 0 };
      case "60":
      case "1h":
      case "60m":
        return { upstoxInterval: "30minute", aggregateIntervalMs: 60 * 60_000 };
      case "1d":
      case "d":
        return { upstoxInterval: "day", aggregateIntervalMs: 0 };
      case "1w":
      case "w":
        return { upstoxInterval: "week", aggregateIntervalMs: 0 };
      case "1month":
      case "1m_month":
      case "m":
        return { upstoxInterval: "month", aggregateIntervalMs: 0 };
      default:
        return { upstoxInterval: "1minute", aggregateIntervalMs: 0 };
    }
  }

  private aggregateBars(bars: OHLCV[], intervalMs: number): OHLCV[] {
    if (bars.length === 0) return [];
    const result: OHLCV[] = [];
    let cur: OHLCV | null = null;

    for (const b of bars) {
      const bucketTime = Math.floor(b.time / intervalMs) * intervalMs;
      if (!cur || cur.time !== bucketTime) {
        if (cur) result.push(cur);
        cur = {
          time: bucketTime,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        };
      } else {
        if (b.high > cur.high) cur.high = b.high;
        if (b.low < cur.low) cur.low = b.low;
        cur.close = b.close;
        cur.volume += b.volume;
      }
    }

    if (cur) result.push(cur);
    return result;
  }

  private formatDate(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  private calculateDefaultFromDate(toDateStr: string, interval: string): string {
    const to = new Date(toDateStr);
    let daysBack = 30;
    if (interval === "day") daysBack = 365;
    if (interval === "week") daysBack = 365 * 3;
    if (interval === "month") daysBack = 365 * 5;

    to.setUTCDate(to.getUTCDate() - daysBack);
    return this.formatDate(to);
  }

  private isMarketOpenNow(
    tz: string,
    openHour: number,
    openMinute: number,
    closeHour: number,
    closeMinute: number,
  ): boolean {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        minute: "numeric",
        weekday: "short",
        hour12: false,
      }).formatToParts(new Date());

      let hour = 0;
      let min = 0;
      let weekday = "";
      for (const p of parts) {
        if (p.type === "hour") hour = parseInt(p.value, 10);
        if (p.type === "minute") min = parseInt(p.value, 10);
        if (p.type === "weekday") weekday = p.value;
      }

      if (weekday === "Sat" || weekday === "Sun") return false;
      const currentMins = hour * 60 + min;
      const openMins = openHour * 60 + openMinute;
      const closeMins = closeHour * 60 + closeMinute;

      return currentMins >= openMins && currentMins <= closeMins;
    } catch {
      return false;
    }
  }
}
