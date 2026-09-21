/**
 * LocalFeedClient — browser-side coordinator replacing FeedDO.
 *
 * Thin wrapper over UpstoxLocalFeed exposing the same interface that
 * WsChartTransport used to satisfy via the server WebSocket.
 *
 * Singleton: LocalFeedClient.getInstance()
 * Zero non-null assertions (!).
 */

import type { CompactBar } from "../../server/shared/market-data-provider.js";
import type {
  DomUpdateMsg,
  QuoteUpdateMsg,
} from "../../server/feed/feed-protocol.js";
import {
  UpstoxLocalFeed,
  fetchUpstoxBars,
  type UpstoxLocalStatus,
} from "./upstox/upstox-local-feed.js";

export type { UpstoxLocalStatus };

export interface BarsResponse {
  bars: CompactBar[];
  noData: boolean;
}

export type FeedStatusState = {
  status: "connecting" | "connected" | "disconnected" | "error" | "no_token";
  hasReceivedUpdate: boolean;
  lastUpdateTs?: number;
  message?: string;
};

let consumerCounter = 0;
function nextConsumerId(): string {
  return `lfc-${++consumerCounter}`;
}

export class LocalFeedClient {
  private static instance: LocalFeedClient | null = null;

  static getInstance(): LocalFeedClient {
    if (!LocalFeedClient.instance) {
      LocalFeedClient.instance = new LocalFeedClient();
    }
    return LocalFeedClient.instance;
  }

  private readonly feed = UpstoxLocalFeed.getInstance();

  private constructor() {}

  // ── Historical bars ─────────────────────────────────────────────────────────

  async getBars(
    symbol: string,
    tf: string,
    toSec: number,
    count?: number,
  ): Promise<BarsResponse> {
    const bars = await fetchUpstoxBars(symbol, tf, toSec, count);
    return { bars, noData: bars.length === 0 };
  }

  // ── Realtime candle subscription ────────────────────────────────────────────

  subscribeBars(
    symbol: string,
    tf: string,
    onBar: (bar: CompactBar) => void,
  ): () => void {
    const consumerId = nextConsumerId();
    return this.feed.subscribeBars(symbol, tf, onBar, consumerId);
  }

  // ── Realtime quote subscription ─────────────────────────────────────────────

  subscribeQuotes(
    symbols: string[],
    onQuote: (msg: QuoteUpdateMsg) => void,
  ): () => void {
    if (symbols.length === 0) return () => {};
    const consumerId = nextConsumerId();
    return this.feed.subscribeQuotes(symbols, onQuote, consumerId);
  }

  // ── DOM order book subscription ─────────────────────────────────────────────

  subscribeDom(
    symbol: string,
    onUpdate: (msg: DomUpdateMsg) => void,
  ): () => void {
    const consumerId = nextConsumerId();
    return this.feed.subscribeDom(symbol, onUpdate, consumerId);
  }

  // ── Feed status ─────────────────────────────────────────────────────────────

  getStatusState(): FeedStatusState {
    const s = this.feed.getStatus();
    return {
      status: s,
      hasReceivedUpdate: s === "connected",
      message: statusMessage(s),
    };
  }

  onStatusChange(cb: (state: FeedStatusState) => void): () => void {
    return this.feed.onStatusChange((s) => {
      cb({ status: s, hasReceivedUpdate: s === "connected", message: statusMessage(s) });
    });
  }
}

function statusMessage(s: UpstoxLocalStatus): string {
  switch (s) {
    case "no_token":     return "No Upstox token configured — add it in Settings → Upstox";
    case "connecting":   return "Connecting to Upstox feed…";
    case "connected":    return "Upstox feed connected";
    case "disconnected": return "Upstox feed disconnected — reconnecting…";
    case "error":        return "Upstox feed error — reconnecting…";
  }
}
