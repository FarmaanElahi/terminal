/**
 * Ref-counted quote subscription hub with dual-provider routing.
 *
 * Supports two upstreams:
 *   1. **Upstox V3 Market Data Feed** (realtime, sub-second ticks for
 *      Indian equities and indices via `UpstoxQuoteProvider`).
 *   2. **TradingView WebSocket Proxy** (fallback for foreign symbols or
 *      when Upstox token is not configured).
 *
 * Multiple sidepanel ports can subscribe to overlapping symbol sets. The hub
 * tracks per-symbol ref counts, caches the latest quote snapshot, and routes
 * each symbol to the appropriate upstream.
 *
 * It also includes an `unsubscribeGraceMs` buffer so fast virtual scrolling
 * in the screener table doesn't churn WebSocket connections upstream.
 */

import type { QuoteData } from "../lib/protocol.js";
import type { SymbolHint, UpstoxQuoteProvider } from "./upstox/upstox-quote-provider.js";
import type { ProxyClientMsg } from "./ws-client.js";

type ClientId = string;
type ProxySender = (msg: ProxyClientMsg) => void;

export interface QuoteEventHandler {
  (clientId: ClientId, symbol: string, data: QuoteData): void;
}

const DEFAULT_UNSUBSCRIBE_GRACE_MS = 5000;

export class QuoteHub {
  /** symbol → set of clients currently subscribed */
  private readonly subs = new Map<string, Set<ClientId>>();
  /** last known quote per symbol, for snapshot-on-subscribe */
  private readonly lastQuote = new Map<string, QuoteData>();
  /** remembered client→symbol set for cleanup on disconnect */
  private readonly byClient = new Map<ClientId, Set<string>>();

  /** symbol → upstream provider currently handling it ("upstox" | "tv") */
  private readonly symbolSource = new Map<string, "upstox" | "tv">();
  /** symbol → grace timer for deferred unsubscribe */
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private upstoxActive = false;
  private upstoxProvider?: UpstoxQuoteProvider;
  private readonly unsubscribeGraceMs: number;

  constructor(
    private readonly send: ProxySender,
    private readonly onQuote: QuoteEventHandler,
    opts?: {
      upstoxProvider?: UpstoxQuoteProvider;
      upstoxActive?: boolean;
      unsubscribeGraceMs?: number;
    },
  ) {
    this.upstoxProvider = opts?.upstoxProvider;
    this.upstoxActive = opts?.upstoxActive ?? false;
    this.unsubscribeGraceMs = opts?.unsubscribeGraceMs ?? DEFAULT_UNSUBSCRIBE_GRACE_MS;
  }

  setUpstoxProvider(provider: UpstoxQuoteProvider): void {
    this.upstoxProvider = provider;
    this.reEvaluateRouting();
  }

  setUpstoxActive(active: boolean): void {
    if (this.upstoxActive === active) return;
    this.upstoxActive = active;
    this.reEvaluateRouting();
  }

  /**
   * Subscribe a client to a batch of symbols with optional metadata hints.
   * New (across-all-clients) symbols are routed to Upstox (if eligible and active)
   * or forwarded to the TradingView proxy.
   * For already-known symbols, a cached snapshot is delivered immediately.
   */
  subscribe(
    clientId: ClientId,
    symbols: readonly string[],
    hints?: Record<string, SymbolHint>,
  ): void {
    let clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.byClient.set(clientId, clientSet);
    }

    const tvToForward: string[] = [];

    for (const rawSymbol of symbols) {
      const symbol = rawSymbol.trim();
      this.cancelGrace(symbol);

      if (clientSet.has(symbol)) continue;
      clientSet.add(symbol);

      let symSubs = this.subs.get(symbol);
      const isFirst = symSubs === undefined || symSubs.size === 0;

      if (symSubs === undefined) {
        symSubs = new Set();
        this.subs.set(symbol, symSubs);
      }
      symSubs.add(clientId);

      // Snapshot delivery
      const cached = this.lastQuote.get(symbol);
      if (cached !== undefined) {
        try {
          this.onQuote(clientId, symbol, cached);
        } catch (err) {
          console.error("[terminal:quote-hub] snapshot handler threw:", err);
        }
      }

      if (isFirst) {
        const hint = hints?.[symbol];
        const canUseUpstox =
          this.upstoxActive &&
          this.upstoxProvider !== undefined &&
          this.upstoxProvider.canHandle(symbol, hint);

        if (canUseUpstox) {
          const ok = this.upstoxProvider!.subscribe(symbol, hint);
          if (ok) {
            this.symbolSource.set(symbol, "upstox");
          } else {
            this.symbolSource.set(symbol, "tv");
            tvToForward.push(symbol);
          }
        } else {
          this.symbolSource.set(symbol, "tv");
          tvToForward.push(symbol);
        }
      }
    }

    if (tvToForward.length > 0) {
      this.send({ type: "subscribe", symbols: tvToForward });
    }
  }

  /**
   * Unsubscribe a client from symbols.
   * Symbols reaching 0 active clients are deferred via an unsubscribe grace timer
   * to eliminate scroll churn.
   */
  unsubscribe(clientId: ClientId, symbols: readonly string[]): void {
    const clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) return;

    for (const rawSymbol of symbols) {
      const symbol = rawSymbol.trim();
      if (!clientSet.delete(symbol)) continue;

      const symSubs = this.subs.get(symbol);
      if (symSubs === undefined) continue;

      symSubs.delete(clientId);
      if (symSubs.size === 0) {
        this.scheduleGrace(symbol);
      }
    }

    if (clientSet.size === 0) this.byClient.delete(clientId);
  }

  /**
   * Drop every subscription belonging to `clientId`. Called by the bus when a
   * port disconnects.
   */
  dropClient(clientId: ClientId): void {
    const symbols = this.byClient.get(clientId);
    if (symbols === undefined) return;
    this.unsubscribe(clientId, [...symbols]);
  }

  /**
   * Forward a quote tick (from either Upstox or TradingView proxy) to every
   * subscribed client.
   */
  dispatchQuote(symbol: string, data: QuoteData): void {
    const prev = this.lastQuote.get(symbol);
    const merged: QuoteData = prev ? { ...prev, ...data } : { ...data };
    this.lastQuote.set(symbol, merged);

    const subs = this.subs.get(symbol);
    if (subs === undefined) return;

    for (const clientId of subs) {
      try {
        this.onQuote(clientId, symbol, merged);
      } catch (err) {
        console.error("[terminal:quote-hub] dispatch handler threw:", err);
      }
    }
  }

  /** Called on WS reconnect to re-subscribe everything the hub still tracks on TV. */
  rehydrate(): void {
    const tvSymbols: string[] = [];
    for (const [symbol, source] of this.symbolSource) {
      if (source === "tv" && (this.subs.get(symbol)?.size ?? 0) > 0) {
        tvSymbols.push(symbol);
      }
    }
    if (tvSymbols.length > 0) {
      this.send({ type: "subscribe", symbols: tvSymbols });
    }
  }

  /** Debug / health. */
  stats(): {
    symbols: number;
    clients: number;
    upstoxSymbols: number;
    tvSymbols: number;
    upstoxActive: boolean;
  } {
    let upstoxCount = 0;
    let tvCount = 0;
    for (const src of this.symbolSource.values()) {
      if (src === "upstox") upstoxCount++;
      else if (src === "tv") tvCount++;
    }
    return {
      symbols: this.subs.size,
      clients: this.byClient.size,
      upstoxSymbols: upstoxCount,
      tvSymbols: tvCount,
      upstoxActive: this.upstoxActive,
    };
  }

  // --- Internal Routing & Grace Management ---

  private scheduleGrace(symbol: string): void {
    this.cancelGrace(symbol);
    const timer = setTimeout(() => {
      this.graceTimers.delete(symbol);
      if ((this.subs.get(symbol)?.size ?? 0) > 0) return;
      this.detach(symbol);
    }, this.unsubscribeGraceMs);
    this.graceTimers.set(symbol, timer);
  }

  private cancelGrace(symbol: string): void {
    const t = this.graceTimers.get(symbol);
    if (t !== undefined) {
      clearTimeout(t);
      this.graceTimers.delete(symbol);
    }
  }

  private detach(symbol: string): void {
    const source = this.symbolSource.get(symbol);
    this.subs.delete(symbol);
    this.symbolSource.delete(symbol);

    if (source === "upstox") {
      this.upstoxProvider?.unsubscribe(symbol);
    } else if (source === "tv") {
      this.send({ type: "unsubscribe", symbols: [symbol] });
    }
  }

  private reEvaluateRouting(): void {
    const toUnsubTv: string[] = [];
    const toSubTv: string[] = [];

    for (const [symbol, subs] of this.subs) {
      if (subs.size === 0) continue;
      const currentSource = this.symbolSource.get(symbol);
      const canUseUpstox =
        this.upstoxActive &&
        this.upstoxProvider !== undefined &&
        this.upstoxProvider.canHandle(symbol);

      if (canUseUpstox && currentSource !== "upstox") {
        if (currentSource === "tv") toUnsubTv.push(symbol);
        this.upstoxProvider?.subscribe(symbol);
        this.symbolSource.set(symbol, "upstox");
      } else if (!canUseUpstox && currentSource === "upstox") {
        this.upstoxProvider?.unsubscribe(symbol);
        this.symbolSource.set(symbol, "tv");
        toSubTv.push(symbol);
      }
    }

    if (toUnsubTv.length > 0) {
      this.send({ type: "unsubscribe", symbols: toUnsubTv });
    }
    if (toSubTv.length > 0) {
      this.send({ type: "subscribe", symbols: toSubTv });
    }
  }
}
