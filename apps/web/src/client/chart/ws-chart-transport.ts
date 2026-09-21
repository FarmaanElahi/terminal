/**
 * WsChartTransport — client feed interface.
 *
 * Previously: a WebSocket client talking to the Cloudflare FeedDO.
 * Now:        a thin adapter over LocalFeedClient (browser-direct Upstox).
 *
 * Public API is identical to the old implementation so all consumers
 * (ws-datafeed.ts, bars-cache.ts, screener, DOM widget) need zero changes.
 * Zero non-null assertions (!).
 */
import type { CompactBar } from "../../server/shared/market-data-provider";
import type {
  DomUpdateMsg,
  QuoteUpdateMsg,
} from "../../server/feed/feed-protocol";
import { LocalFeedClient, type FeedStatusState } from "../feeds/local-feed-client.js";

export type {
  DomUpdateMsg,
  DomDepthLevel,
  QuoteUpdateMsg,
  FeedConnectionStatus,
  FeedStatusServerMsg,
  FeedDebugEvent,
  FeedDebugLevel,
  FeedDebugStage,
  FeedDebugServerMsg,
  FeedDebugHistoryServerMsg,
} from "../../server/feed/feed-protocol";

export type { FeedStatusState };

export interface BarsResponse {
  bars: CompactBar[];
  noData: boolean;
}

export class WsChartTransport {
  private static instance: WsChartTransport | null = null;

  static getInstance(): WsChartTransport {
    if (!WsChartTransport.instance) {
      WsChartTransport.instance = new WsChartTransport();
    }
    return WsChartTransport.instance;
  }

  private readonly client = LocalFeedClient.getInstance();

  // Kept for API compatibility — subscribeQuotes uses per-symbol Sets so the
  // screener's incremental diff pattern (stable callback + idempotent Set.add)
  // still works correctly.
  private readonly quoteSubscribers = new Map<
    string,
    Set<(data: QuoteUpdateMsg) => void>
  >();
  private quoteUnsub: (() => void) | null = null;

  private constructor() {}

  // ── Historical bars ─────────────────────────────────────────────────────────

  async getBars(
    symbol: string,
    tf: string,
    toSec: number,
    count?: number,
  ): Promise<BarsResponse> {
    return this.client.getBars(symbol, tf, toSec, count);
  }

  // ── Realtime candle subscription ────────────────────────────────────────────

  subscribeBars(
    symbol: string,
    tf: string,
    onBar: (bar: CompactBar) => void,
  ): () => void {
    return this.client.subscribeBars(symbol, tf, onBar);
  }

  // ── DOM order book subscription ─────────────────────────────────────────────

  subscribeDom(
    symbol: string,
    onUpdate: (data: DomUpdateMsg) => void,
  ): () => void {
    return this.client.subscribeDom(symbol, onUpdate);
  }

  // ── Quote subscription ──────────────────────────────────────────────────────
  //
  // Maintains the same ref-counted Set<callback> per symbol so the screener's
  // stable-callback + incremental-diff pattern (introduced in the previous fix)
  // continues to work: Set.add is idempotent and the returned unsub removes
  // the callback from all symbols in the batch.

  subscribeQuotes(
    symbols: string[],
    onQuote: (quote: QuoteUpdateMsg) => void,
  ): () => void {
    if (symbols.length === 0) return () => {};

    // Register callback in per-symbol sets (for idempotent add semantics)
    const newlySubbed: string[] = [];
    for (const sym of symbols) {
      let set = this.quoteSubscribers.get(sym);
      const isFirst = !set || set.size === 0;
      if (!set) { set = new Set(); this.quoteSubscribers.set(sym, set); }
      set.add(onQuote);
      if (isFirst) newlySubbed.push(sym);
    }

    // Subscribe newly-added symbols via LocalFeedClient
    if (newlySubbed.length > 0) {
      const unsub = this.client.subscribeQuotes(newlySubbed, (msg) => {
        // Fan out to all callbacks registered for this symbol
        const subs = this.quoteSubscribers.get(msg.symbol);
        if (subs) for (const cb of subs) cb(msg);
      });
      // Wrap into the per-symbol unsub tracking
      const prev = this.quoteUnsub;
      this.quoteUnsub = () => { prev?.(); unsub(); };
    }

    // Return unsub that removes onQuote from each symbol
    return () => {
      const toUnsub: string[] = [];
      for (const sym of symbols) {
        const set = this.quoteSubscribers.get(sym);
        if (!set) continue;
        set.delete(onQuote);
        if (set.size === 0) {
          this.quoteSubscribers.delete(sym);
          toUnsub.push(sym);
        }
      }
      if (toUnsub.length > 0) {
        this.client.subscribeQuotes(toUnsub, () => {})(); // unsub via empty round-trip
      }
    };
  }

  // ── Feed status ─────────────────────────────────────────────────────────────

  getFeedStatus(): FeedStatusState {
    return this.client.getStatusState();
  }

  subscribeFeedStatus(cb: (state: FeedStatusState) => void): () => void {
    // Emit current state immediately (matches old behaviour)
    cb(this.client.getStatusState());
    return this.client.onStatusChange(cb);
  }

  reconnectFeed(): void {
    // With local feed, "reconnect" means cycling the token
    const token = LocalFeedClient.getInstance()["feed" as keyof LocalFeedClient];
    // No-op for now — the UpstoxLocalFeed auto-reconnects
  }

  // ── Debug (no-op stubs — debug panel now reads from UpstoxLocalFeed directly) ─

  setDebugEnabled(_enabled: boolean): void {}
  isDebugEnabled(): boolean { return false; }
  subscribeDebug(_cb: unknown): () => void { return () => {}; }
}
