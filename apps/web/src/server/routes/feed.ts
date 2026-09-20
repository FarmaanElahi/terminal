/**
 * /feed — WebSocket upgrade for historical and intraday candle feeds.
 * Uses Hono's official upgradeWebSocket helper for Cloudflare Workers (standard Worker WebSocket).
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import { upgradeWebSocket } from "hono/cloudflare-workers";
import type { Env } from "../env";
import { UpstoxProvider } from "../feed/upstox/UpstoxProvider";
import { SymbolManager } from "../symbols/SymbolManager";
import type { BarsServerMsg, GetBarsClientMsg } from "../feed/FeedDO";

const feedRoute = new Hono<{ Bindings: Env }>();

let cachedSymbolManager: SymbolManager | null = null;
const provider = new UpstoxProvider();

feedRoute.get(
  "/",
  upgradeWebSocket((c) => {
    if (!cachedSymbolManager) {
      cachedSymbolManager = new SymbolManager(c.env.SYMBOLS_BUCKET);
    }
    const symbolManager = cachedSymbolManager;
    void symbolManager.loadFromR2();

    return {
      async onMessage(event, ws) {
        let msg: Partial<GetBarsClientMsg> | null = null;
        try {
          const raw =
            typeof event.data === "string"
              ? event.data
              : new TextDecoder().decode(event.data as ArrayBuffer);
          msg = JSON.parse(raw) as Partial<GetBarsClientMsg>;

          if (msg?.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
            await symbolManager.loadFromR2();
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
              reqId: msg.reqId,
              symbol: msg.symbol,
              tf: msg.tf,
              bars,
              noData: bars.length === 0,
            };

            ws.send(JSON.stringify(resp));
          }
        } catch (err) {
          console.error("[feed] Error processing WebSocket message:", err);
          try {
            const errorResp: BarsServerMsg = {
              type: "bars",
              reqId: msg?.reqId,
              symbol: msg?.symbol ?? "",
              tf: msg?.tf ?? "",
              bars: [],
              noData: true,
            };
            ws.send(JSON.stringify(errorResp));
          } catch {}
        }
      },
      onClose() {
        // Connection closed cleanly
      },
      onError(err) {
        console.warn("[feed] WebSocket error:", err);
      },
    };
  }),
);

export default feedRoute;
