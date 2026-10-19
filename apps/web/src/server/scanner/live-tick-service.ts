/**
 * LiveTickService — Real-time trade tick router.
 * Dispatches raw incoming ticks directly from Upstox feed to client WebSockets.
 * Format: [timestamp, ltp, ltq]
 * Zero REST calls, zero MatrixStore reads, zero candle building.
 * Zero non-null assertions (!).
 */

export type TickTuple = [timestamp: number, ltp: number, ltq: number];

export interface ClientTickSubscription {
  readonly ws: WebSocket;
  readonly subId: string;
}

export class LiveTickService {
  // Key: symbol (e.g. "NSE:INFY") -> Set of active client subscriptions
  private readonly symbolSubscriptions = new Map<string, Set<ClientTickSubscription>>();
  // Reverse index: ws -> Set of symbols subscribed
  private readonly socketSubscriptions = new Map<WebSocket, Set<string>>();

  get activeSymbolsCount(): number {
    return this.symbolSubscriptions.size;
  }

  /**
   * Total symbol subscriptions across all sockets. Used as part of the feed
   * demand check: a tick-only listener still needs the market feed running.
   */
  get activeSubscriptionCount(): number {
    let total = 0;
    for (const symbols of this.socketSubscriptions.values()) {
      total += symbols.size;
    }
    return total;
  }

  /**
   * Subscribes a client WebSocket to real-time ticks for a symbol.
   */
  subscribe(ws: WebSocket, symbol: string, subId = "default"): void {
    let subSet = this.symbolSubscriptions.get(symbol);
    if (!subSet) {
      subSet = new Set();
      this.symbolSubscriptions.set(symbol, subSet);
    }

    // Replace existing subscription for this ws and subId if any
    for (const existing of subSet) {
      if (existing.ws === ws && existing.subId === subId) {
        subSet.delete(existing);
        break;
      }
    }
    subSet.add({ ws, subId });

    let syms = this.socketSubscriptions.get(ws);
    if (!syms) {
      syms = new Set();
      this.socketSubscriptions.set(ws, syms);
    }
    syms.add(symbol);
  }

  /**
   * Unsubscribes a client WebSocket from a symbol or specific subId.
   */
  unsubscribe(ws: WebSocket, symbol?: string, subId?: string): void {
    if (symbol) {
      const subSet = this.symbolSubscriptions.get(symbol);
      if (subSet) {
        for (const sub of subSet) {
          if (sub.ws === ws && (!subId || sub.subId === subId)) {
            subSet.delete(sub);
          }
        }
        if (subSet.size === 0) {
          this.symbolSubscriptions.delete(symbol);
        }
      }
      const syms = this.socketSubscriptions.get(ws);
      if (syms) {
        syms.delete(symbol);
        if (syms.size === 0) {
          this.socketSubscriptions.delete(ws);
        }
      }
    } else {
      this.removeSocket(ws);
    }
  }

  /**
   * Dispatches an incoming trade tick to all active subscribers of the symbol.
   * Format: [timestamp, ltp, ltq]
   */
  dispatchTick(symbol: string, tick: { ltp: number; ltq: number; ltt?: number }): void {
    const subSet = this.symbolSubscriptions.get(symbol);
    if (!subSet || subSet.size === 0) return;

    let timestampMs = Date.now();
    if (typeof tick.ltt === "number" && tick.ltt > 0) {
      timestampMs = tick.ltt > 1e11 ? tick.ltt : tick.ltt * 1000;
    }

    const tuple: TickTuple = [timestampMs, tick.ltp, tick.ltq];
    const payload = JSON.stringify({
      type: "tick",
      symbol,
      tick: tuple,
    });

    for (const sub of subSet) {
      this.sendSafe(sub.ws, payload);
    }
  }

  /**
   * Removes all subscriptions associated with a disconnected socket.
   */
  removeSocket(ws: WebSocket): void {
    const syms = this.socketSubscriptions.get(ws);
    if (syms) {
      for (const symbol of syms) {
        const subSet = this.symbolSubscriptions.get(symbol);
        if (subSet) {
          for (const sub of subSet) {
            if (sub.ws === ws) {
              subSet.delete(sub);
            }
          }
          if (subSet.size === 0) {
            this.symbolSubscriptions.delete(symbol);
          }
        }
      }
      this.socketSubscriptions.delete(ws);
    }
  }

  private sendSafe(ws: WebSocket, payload: string): void {
    try {
      if (ws.readyState === 1) { // 1 = OPEN
        ws.send(payload);
      }
    } catch {}
  }
}
