/**
 * Ref-counted quote subscription hub.
 *
 * Multiple sidepanel ports can subscribe to overlapping symbol sets. The hub
 * tracks per-symbol ref counts and only emits `subscribe`/`unsubscribe` to the
 * underlying WS client when a symbol crosses 0↔1. It also caches the last
 * quote so new subscribers get an immediate snapshot without waiting for the
 * next tick.
 *
 * The hub is oblivious to ports — the bus layer calls `subscribe(clientId, …)`
 * and `forwardQuote(symbol, data)` connects the WS into the hub.
 */

import type { QuoteData } from "../lib/protocol.js";
import type { ProxyClientMsg } from "./ws-client.js";

type ClientId = string;
type ProxySender = (msg: ProxyClientMsg) => void;

export interface QuoteEventHandler {
  (clientId: ClientId, symbol: string, data: QuoteData): void;
}

export class QuoteHub {
  /** symbol → set of clients currently subscribed */
  private readonly subs = new Map<string, Set<ClientId>>();
  /** last known quote per symbol, for snapshot-on-subscribe */
  private readonly lastQuote = new Map<string, QuoteData>();
  /** remembered client→symbol set for cleanup on disconnect */
  private readonly byClient = new Map<ClientId, Set<string>>();

  constructor(
    private readonly send: ProxySender,
    private readonly onQuote: QuoteEventHandler,
  ) {}

  /**
   * Subscribe a client to a batch of symbols.
   * New (across-all-clients) symbols are forwarded to the proxy.
   * For already-known symbols, a snapshot is delivered synchronously.
   */
  subscribe(clientId: ClientId, symbols: readonly string[]): void {
    let clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) {
      clientSet = new Set();
      this.byClient.set(clientId, clientSet);
    }
    const toForward: string[] = [];
    for (const symbol of symbols) {
      if (clientSet.has(symbol)) continue;
      clientSet.add(symbol);
      let symSubs = this.subs.get(symbol);
      if (symSubs === undefined) {
        symSubs = new Set();
        this.subs.set(symbol, symSubs);
        toForward.push(symbol);
      }
      symSubs.add(clientId);

      // Snapshot
      const cached = this.lastQuote.get(symbol);
      if (cached !== undefined) {
        try {
          this.onQuote(clientId, symbol, cached);
        } catch (err) {
          console.error("[terminal:quote-hub] snapshot handler threw:", err);
        }
      }
    }
    if (toForward.length > 0) {
      this.send({ type: "subscribe", symbols: toForward });
    }
  }

  unsubscribe(clientId: ClientId, symbols: readonly string[]): void {
    const clientSet = this.byClient.get(clientId);
    if (clientSet === undefined) return;
    const toForward: string[] = [];
    for (const symbol of symbols) {
      if (!clientSet.delete(symbol)) continue;
      const symSubs = this.subs.get(symbol);
      if (symSubs === undefined) continue;
      symSubs.delete(clientId);
      if (symSubs.size === 0) {
        this.subs.delete(symbol);
        toForward.push(symbol);
      }
    }
    if (toForward.length > 0) {
      this.send({ type: "unsubscribe", symbols: toForward });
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

  /** Forward a proxy quote to every subscribed client. */
  dispatchQuote(symbol: string, data: QuoteData): void {
    // Merge into cached snapshot so partial `quote_update`-style messages
    // accumulate over time. The proxy sends full snapshots today, but future
    // versions may trim to deltas.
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

  /** Called on WS reconnect to re-subscribe everything the hub still tracks. */
  rehydrate(): void {
    const all = [...this.subs.keys()];
    if (all.length > 0) this.send({ type: "subscribe", symbols: all });
  }

  /** Debug / health. */
  stats(): { symbols: number; clients: number } {
    return { symbols: this.subs.size, clients: this.byClient.size };
  }
}
