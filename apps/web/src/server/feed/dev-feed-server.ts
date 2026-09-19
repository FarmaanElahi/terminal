/**
 * dev-feed-server — Local Node.js WebSocket handler for `vite dev`.
 * Uses the exact same UpstoxProvider and SymbolManager as FeedDO,
 * so the client /feed WebSocket contract behaves identically in dev.
 */
import type { WebSocket as WsWebSocket } from "ws";
import { UpstoxProvider } from "./upstox/UpstoxProvider";
import { SymbolManager } from "../symbols/SymbolManager";
import type { GetBarsClientMsg, BarsServerMsg } from "./FeedDO";

export function createDevFeedHandler() {
  const provider = new UpstoxProvider();
  const symbolManager = new SymbolManager();

  return function handleConnection(ws: WsWebSocket) {
    ws.on("message", async (data: Buffer | string) => {
      let msg: any;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }

      if (msg?.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
        const { symbol, tf, to, count } = msg as GetBarsClientMsg;
        try {
          const symbolItem = symbolManager.get(symbol);
          const bars = await provider.fetchBars(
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

          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(resp));
          }
        } catch (err) {
          console.error("[dev-feed] Error fetching bars:", err);
          const resp: BarsServerMsg = {
            type: "bars",
            symbol,
            tf,
            bars: [],
            noData: true,
          };
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(resp));
          }
        }
      }
    });
  };
}
