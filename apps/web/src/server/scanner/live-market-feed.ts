/**
 * LiveMarketFeedService — Coordinates real-time market data ingestion.
 * Manages Upstox WebSocket feed, REST prefetch, TradingView snapshot fallback,
 * rate-limit circuit breaking, and telemetry aggregation.
 * Zero non-null assertions (!).
 */

import { patchLiveBar } from "./candle-packer.js";
import { CircuitBreaker } from "./circuit-breaker.js";
import type { LtpcTick } from "./feed-decoder.js";
import { FeedTelemetryTracker } from "./feed-telemetry.js";
import { LiveTickPatcher } from "./live-tick-patcher.js";
import { getMarketSession } from "./market-session.js";
import type { MatrixStore } from "./matrix-store.js";
import type { SnapshotCache } from "./snapshot-cache.js";
import type { FeedTelemetryStatus } from "./types.js";
import { fetchUpstoxV3Quotes, UpstoxRateLimitError } from "./upstox-quote-client.js";
import { UpstoxWsFeed } from "./upstox-ws-feed.js";

export interface LiveMarketFeedOptions {
  matrix: MatrixStore;
  snapshotCache: SnapshotCache;
  onTickDirty: (symbol?: string, tick?: LtpcTick) => void;
}

export class LiveMarketFeedService {
  private readonly matrix: MatrixStore;
  private readonly snapshotCache: SnapshotCache;
  private readonly onTickDirty: (symbol?: string, tick?: LtpcTick) => void;

  private readonly circuitBreaker = new CircuitBreaker(5 * 60 * 1000);
  private readonly telemetry = new FeedTelemetryTracker();

  private upstoxWsFeed: UpstoxWsFeed | null = null;
  private liveSource: "upstox" | "tradingview" = "tradingview";
  private lastRestFetchTs: number | null = null;
  private lastTickTs: number | null = null;
  private isInitialized = false;
  private currentToken: string | null = null;
  private pollingInterval: ReturnType<typeof setInterval> | null = null;

  private readonly symbolToInstrumentKey = new Map<string, string>();
  private readonly instrumentKeyToSymbol = new Map<string, string>();
  private telemetryInterval: ReturnType<typeof setInterval> | null = null;

  constructor(opts: LiveMarketFeedOptions) {
    this.matrix = opts.matrix;
    this.snapshotCache = opts.snapshotCache;
    this.onTickDirty = opts.onTickDirty;
  }

  get source(): "upstox" | "tradingview" {
    return this.liveSource;
  }

  get lastFetchTs(): number | null {
    return this.lastRestFetchTs;
  }

  get lastTickTimestamp(): number | null {
    return this.lastTickTs;
  }

  get initialized(): boolean {
    return this.isInitialized;
  }

  get isCircuitBreakerOpen(): boolean {
    return this.circuitBreaker.isOpen();
  }

  get circuitBreakerUntil(): number | null {
    return this.circuitBreaker.blockedUntil;
  }

  get totalSubscribed(): number {
    return this.symbolToInstrumentKey.size;
  }

  getInstrumentKeys(): string[] {
    return Array.from(this.symbolToInstrumentKey.values());
  }

  getInstrumentKey(symbol: string): string | undefined {
    return this.symbolToInstrumentKey.get(symbol);
  }

  setInstrumentMappings(mappings: Record<string, string>): void {
    this.symbolToInstrumentKey.clear();
    this.instrumentKeyToSymbol.clear();
    for (const [sym, key] of Object.entries(mappings)) {
      this.symbolToInstrumentKey.set(sym, key);
      // Index canonical key and all common exchange / symbol variations
      this.instrumentKeyToSymbol.set(key, sym);
      this.instrumentKeyToSymbol.set(key.replace("|", ":"), sym);
      this.instrumentKeyToSymbol.set(sym, sym);

      const [exch, ticker] = sym.split(":");
      if (exch && ticker) {
        this.instrumentKeyToSymbol.set(`${exch}_EQ:${ticker}`, sym);
        this.instrumentKeyToSymbol.set(`${exch}_EQ|${ticker}`, sym);
        this.instrumentKeyToSymbol.set(`${exch}_INDEX:${ticker}`, sym);
        this.instrumentKeyToSymbol.set(`${exch}_INDEX|${ticker}`, sym);
        this.instrumentKeyToSymbol.set(`${exch}:${ticker}`, sym);
        this.instrumentKeyToSymbol.set(ticker, sym);
      }
    }
  }

  getTelemetry(): FeedTelemetryStatus {
    return this.telemetry.getStatus(
      this.symbolToInstrumentKey.size,
      this.symbolToInstrumentKey.keys(),
    );
  }

  resetDailyTelemetry(): void {
    this.telemetry.resetDaily();
  }

  /**
   * Initializes the live market data pipeline:
   * 1. Prefetches all symbols via Upstox REST to establish full OHLCV baseline
   * 2. Connects Upstox WebSocket in ltpc mode for real-time tick streaming
   */
  async initialize(token: string | null): Promise<void> {
    if (this.isInitialized) return;

    if (!token) {
      console.log("[LiveMarketFeed] initialize: No Upstox token found.");
      return;
    }
    if (this.symbolToInstrumentKey.size === 0) {
      console.log("[LiveMarketFeed] initialize: No instrument mappings found.");
      return;
    }

    const keys = Array.from(this.symbolToInstrumentKey.values());
    console.log(`[LiveMarketFeed] Starting Upstox live pipeline with ${keys.length} instruments...`);

    // 1. One-time REST prefetch to establish baseline candle in matrix
    try {
      console.log(`[LiveMarketFeed] Running one-time REST prefetch for ${keys.length} instruments...`);
      const quotes = await fetchUpstoxV3Quotes(keys, token);
      if (quotes.size > 0) {
        let updatedCount = 0;
        for (const [key, bar] of quotes) {
          const sym = this.instrumentKeyToSymbol.get(key);
          if (sym) {
            const offset = this.matrix.getByteOffsetForSymbol(sym);
            if (offset !== undefined) {
              patchLiveBar(this.matrix.buffer, offset, bar);
              if (bar.timestamp) {
                LiveTickPatcher.setLastLtt(sym, bar.timestamp * 1000);
              }
              updatedCount++;
            }
          }
        }
        if (updatedCount > 0) {
          this.liveSource = "upstox";
          this.lastRestFetchTs = Date.now();
          this.snapshotCache.bumpVersion();
          console.log(`[LiveMarketFeed] REST prefetch loaded ${updatedCount} live quotes`);
        }
      }
    } catch (err) {
      console.warn("[LiveMarketFeed] Upstox REST prefetch error:", err);
    }

    // 2. Connect Upstox WebSocket for real-time ticks in LTPC mode
    this.upstoxWsFeed = new UpstoxWsFeed({
      onTick: (tick) => this.handleUpstoxTick(tick),
      onStatus: (status) => console.log(`[LiveMarketFeed] Upstox WS status: ${status}`),
    });
    this.upstoxWsFeed.setToken(token);
    this.upstoxWsFeed.subscribe(keys);
    this.currentToken = token;
    this.isInitialized = true;

    // Start 30-second live polling strictly during open market hours
    this.startPolling(token);

    if (!this.telemetryInterval) {
      this.telemetryInterval = setInterval(() => {
        this.telemetry.logTelemetryIfDue(Date.now(), this.symbolToInstrumentKey.size);
      }, 60_000);
    }
  }

  startPolling(token?: string | null): void {
    if (token) this.currentToken = token;
    if (this.pollingInterval !== null) return;
    this.pollingInterval = setInterval(() => {
      const session = getMarketSession("india");
      if (!session.isOpen) {
        // Polling is completely turned off outside market hours
        return;
      }
      void this.refreshLiveQuotes("india", this.currentToken);
    }, 30_000);
  }

  private stopPolling(): void {
    if (this.pollingInterval !== null) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
  }

  /**
   * Refreshes live quotes with 15-second minimum interval:
   * Prefers Upstox V3 REST, automatically falling back to TradingView snapshot on error or cooldown.
   */
  async refreshLiveQuotes(market: string, token: string | null): Promise<number> {
    const now = Date.now();
    if (this.lastRestFetchTs !== null && now - this.lastRestFetchTs < 15_000) {
      return this.snapshotCache.version;
    }

    const session = getMarketSession(market);
    if (!session.isOpen) {
      return this.snapshotCache.version;
    }

    let updatedQuotes = 0;
    const isUpstoxBlocked = this.circuitBreaker.isOpen();

    if (token && this.symbolToInstrumentKey.size > 0 && !isUpstoxBlocked) {
      try {
        const keys = Array.from(this.symbolToInstrumentKey.values());
        const quotes = await fetchUpstoxV3Quotes(keys, token);
        if (quotes.size > 0) {
          const buf = this.matrix.buffer;
          for (const [key, bar] of quotes) {
            const sym = this.instrumentKeyToSymbol.get(key);
            if (sym) {
              const offset = this.matrix.getByteOffsetForSymbol(sym);
              if (offset !== undefined) {
                patchLiveBar(buf, offset, bar);
                if (bar.timestamp) {
                  LiveTickPatcher.setLastLtt(sym, bar.timestamp * 1000);
                }
                updatedQuotes++;
              }
            }
          }
          if (updatedQuotes > 0) {
            this.liveSource = "upstox";
            this.lastRestFetchTs = Date.now();
            console.log(`[LiveMarketFeed] REST refresh updated ${updatedQuotes} / ${quotes.size} quotes`);
            this.onTickDirty(); // notify active scanners of updated matrix
            return this.snapshotCache.bumpVersion();
          }
        }
      } catch (err) {
        if (err instanceof UpstoxRateLimitError) {
          this.circuitBreaker.trip(5 * 60 * 1000);
          console.warn(
            `[LiveMarketFeed] Upstox rate limit hit (HTTP 429). Circuit breaker open for 5 minutes until ${new Date(this.circuitBreaker.blockedUntil ?? 0).toISOString()}`,
          );
        } else {
          console.warn("[LiveMarketFeed] Upstox quotes fetch failed, falling back to TV:", err);
        }
      }
    }

    // Fallback to TradingView snapshot
    try {
      const ver = await this.snapshotCache.ensureFresh(this.matrix, market);
      this.liveSource = "tradingview";
      this.lastRestFetchTs = Date.now();
      this.onTickDirty(); // bulk full broadcast flag
      return ver;
    } catch (err) {
      console.warn("[LiveMarketFeed] TradingView snapshot fallback error:", err);
      return this.snapshotCache.version;
    }
  }

  /**
   * Handles incoming LTPC ticks:
   * Updates matrix bar 499, tracks telemetry, and notifies subscribers of dirty symbol.
   */
  private handleUpstoxTick(tick: LtpcTick): void {
    const sym = this.instrumentKeyToSymbol.get(tick.instrumentKey);
    if (!sym) return;

    this.telemetry.recordTick(sym);
    this.telemetry.logTelemetryIfDue(Date.now(), this.symbolToInstrumentKey.size);

    LiveTickPatcher.patchTick(this.matrix, sym, tick);

    this.liveSource = "upstox";
    this.lastTickTs = Date.now();

    this.onTickDirty(sym, tick);
  }

  dispose(): void {
    this.stopPolling();
    if (this.telemetryInterval !== null) {
      clearInterval(this.telemetryInterval);
      this.telemetryInterval = null;
    }
    if (this.upstoxWsFeed !== null) {
      this.upstoxWsFeed.dispose();
      this.upstoxWsFeed = null;
    }
    this.isInitialized = false;
  }
}
