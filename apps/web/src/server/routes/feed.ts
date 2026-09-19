/**
 * /feed — WebSocket feed endpoint.
 * Handles WebSocket directly using Cloudflare Workers WebSocketPair,
 * eliminating the Durable Object free tier duration limit error.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { UpstoxProvider } from "../feed/upstox/UpstoxProvider";
import { SymbolManager } from "../symbols/SymbolManager";
import type { BarsServerMsg, GetBarsClientMsg } from "../feed/FeedDO";

const feedRoute = new Hono<{ Bindings: Env }>();

let cachedSymbolManager: SymbolManager | null = null;
const provider = new UpstoxProvider();

feedRoute.get("/", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }

  const { 0: client, 1: server } = new WebSocketPair();

  if (!cachedSymbolManager) {
    cachedSymbolManager = new SymbolManager(c.env.SYMBOLS_BUCKET);
  }
  const symbolManager = cachedSymbolManager;
  void symbolManager.loadFromR2();

  server.accept();

  server.addEventListener("message", async (event: MessageEvent) => {
    let msg: Partial<GetBarsClientMsg> | null = null;
    try {
      const raw =
        typeof event.data === "string"
          ? event.data
          : new TextDecoder().decode(event.data as ArrayBuffer);
      msg = JSON.parse(raw) as Partial<GetBarsClientMsg>;

      if (msg?.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
        const symbolItem = symbolManager.get(msg.symbol);
        const bars = await provider.fetchBars(
          {
            symbol: msg.symbol,
            tf: msg.tf,
            toSec: msg.to,
            count: msg.count,
          },
          symbolItem,
        );

        const resp: BarsServerMsg = {
          type: "bars",
          symbol: msg.symbol,
          tf: msg.tf,
          bars,
          noData: bars.length === 0,
        };

        server.send(JSON.stringify(resp));
      }
    } catch (err) {
      console.error("[feed] Error handling message:", err);
      try {
        const errorResp: BarsServerMsg = {
          type: "bars",
          symbol: msg?.symbol ?? "",
          tf: msg?.tf ?? "",
          bars: [],
          noData: true,
        };
        server.send(JSON.stringify(errorResp));
      } catch {}
    }
  });

  return new Response(null, {
    status: 101,
    webSocket: client,
  });
});

export default feedRoute;
