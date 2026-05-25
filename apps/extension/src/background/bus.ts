/**
 * chrome.runtime.Port bus — the single entry point for sidepanel ↔ SW
 * communication. One `Client` per connected port.
 *
 * - Incoming `ClientMsg` is dispatched to `QuoteHub`, `ChartHub`, or a direct
 *   HTTP call (symbol search).
 * - Outgoing `ServerMsg` is pushed via `client.post()`, which catches the
 *   "port disconnected" error that fires if the sidepanel closed between the
 *   event firing and this write.
 * - On port disconnect, the client is dropped from both hubs so stale
 *   subscriptions don't pile up.
 */

import {
  PORT_NAME,
  httpOriginFromWs,
  type ClientMsg,
  type QuoteData,
  type ScanQuery,
  type ScanResponse,
  type ServerMsg,
  type SymbolHit,
  type WsStatus,
} from "../lib/protocol.js";
import type { BarStreamHub } from "./bar-stream-hub.js";
import type { ChartHub, ChartResult } from "./chart-hub.js";
import type { KiteHub } from "./kite-hub.js";
import type { QuoteHub } from "./quote-hub.js";
import type { UpstoxBarsHub } from "./upstox/upstox-bars-hub.js";
import {
  fetchDailyBarsForBucket,
  fetchTodayDailyBar,
  fetchTodayMinuteBars,
  fetchUpstoxMarketQuote,
} from "./upstox/upstox-rest.js";
import type { WsClient } from "./ws-client.js";

interface Client {
  readonly id: string;
  readonly port: chrome.runtime.Port;
  post(msg: ServerMsg): void;
}

export interface BusDeps {
  ws: WsClient;
  quoteHub: QuoteHub;
  chartHub: ChartHub;
  barStreamHub: BarStreamHub;
  kiteHub: KiteHub;
  upstoxBarsHub: UpstoxBarsHub;
  /** Looks up the current WS status (source of truth lives in ws-client). */
  getWsStatus: () => WsStatus;
  /**
   * Expose a hook for the boot layer to change the WS URL; the bus surfaces
   * `set-ws-url` to the sidepanel.
   */
  setWsUrl: (url: string) => void;
  /** Hand the SW a fresh Upstox access token (or null to clear). */
  setUpstoxToken: (token: string | null) => void;
}

export class Bus {
  private readonly clients = new Map<string, Client>();
  private nextClientSeq = 1;
  /** Mirror of the Upstox access token plumbed in via `upstox-set-token`.
   *  Kept here so REST handlers that need Bearer auth (e.g. the full-quote
   *  fetch) don't have to reach into `UpstoxBarsHub`. */
  private upstoxToken: string | null = null;

  constructor(private readonly deps: BusDeps) {
    chrome.runtime.onConnect.addListener(this.onConnect.bind(this));
    // TV content scripts (in any tradingview.com tab) talk to us via
    // chrome.runtime.sendMessage. We sniff for the bridge events the MAIN
    // script emits and broadcast them to every connected sidepanel client
    // as a typed `tv-symbol-changed` ServerMsg.
    chrome.runtime.onMessage.addListener((rawMessage) => {
      if (rawMessage === null || typeof rawMessage !== "object") return;
      const m = rawMessage as { type?: unknown; payload?: unknown };
      if (m.type === "symbolChanged" && typeof m.payload === "object" && m.payload !== null) {
        const symbol = (m.payload as { symbol?: unknown }).symbol;
        if (typeof symbol === "string" && symbol.length > 0) {
          this.broadcast({ t: "tv-symbol-changed", symbol });
        }
      }
    });
  }

  /** Broadcast to every client — used for ws-status changes. */
  broadcast(msg: ServerMsg): void {
    for (const client of this.clients.values()) client.post(msg);
  }

  /** Send to exactly one client — used for targeted quote / bars-result. */
  sendTo(clientId: string, msg: ServerMsg): void {
    this.clients.get(clientId)?.post(msg);
  }

  private onConnect(port: chrome.runtime.Port): void {
    if (port.name !== PORT_NAME) return;
    const id = `c${this.nextClientSeq++}`;
    const client: Client = {
      id,
      port,
      post: (msg) => {
        try {
          port.postMessage(msg);
        } catch (err) {
          // Port disconnected between message dispatch and send — ignore.
          if (
            !(err instanceof Error) ||
            !/disconnected port/i.test(err.message)
          ) {
            console.warn(`[terminal:bus] post(${id}) failed:`, err);
          }
        }
      },
    };
    this.clients.set(id, client);

    // Immediate status snapshot so the UI doesn't flash "disconnected" during
    // the first connection.
    client.post({ t: "ws-status", status: this.deps.getWsStatus() });

    port.onMessage.addListener((raw) => this.dispatch(client, raw as ClientMsg));
    port.onDisconnect.addListener(() => {
      this.clients.delete(id);
      this.deps.quoteHub.dropClient(id);
      this.deps.chartHub.dropClient(id);
      this.deps.barStreamHub.dropClient(id);
      this.deps.kiteHub.dropClient(id);
      this.deps.upstoxBarsHub.dropClient(id);
    });
  }

  private dispatch(client: Client, msg: ClientMsg): void {
    switch (msg.t) {
      case "sub":
        this.deps.quoteHub.subscribe(client.id, msg.symbols);
        return;
      case "unsub":
        this.deps.quoteHub.unsubscribe(client.id, msg.symbols);
        return;
      case "bars":
        this.deps.chartHub.createChart(
          client.id,
          msg.reqId,
          msg.symbol,
          msg.resolution,
          msg.count,
        );
        return;
      case "more-bars":
        this.deps.chartHub.loadMore(
          client.id,
          msg.reqId,
          msg.chartId,
          msg.count,
        );
        return;
      case "close-chart":
        this.deps.chartHub.closeChart(client.id, msg.chartId);
        return;
      case "search":
        void this.handleSearch(client, msg.reqId, msg.query, msg.limit);
        return;
      case "scan":
        void this.handleScan(client, msg.reqId, msg.query);
        return;
      case "sub-bars":
        this.deps.barStreamHub.subscribe(
          client.id,
          msg.reqId,
          msg.symbol,
          msg.resolution,
          msg.count,
        );
        return;
      case "unsub-bars":
        this.deps.barStreamHub.unsubscribe(client.id, msg.symbol, msg.resolution);
        return;
      case "ws-status-query":
        client.post({ t: "ws-status", status: this.deps.getWsStatus() });
        return;
      case "set-ws-url":
        this.deps.setWsUrl(msg.url);
        return;
      case "tv-change-symbol":
        // Fan out to every tradingview.com tab. The isolated-world content
        // script forwards via window.postMessage to the MAIN-world script,
        // which calls TradingViewApi.changeSymbol(...).
        console.log(`[terminal:bus] tv-change-symbol → ${msg.symbol}`);
        void this.broadcastToTvTabs({
          type: "changeSymbol",
          payload: { symbol: msg.symbol },
          destination: "page",
        });
        return;
      case "kite-sub-orders":
        void this.deps.kiteHub.subOrders(client.id, msg.accountId);
        return;
      case "kite-unsub-orders":
        this.deps.kiteHub.unsubOrders(client.id, msg.accountId);
        return;
      case "kite-rest":
        void this.handleKiteRest(client, msg.reqId, msg.accountId, msg.op, msg.payload);
        return;
      case "kite-verify":
        void this.handleKiteVerify(client, msg.reqId, msg.accountId);
        return;
      case "kite-refresh-accounts":
        // No-op at the SW level — the hub watches chrome.storage.onChanged.
        return;
      case "upstox-bars":
        void this.handleUpstoxBars(client, msg.reqId, msg.instrumentKey, msg.resolution, msg.fromSec, msg.toSec);
        return;
      case "upstox-seed":
        void this.handleUpstoxSeed(
          client,
          msg.reqId,
          msg.instrumentKey,
          msg.kind,
          msg.bucketStartMs,
        );
        return;
      case "upstox-sub-bars":
        this.deps.upstoxBarsHub.subscribe(client.id, msg.instrumentKeys);
        return;
      case "upstox-unsub-bars":
        this.deps.upstoxBarsHub.unsubscribe(client.id, msg.instrumentKeys);
        return;
      case "upstox-sub-depth":
        this.deps.upstoxBarsHub.subscribeDepth(client.id, msg.instrumentKeys);
        return;
      case "upstox-unsub-depth":
        this.deps.upstoxBarsHub.unsubscribeDepth(
          client.id,
          msg.instrumentKeys,
        );
        return;
      case "upstox-sub-live-series":
        this.deps.upstoxBarsHub.subscribeLiveSeries(
          client.id,
          msg.instrumentKeys,
        );
        return;
      case "upstox-unsub-live-series":
        this.deps.upstoxBarsHub.unsubscribeLiveSeries(
          client.id,
          msg.instrumentKeys,
        );
        return;
      case "upstox-set-token":
        this.upstoxToken = msg.token;
        this.deps.setUpstoxToken(msg.token);
        return;
      case "fetch-upstox-quote-details":
        void this.handleUpstoxQuoteDetails(
          client,
          msg.reqId,
          msg.instrumentKey,
        );
        return;
    }
  }

  private async handleUpstoxQuoteDetails(
    client: Client,
    reqId: string,
    instrumentKey: string,
  ): Promise<void> {
    const token = this.upstoxToken;
    if (token === null || token === "") {
      client.post({
        t: "upstox-quote-details-result",
        reqId,
        error: "no-upstox-token",
      });
      return;
    }
    try {
      const details = await fetchUpstoxMarketQuote(instrumentKey, token);
      if (details === null) {
        client.post({ t: "upstox-quote-details-result", reqId });
        return;
      }
      client.post({
        t: "upstox-quote-details-result",
        reqId,
        ucl: details.ucl,
        lcl: details.lcl,
        prevClose: details.prevClose,
      });
    } catch (err) {
      client.post({
        t: "upstox-quote-details-result",
        reqId,
        error: err instanceof Error ? err.message : "quote fetch failed",
      });
    }
  }

  private async handleUpstoxBars(
    client: Client,
    reqId: string,
    instrumentKey: string,
    resolution: string,
    fromSec: number | undefined,
    toSec: number | undefined,
  ): Promise<void> {
    const t0 = performance.now();
    console.log(`[t-getBars] SW enter ${instrumentKey} res=${resolution}`);
    try {
      const result = await this.deps.upstoxBarsHub.fetchBars({
        instrumentKey,
        resolution,
        fromSec,
        toSec,
      });
      const dur = performance.now() - t0;
      console.log(
        `[t-getBars] SW reply ${instrumentKey} bars=${result.bars.length} ` +
          `dur=${dur.toFixed(0)}ms`,
      );
      client.post({
        t: "upstox-bars-result",
        reqId,
        bars: result.bars,
        endOfData: result.endOfData,
      });
    } catch (err) {
      client.post({
        t: "upstox-bars-result",
        reqId,
        error: err instanceof Error ? err.message : "fetch failed",
      });
    }
  }

  private async handleUpstoxSeed(
    client: Client,
    reqId: string,
    instrumentKey: string,
    kind: "today-minutes" | "today-daily" | "daily-bucket",
    bucketStartMs: number | undefined,
  ): Promise<void> {
    try {
      let bars: import("../lib/protocol.js").UpstoxBar[];
      switch (kind) {
        case "today-minutes":
          bars = await fetchTodayMinuteBars(instrumentKey);
          break;
        case "today-daily": {
          const todayBar = await fetchTodayDailyBar(instrumentKey);
          bars = todayBar !== null ? [todayBar] : [];
          break;
        }
        case "daily-bucket":
          if (bucketStartMs === undefined) {
            throw new Error("daily-bucket seed requires bucketStartMs");
          }
          bars = await fetchDailyBarsForBucket(instrumentKey, bucketStartMs);
          break;
      }
      client.post({ t: "upstox-seed-result", reqId, bars });
    } catch (err) {
      client.post({
        t: "upstox-seed-result",
        reqId,
        error: err instanceof Error ? err.message : "seed fetch failed",
      });
    }
  }

  private async handleKiteRest(
    client: Client,
    reqId: string,
    accountId: string,
    op: import("../lib/protocol.js").KiteRestOp,
    payload: unknown,
  ): Promise<void> {
    const r = await this.deps.kiteHub.callRest(accountId, op, payload);
    if (r.ok) {
      client.post({ t: "kite-rest-result", reqId, ok: true, data: r.data });
    } else {
      client.post({
        t: "kite-rest-result",
        reqId,
        ok: false,
        status: r.status,
        error: r.error ?? `HTTP ${r.status}`,
      });
    }
  }

  private async handleKiteVerify(
    client: Client,
    reqId: string,
    accountId: string,
  ): Promise<void> {
    const r = await this.deps.kiteHub.verify(accountId);
    if (r.ok) {
      client.post({ t: "kite-rest-result", reqId, ok: true, data: { ok: true } });
    } else {
      client.post({
        t: "kite-rest-result",
        reqId,
        ok: false,
        status: 0,
        error: r.error ?? "verify failed",
      });
    }
  }

  /**
   * Send a TradingView bridge event to every open `*.tradingview.com` tab.
   * `chrome.tabs.sendMessage` resolves per-tab; we swallow per-tab errors
   * (frequent on tabs the content script hasn't yet attached to) so one
   * unresponsive tab doesn't kill the broadcast for the others.
   */
  private async broadcastToTvTabs(message: unknown): Promise<void> {
    try {
      const tabs = await chrome.tabs.query({
        url: ["*://*.tradingview.com/*"],
      });
      console.log(
        `[terminal:bus] broadcasting to ${tabs.length} TV tab(s):`,
        tabs.map((t) => `${t.id}@${t.url}`),
      );
      let okCount = 0;
      for (const tab of tabs) {
        if (tab.id === undefined) continue;
        try {
          await chrome.tabs.sendMessage(tab.id, message);
          okCount++;
        } catch (err) {
          // Likely "Could not establish connection. Receiving end does not
          // exist." — content script not yet attached. Surface so the user
          // sees they need to refresh the TV tab after extension reload.
          console.warn(
            `[terminal:bus] sendMessage to tab ${tab.id} failed:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
      console.log(
        `[terminal:bus] tv broadcast complete — ${okCount}/${tabs.length} delivered`,
      );
    } catch (err) {
      console.warn("[terminal:bus] tv broadcast failed:", err);
    }
  }

  private async handleSearch(
    client: Client,
    reqId: string,
    query: string,
    limit: number | undefined,
  ): Promise<void> {
    const origin = httpOriginFromWs(this.deps.ws.getUrl());
    if (origin === "") {
      client.post({
        t: "search-result",
        reqId,
        error: "invalid WS URL — cannot derive HTTP origin",
      });
      return;
    }
    const url = new URL("/search", origin);
    url.searchParams.set("q", query);
    if (limit !== undefined) url.searchParams.set("limit", String(limit));
    try {
      const res = await fetch(url);
      if (!res.ok) {
        client.post({
          t: "search-result",
          reqId,
          error: `HTTP ${res.status}`,
        });
        return;
      }
      const body = (await res.json()) as unknown;
      const results = parseSearchResponse(body);
      client.post({ t: "search-result", reqId, results });
    } catch (err) {
      client.post({
        t: "search-result",
        reqId,
        error: err instanceof Error ? err.message : "search failed",
      });
    }
  }

  private async handleScan(
    client: Client,
    reqId: string,
    query: ScanQuery,
  ): Promise<void> {
    const origin = httpOriginFromWs(this.deps.ws.getUrl());
    if (origin === "") {
      client.post({
        t: "scan-result",
        reqId,
        error: "invalid WS URL — cannot derive HTTP origin",
      });
      return;
    }
    try {
      const res = await fetch(`${origin}/scan`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(query),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        client.post({
          t: "scan-result",
          reqId,
          error: `HTTP ${res.status}${text !== "" ? ` — ${text}` : ""}`,
        });
        return;
      }
      const response = (await res.json()) as ScanResponse;
      client.post({ t: "scan-result", reqId, response });
    } catch (err) {
      client.post({
        t: "scan-result",
        reqId,
        error: err instanceof Error ? err.message : "scan failed",
      });
    }
  }
}

/**
 * TradingView's search response shape varies a bit — it can be a plain array
 * or `{ symbols_remaining, symbols: [...] }`. Normalize to `SymbolHit[]`.
 *
 * TV returns `symbol` as the bare ticker ("RELIANCE") and `exchange` as a
 * separate field ("NSE"); downstream code (command palette, watchlist
 * editor's search-and-add, etc.) expects the full TV-format ticker
 * `EXCHANGE:TICKER`. We compose it here once so every consumer gets the
 * expected shape — the alternative was duplicating the join logic at every
 * call site, with the obvious "added 'RELIANCE' to my watchlist instead
 * of 'NSE:RELIANCE'" bug as the tax for missing one.
 */
function parseSearchResponse(body: unknown): SymbolHit[] {
  let raw: SymbolHit[];
  if (Array.isArray(body)) {
    raw = body as SymbolHit[];
  } else if (body !== null && typeof body === "object" && "symbols" in body) {
    const symbols = (body as { symbols: unknown }).symbols;
    raw = Array.isArray(symbols) ? (symbols as SymbolHit[]) : [];
  } else {
    return [];
  }
  return raw.map((hit) => {
    // Already in "EXCH:TICKER" form (some search providers normalise on
    // their side) → leave as-is.
    if (typeof hit.symbol === "string" && hit.symbol.includes(":")) {
      return hit;
    }
    const exchange = typeof hit.exchange === "string" ? hit.exchange : "";
    if (exchange.length === 0 || typeof hit.symbol !== "string") {
      return hit;
    }
    return { ...hit, symbol: `${exchange}:${hit.symbol}` };
  });
}

// Re-export for consumers that need to plumb chart/quote results back via Bus.
export type { ChartResult, QuoteData };
