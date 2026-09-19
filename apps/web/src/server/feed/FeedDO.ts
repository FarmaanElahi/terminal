/**
 * FeedDO — Durable Object for the /feed WebSocket endpoint.
 *
 * Architecture:
 * - Client subscribes with { type: "subscribe", symbol: "NSE:INFY", resolution: "15" }
 * - DO resolves instrument key via UpstoxProvider, fetches historical candles
 * - DO sends candle batch back to client: { type: "bars", symbol, resolution, bars: RawBar[] }
 * - On unsubscribe or disconnect, subscription is cleaned up (no storage in DO)
 *
 * NO live streaming yet — historical candles only.
 * NO DO storage — fully stateless per connection.
 */
import type { Env } from "../env";
import type { SymbolManager } from "../symbols/SymbolManager";
import type { RawBar } from "../shared/market-data-provider";
import { UpstoxProvider } from "./upstox/UpstoxProvider";

// ─── Message shapes ────────────────────────────────────────────────────────────

export interface SubscribeMsg {
  type: "subscribe";
  chartId: string;
  symbol: string; // TradingView format: "NSE:INFY"
  resolution: string; // "1", "5", "15", "60", "D", "W"
  countBack: number;
  to: number; // Unix seconds — fetch up to this point
  firstDataRequest: boolean;
}

export interface UnsubscribeMsg {
  type: "unsubscribe";
  chartId: string;
}

type ClientMsg = SubscribeMsg | UnsubscribeMsg | { type: string };

interface BarsResponse {
  type: "bars";
  chartId: string;
  symbol: string;
  resolution: string;
  bars: RawBar[];
  noData: boolean;
}

interface ErrorResponse {
  type: "error";
  chartId: string;
  message: string;
}

// ─── Resolution helpers ────────────────────────────────────────────────────────

function parseResolution(resolution: string): {
  unit: string;
  interval: number;
  isDailyOrAbove: boolean;
} {
  const resUpper = resolution.toUpperCase().trim();
  if (resUpper === "D" || resUpper === "1D") {
    return { unit: "days", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "W" || resUpper === "1W") {
    return { unit: "weeks", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "M" || resUpper === "1M") {
    return { unit: "months", interval: 1, isDailyOrAbove: true };
  }
  let num = parseInt(resolution, 10);
  if (isNaN(num) || num <= 0) num = 1;
  return { unit: "minutes", interval: num, isDailyOrAbove: false };
}

function toDateString(toSec: number): string {
  const d = new Date(toSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// ─── Durable Object ────────────────────────────────────────────────────────────

export class FeedDO implements DurableObject {
  private readonly provider = new UpstoxProvider();
  private symbolManager: SymbolManager | null = null;

  constructor(
    _state: DurableObjectState,
    private readonly env: Env,
  ) {}

  /**
   * Inject the SymbolManager from the server. Called by the route handler before
   * upgrading to WebSocket.
   */
  setSymbolManager(sm: SymbolManager): void {
    this.symbolManager = sm;
  }

  async fetch(request: Request): Promise<Response> {
    const upgrade = request.headers.get("Upgrade");
    if (upgrade?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();

    server.addEventListener("message", (evt) => {
      void this.handleMessage(server, evt.data as string);
    });

    server.addEventListener("close", () => {
      // Nothing to clean up — no persistent state in DO
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  private async handleMessage(ws: WebSocket, raw: string): Promise<void> {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw) as ClientMsg;
    } catch {
      return;
    }

    if (msg.type === "subscribe") {
      await this.handleSubscribe(ws, msg as SubscribeMsg);
    }
    // unsubscribe is a no-op for now (no state to remove)
  }

  private async handleSubscribe(
    ws: WebSocket,
    msg: SubscribeMsg,
  ): Promise<void> {
    const { chartId, symbol, resolution, countBack, to } = msg;

    // Look up symbol metadata
    const sm = this.symbolManager;
    const symbolItem = sm ? sm.get(symbol) : undefined;
    if (!symbolItem) {
      const err: ErrorResponse = {
        type: "error",
        chartId,
        message: `Symbol not found: ${symbol}`,
      };
      ws.send(JSON.stringify(err));
      return;
    }

    // Resolve instrument key
    const instrumentKey = this.provider.resolveInstrumentKey(symbolItem);
    if (!instrumentKey) {
      const err: ErrorResponse = {
        type: "error",
        chartId,
        message: `Cannot resolve instrument key for: ${symbol}`,
      };
      ws.send(JSON.stringify(err));
      return;
    }

    const { unit, interval, isDailyOrAbove } = parseResolution(resolution);
    const toDate = toDateString(to);

    // Fetch historical candles
    const bars = await this.provider.fetchHistoricalCandles(
      instrumentKey,
      unit,
      interval,
      toDate,
      isDailyOrAbove,
      countBack,
      msg.firstDataRequest,
    );

    // Also fetch intraday candles if this is the first data request for a minute resolution
    let allBars = bars;
    if (msg.firstDataRequest && !isDailyOrAbove && this.provider.fetchIntradayCandles) {
      const intradayBars = await this.provider.fetchIntradayCandles(
        instrumentKey,
        unit,
        interval,
        isDailyOrAbove,
      );
      // Merge: intraday bars are more recent, use them to extend/replace latest
      const barMap = new Map<number, RawBar>();
      for (const b of bars) barMap.set(b.time, b);
      for (const b of intradayBars) barMap.set(b.time, b);
      allBars = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
    }

    const resp: BarsResponse = {
      type: "bars",
      chartId,
      symbol,
      resolution,
      bars: allBars,
      noData: allBars.length === 0,
    };

    try {
      ws.send(JSON.stringify(resp));
    } catch {
      // Client disconnected
    }
  }
}
