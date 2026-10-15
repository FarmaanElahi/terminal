/**
 * Client-Server WebSocket protocol for real-time chart data.
 * Purely focused on high-throughput streaming (get_bars, subscribe, unsubscribe).
 * Static metadata (symbols, calendar) is served over REST /api/chart/*.
 * Zero non-null assertions (!).
 */

import type { BarRange, OHLCV } from "./providers/types.js";

export type ClientChartMessage =
  | {
      readonly type: "get_bars";
      readonly req_id: string;
      readonly ticker: string;
      readonly timeframe: string;
      readonly range?: BarRange;
    }
  | {
      readonly type: "subscribe";
      readonly ticker: string;
      readonly timeframe: string;
    }
  | {
      readonly type: "unsubscribe";
      readonly ticker: string;
      readonly timeframe: string;
    }
  | {
      readonly type: "ping";
      readonly ts?: number;
    };

export type ServerChartMessage =
  | {
      readonly type: "bars";
      readonly req_id: string;
      readonly ticker: string;
      readonly timeframe: string;
      readonly bars: ReadonlyArray<OHLCV>;
    }
  | {
      readonly type: "bar_update";
      readonly ticker: string;
      readonly timeframe: string;
      readonly bar: OHLCV;
    }
  | {
      readonly type: "error";
      readonly req_id?: string;
      readonly message: string;
    }
  | {
      readonly type: "pong";
      readonly ts: number;
    };
