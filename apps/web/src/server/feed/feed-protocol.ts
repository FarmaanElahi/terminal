/**
 * WebSocket message protocol for /feed.
 * Supports historical bars, realtime candle streaming, and DOM depth.
 * Zero non-null assertions (!).
 */

import type { CompactBar } from "../shared/market-data-provider";

export interface DomDepthLevel {
  price: number;
  quantity: number;
}

export interface DomUpdateMsg {
  type: "dom_update";
  symbol: string;
  bids: DomDepthLevel[];
  asks: DomDepthLevel[];
  ltp?: number;
  cp?: number;
  ucl?: number;
  lcl?: number;
  totalBidQty?: number;
  totalAskQty?: number;
  ts: number;
}

export interface BarUpdateMsg {
  type: "bar_update";
  symbol: string;
  tf: string;
  bar: CompactBar;
}

export interface BarsServerMsg {
  type: "bars";
  reqId?: number;
  symbol: string;
  tf: string;
  bars: CompactBar[];
  noData: boolean;
}

export interface QuoteUpdateMsg {
  type: "quote_update";
  symbol: string;
  ltp: number;
  cp?: number;
  ch?: number;
  chp?: number;
  volume?: number;
  open?: number;
  high?: number;
  low?: number;
  ts: number;
}

// Client -> Server messages
export interface GetBarsClientMsg {
  type: "get_bars";
  reqId?: number;
  symbol: string;
  tf: string;
  to: number; // Unix seconds
  count?: number;
}

export interface SubBarsClientMsg {
  type: "sub_bars";
  symbol: string;
  tf: string;
}

export interface UnsubBarsClientMsg {
  type: "unsub_bars";
  symbol: string;
  tf: string;
}

export interface SubDomClientMsg {
  type: "sub_dom";
  symbol: string;
}

export interface UnsubDomClientMsg {
  type: "unsub_dom";
  symbol: string;
}

export interface SubQuotesClientMsg {
  type: "sub_quotes";
  symbols: string[];
}

export interface UnsubQuotesClientMsg {
  type: "unsub_quotes";
  symbols: string[];
}

export interface SubDebugClientMsg {
  type: "sub_debug";
}

export interface UnsubDebugClientMsg {
  type: "unsub_debug";
}

export interface SetDebugClientMsg {
  type: "set_debug";
  enabled: boolean;
}

export interface ReconnectFeedClientMsg {
  type: "reconnect_feed";
}

export type FeedClientMsg =
  | GetBarsClientMsg
  | SubBarsClientMsg
  | UnsubBarsClientMsg
  | SubDomClientMsg
  | UnsubDomClientMsg
  | SubQuotesClientMsg
  | UnsubQuotesClientMsg
  | SubDebugClientMsg
  | UnsubDebugClientMsg
  | SetDebugClientMsg
  | ReconnectFeedClientMsg;

export type FeedConnectionStatus =
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export interface FeedStatusServerMsg {
  type: "feed_status";
  status: FeedConnectionStatus;
  message?: string;
  hasData?: boolean;
  ts: number;
}

export type FeedDebugLevel = "info" | "warn" | "error" | "success";

export type FeedDebugStage =
  | "token"
  | "auth"
  | "connection"
  | "close"
  | "heartbeat"
  | "subscription"
  | "data"
  | "client";

export interface FeedDebugEvent {
  id: string;
  ts: number;
  level: FeedDebugLevel;
  stage: FeedDebugStage;
  summary: string;
  detail?: string;
  diagnosis?: string;
  data?: Record<string, unknown>;
}

export interface FeedDebugServerMsg {
  type: "feed_debug";
  event: FeedDebugEvent;
}

export interface FeedDebugHistoryServerMsg {
  type: "feed_debug_history";
  events: FeedDebugEvent[];
}

export type FeedServerMsg =
  | BarsServerMsg
  | BarUpdateMsg
  | DomUpdateMsg
  | QuoteUpdateMsg
  | FeedStatusServerMsg
  | FeedDebugServerMsg
  | FeedDebugHistoryServerMsg;
