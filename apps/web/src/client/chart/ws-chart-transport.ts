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

  // Per-symbol quote subscriber sets — screener uses stable callback refs
  // so idempotent Set.add/delete semantics must be preserved.
  private readonly quoteSubscribers = new Map<
    string,
    Set<(data: QuoteUpdateMsg) => void>
  >();
  // Per-symbol unsub functions returned by LocalFeedClient.subscribeQuotes
  private readonly quoteUnsubFns = new Map<string, () => void>();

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
  // Each symbol gets one upstream subscription. Multiple callbacks share it via
  // the per-symbol Set. The screener's stable-callback pattern (same fn ref
  // across renders) means Set.add is idempotent — safe to call repeatedly.

  subscribeQuotes(
    symbols: string[],
    onQuote: (quote: QuoteUpdateMsg) => void,
  ): () => void {
    if (symbols.length === 0) return () => {};

    const newlySubbed: string[] = [];
    for (const sym of symbols) {
      let set = this.quoteSubscribers.get(sym);
      const isFirst = !set || set.size === 0;
      if (!set) { set = new Set(); this.quoteSubscribers.set(sym, set); }
      set.add(onQuote);
      if (isFirst) newlySubbed.push(sym);
    }

    // Open one upstream sub per newly-visible symbol, fan out to all callbacks
    for (const sym of newlySubbed) {
      const unsub = this.client.subscribeQuotes([sym], (msg) => {
        const subs = this.quoteSubscribers.get(msg.symbol);
        if (subs) for (const cb of subs) cb(msg);
      });
      this.quoteUnsubFns.set(sym, unsub);
    }

    return () => {
      for (const sym of symbols) {
        const set = this.quoteSubscribers.get(sym);
        if (!set) continue;
        set.delete(onQuote);
        if (set.size === 0) {
          this.quoteSubscribers.delete(sym);
          const unsub = this.quoteUnsubFns.get(sym);
          if (unsub) { unsub(); this.quoteUnsubFns.delete(sym); }
        }
      }
    };
  }

  // ── Feed status ─────────────────────────────────────────────────────────────

  getFeedStatus(): FeedStatusState {
    return this.client.getStatusState();
  }

  subscribeFeedStatus(cb: (state: FeedStatusState) => void): () => void {
    cb(this.client.getStatusState()); // emit current immediately
    return this.client.onStatusChange(cb);
  }

  reconnectFeed(): void {
    // UpstoxLocalFeed auto-reconnects; nothing to do here
  }

  // ── Debug (no-op stubs) ─────────────────────────────────────────────────────

  setDebugEnabled(_enabled: boolean): void {}
  isDebugEnabled(): boolean { return false; }
  subscribeDebug(_cb: unknown): () => void { return () => {}; }
}
