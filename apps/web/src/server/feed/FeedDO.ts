/**
 * FeedDO — Cloudflare Durable Object for the /feed WebSocket endpoint.
 *
 * Extends DurableObject from 'cloudflare:workers' per Cloudflare RPC / DO specification.
 *
 * Minimal contract:
 * - Client sends:  { type: "get_bars", symbol: "NSE:NIFTY", tf: "15", to: <unix_sec>, count?: number }
 * - Server replies: { type: "bars", symbol: "NSE:NIFTY", tf: "15", bars: CompactBar[], noData: boolean }
 *
 * Delegates candle fetching directly to UpstoxProvider.
 */
import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import type { CompactBar } from "../shared/market-data-provider";
import { SymbolManager } from "../symbols/SymbolManager";
import { UpstoxProvider } from "./upstox/UpstoxProvider";

export interface GetBarsClientMsg {
  type: "get_bars";
  symbol: string;
  tf: string;
  to: number; // Unix seconds
  count?: number;
  reqId?: number;
}

export interface BarsServerMsg {
  type: "bars";
  symbol: string;
  tf: string;
  bars: CompactBar[];
  noData: boolean;
  reqId?: number;
}

export class FeedDO extends DurableObject {
  private readonly provider = new UpstoxProvider();
  private readonly symbolManager: SymbolManager;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.symbolManager = new SymbolManager((this.env as Env)?.SYMBOLS_BUCKET);
    void this.symbolManager.loadFromR2();
  }

  /**
   * RPC method: can be called directly by Worker handlers via stub.getBars(...)
   */
  async getBars(
    symbol: string,
    tf: string,
    to: number,
    count?: number,
  ): Promise<CompactBar[]> {
    await this.symbolManager.loadFromR2();
    const symbolItem = this.symbolManager.get(symbol);
    return this.provider.fetchBars(
      {
        symbol,
        tf,
        toSec: to,
        count,
      },
      symbolItem,
    );
  }

  /**
   * HTTP / WebSocket fetch handler: handles WebSocket upgrade on /feed
   */
  override async fetch(request: Request): Promise<Response> {
    const upgrade = request.headers.get("Upgrade");
    if (upgrade?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Cloudflare Durable Object Hibernatable WebSocket message handler
   */
  override async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const raw =
      typeof message === "string" ? message : new TextDecoder().decode(message);
    await this.handleMessage(ws, raw);
  }

  override async webSocketClose(
    _ws: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    // Connection closed
  }

  private async handleMessage(ws: WebSocket, raw: string): Promise<void> {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg?.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
      await this.handleGetBars(ws, msg as GetBarsClientMsg);
    }
  }

  private async handleGetBars(
    ws: WebSocket,
    msg: GetBarsClientMsg,
  ): Promise<void> {
    const { symbol, tf, to, count } = msg;

    try {
      const bars = await this.getBars(symbol, tf, to, count);

      const resp: BarsServerMsg = {
        type: "bars",
        reqId: msg.reqId,
        symbol,
        tf,
        bars,
        noData: bars.length === 0,
      };

      ws.send(JSON.stringify(resp));
    } catch (err) {
      console.error("[FeedDO] Error fetching bars:", err);
      const resp: BarsServerMsg = {
        type: "bars",
        reqId: msg.reqId,
        symbol,
        tf,
        bars: [],
        noData: true,
      };
      try {
        ws.send(JSON.stringify(resp));
      } catch {}
    }
  }
}
