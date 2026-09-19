/**
 * FeedDO — Durable Object for the /feed WebSocket endpoint.
 *
 * Minimal contract:
 * - Client sends:  { type: "get_bars", symbol: "NSE:NIFTY", tf: "15", to: <unix_sec>, count?: number }
 * - Server replies: { type: "bars", symbol: "NSE:NIFTY", tf: "15", bars: CompactBar[], noData: boolean }
 *
 * Fully stateless per connection, delegates directly to UpstoxProvider.
 */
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
}

export interface BarsServerMsg {
  type: "bars";
  symbol: string;
  tf: string;
  bars: CompactBar[];
  noData: boolean;
}

export class FeedDO implements DurableObject {
  private readonly provider = new UpstoxProvider();
  private readonly symbolManager: SymbolManager;

  constructor(
    _state: DurableObjectState,
    private readonly env: Env,
  ) {
    this.symbolManager = new SymbolManager(this.env?.SYMBOLS_BUCKET);
    void this.symbolManager.loadFromR2();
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

    return new Response(null, { status: 101, webSocket: client });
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
      const symbolItem = this.symbolManager.get(symbol);
      const bars = await this.provider.fetchBars(
        {
          symbol,
          tf,
          toSec: to,
          count,
        },
        symbolItem,
      );

      const resp: BarsServerMsg = {
        type: "bars",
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
