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

export type FeedClientMsg =
  | GetBarsClientMsg
  | SubBarsClientMsg
  | UnsubBarsClientMsg
  | SubDomClientMsg
  | UnsubDomClientMsg;

export type FeedServerMsg = BarsServerMsg | BarUpdateMsg | DomUpdateMsg;
