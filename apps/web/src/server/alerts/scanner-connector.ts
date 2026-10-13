/**
 * ScannerConnector — DO-to-DO WebSocket manager between AlertsDO and ScannerDO.
 * Streams real-time ticks from ScannerDO's LiveTickService into AlertsDO.
 */

import type { Env } from "../env.js";

export type TickCallback = (symbol: string, ltp: number, ltq: number, timestamp: number) => void;

export class ScannerConnector {
  private sockets = new Map<string, WebSocket>();
  private activeSubscriptions = new Map<string, Set<string>>(); // market -> Set of symbols
  private onTickCallback: TickCallback | null = null;
  private isConnected = false;

  constructor(private readonly env: Env) {}

  setTickCallback(cb: TickCallback): void {
    this.onTickCallback = cb;
  }

  /**
   * Synchronizes subscribed symbols with ScannerDO.
   * Connects if not already connected and sends subscribe/unsubscribe deltas.
   */
  async syncSubscriptions(requiredSymbols: Set<string>): Promise<void> {
    this.isConnected = true;
    // Group symbols by market: India (NSE/BSE) vs US
    const symbolsByMarket = new Map<string, Set<string>>();
    for (const sym of requiredSymbols) {
      const market = sym.startsWith("NASDAQ:") || sym.startsWith("NYSE:") ? "us" : "india";
      let set = symbolsByMarket.get(market);
      if (!set) {
        set = new Set();
        symbolsByMarket.set(market, set);
      }
      set.add(sym);
    }

    // Ensure connection and sync for each market
    const allMarkets = new Set([...symbolsByMarket.keys(), ...this.activeSubscriptions.keys()]);
    for (const market of allMarkets) {
      const nextSymbols = symbolsByMarket.get(market) ?? new Set();
      const currentSymbols = this.activeSubscriptions.get(market) ?? new Set();

      const toAdd = [...nextSymbols].filter((s) => !currentSymbols.has(s));
      const toRemove = [...currentSymbols].filter((s) => !nextSymbols.has(s));

      if (nextSymbols.size === 0) {
        this.disconnectMarket(market);
        continue;
      }

      let ws: WebSocket | null = this.sockets.get(market) ?? null;
      if (!ws || ws.readyState !== 1) { // 1 = OPEN
        ws = await this.connectMarket(market);
      }

      if (ws && ws.readyState === 1) {
        if (toAdd.length > 0) {
          ws.send(JSON.stringify({ type: "subscribe_ticks", symbols: toAdd }));
        }
        if (toRemove.length > 0) {
          ws.send(JSON.stringify({ type: "unsubscribe_ticks", symbols: toRemove }));
        }
        this.activeSubscriptions.set(market, new Set(nextSymbols));
      }
    }
  }

  private async connectMarket(market: string): Promise<WebSocket | null> {
    try {
      const stub = this.env.SCANNER_DO.get(this.env.SCANNER_DO.idFromName(`market:${market}`));
      const res = await stub.fetch("http://scanner/ws", {
        headers: { Upgrade: "websocket" },
      });

      const ws = res.webSocket;
      if (!ws) {
        console.error(`[ScannerConnector] Failed to get WebSocket from ScannerDO for market:${market}`);
        return null;
      }

      ws.accept();
      this.sockets.set(market, ws);

      ws.addEventListener("message", (event) => {
        try {
          const raw = typeof event.data === "string" ? JSON.parse(event.data) : null;
          if (raw?.type === "tick" && raw.symbol && Array.isArray(raw.tick)) {
            const [ts, ltp, ltq] = raw.tick as [number, number, number];
            if (typeof ltp === "number") {
              this.onTickCallback?.(raw.symbol, ltp, ltq ?? 0, ts ?? Date.now());
            }
          }
        } catch (err) {
          console.error("[ScannerConnector] Error parsing tick message:", err);
        }
      });

      ws.addEventListener("close", () => {
        this.sockets.delete(market);
        // If still supposed to be connected and we have symbols, attempt reconnect after backoff
        if (this.isConnected && (this.activeSubscriptions.get(market)?.size ?? 0) > 0) {
          setTimeout(() => {
            if (this.isConnected) {
              const syms = this.activeSubscriptions.get(market);
              if (syms && syms.size > 0) {
                void this.syncSubscriptions(new Set([...syms]));
              }
            }
          }, 1500);
        }
      });

      ws.addEventListener("error", (err) => {
        console.error(`[ScannerConnector] Socket error for market:${market}:`, err);
      });

      return ws;
    } catch (err) {
      console.error(`[ScannerConnector] Failed to connect to ScannerDO market:${market}:`, err);
      return null;
    }
  }

  private disconnectMarket(market: string): void {
    const ws = this.sockets.get(market);
    if (ws) {
      try {
        ws.close(1000, "Normal closure");
      } catch {}
      this.sockets.delete(market);
    }
    this.activeSubscriptions.delete(market);
  }

  /**
   * Shuts down all DO-to-DO WebSocket connections when AlertsDO enters hibernation.
   */
  disconnectAll(): void {
    this.isConnected = false;
    for (const [market, ws] of this.sockets.entries()) {
      try {
        ws.close(1000, "Hibernating");
      } catch {}
    }
    this.sockets.clear();
    this.activeSubscriptions.clear();
  }
}
