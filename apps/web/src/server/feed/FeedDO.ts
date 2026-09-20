/**
 * FeedDO — Cloudflare Durable Object for the /feed WebSocket endpoint.
 *
 * Centralizes all WebSocket connections, historical bar requests, realtime candle streaming
 * with CandleBuilder, live DOM order book depth, and quotes streaming.
 * Uses Cloudflare Hibernatable WebSockets API (acceptWebSocket, webSocketMessage, webSocketClose).
 * Zero non-null assertions (!).
 */
import { DurableObject } from "cloudflare:workers";
import { CandleBuilder, type BuiltCandle } from "@terminal/shared";
import type { Env } from "../env";
import type { CompactBar } from "../shared/market-data-provider";
import { SymbolManager } from "../symbols/SymbolManager";
import { UpstoxProvider } from "./upstox/UpstoxProvider";
import { UpstoxFeed, type UpstoxFeedMode } from "./upstox/UpstoxFeed";
import type { FeedUpdate } from "./upstox/feed-decoder";
import type {
  BarUpdateMsg,
  BarsServerMsg,
  DomDepthLevel,
  DomUpdateMsg,
  FeedClientMsg,
  GetBarsClientMsg,
  QuoteUpdateMsg,
  SubBarsClientMsg,
  SubDomClientMsg,
  SubQuotesClientMsg,
  UnsubBarsClientMsg,
  UnsubDomClientMsg,
  UnsubQuotesClientMsg,
} from "./feed-protocol";

export type {
  GetBarsClientMsg,
  BarsServerMsg,
  BarUpdateMsg,
  DomUpdateMsg,
  DomDepthLevel,
  QuoteUpdateMsg,
  SubBarsClientMsg,
  UnsubBarsClientMsg,
  SubDomClientMsg,
  UnsubDomClientMsg,
  SubQuotesClientMsg,
  UnsubQuotesClientMsg,
} from "./feed-protocol";

interface ClientState {
  id: string;
  ws: WebSocket;
  barSubs: Set<string>; // "${symbol}:${tf}"
  domSubs: Set<string>; // "${symbol}"
  quoteSubs: Set<string>; // "${symbol}"
}

async function getUpstoxToken(env: Env): Promise<string | null> {
  if (env.UPSTOX_SECRET && typeof env.UPSTOX_SECRET.get === "function") {
    try {
      const val = await env.UPSTOX_SECRET.get();
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    } catch (err) {
      console.warn("[FeedDO] UPSTOX_SECRET.get() error:", err);
    }
  }

  const rawEnv = env as unknown as Record<string, unknown>;
  if (
    typeof rawEnv.upstock_read_token === "string" &&
    rawEnv.upstock_read_token.trim().length > 0
  ) {
    return rawEnv.upstock_read_token.trim();
  }
  if (
    typeof rawEnv.UPSTOX_READ_TOKEN === "string" &&
    rawEnv.UPSTOX_READ_TOKEN.trim().length > 0
  ) {
    return rawEnv.UPSTOX_READ_TOKEN.trim();
  }

  return null;
}

async function fetchQuoteSnapshot(
  instrumentKey: string,
  token: string,
): Promise<{
  bids: DomDepthLevel[];
  asks: DomDepthLevel[];
  ltp: number;
  cp: number;
  ucl?: number;
  lcl?: number;
  totalBidQty: number;
  totalAskQty: number;
} | null> {
  try {
    const url = `https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(
      instrumentKey,
    )}`;
    const resp = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const body = (await resp.json().catch(() => null)) as {
      status?: string;
      data?: Record<string, any>;
    } | null;
    if (body?.status !== "success" || !body?.data) return null;

    const firstKey = Object.keys(body.data)[0];
    if (!firstKey) return null;
    const row = body.data[firstKey];
    if (!row) return null;

    const buyDepth = Array.isArray(row.depth?.buy) ? row.depth.buy : [];
    const sellDepth = Array.isArray(row.depth?.sell) ? row.depth.sell : [];

    const bids: DomDepthLevel[] = buyDepth
      .filter((b: any) => b && Number(b.price) > 0 && Number(b.quantity) > 0)
      .map((b: any) => ({ price: Number(b.price), quantity: Number(b.quantity) }));

    const asks: DomDepthLevel[] = sellDepth
      .filter((a: any) => a && Number(a.price) > 0 && Number(a.quantity) > 0)
      .map((a: any) => ({ price: Number(a.price), quantity: Number(a.quantity) }));

    const ltp = Number(row.last_price) || 0;
    const cp = Number(row.ohlc?.close) || 0;
    const ucl = Number(row.upper_circuit_limit) || 0;
    const lcl = Number(row.lower_circuit_limit) || 0;
    const totalBidQty = Number(row.total_buy_quantity) || 0;
    const totalAskQty = Number(row.total_sell_quantity) || 0;

    return { bids, asks, ltp, cp, ucl, lcl, totalBidQty, totalAskQty };
  } catch (err) {
    console.warn(`[FeedDO] fetchQuoteSnapshot error for ${instrumentKey}:`, err);
    return null;
  }
}

export class FeedDO extends DurableObject {
  private readonly provider = new UpstoxProvider();
  private readonly symbolManager: SymbolManager;
  private upstoxFeed: UpstoxFeed | null = null;
  private clientCounter = 0;

  // Active client WebSockets: ws -> ClientState
  private readonly clients = new Map<WebSocket, ClientState>();

  // Symbol / Instrument Key mappings
  private readonly instrumentKeyToSymbols = new Map<string, Set<string>>();
  private readonly symbolToInstrumentKey = new Map<string, string>();

  // Live Candle Builders: "${symbol}:${tf}" -> CandleBuilder
  private readonly candleBuilders = new Map<string, CandleBuilder>();

  // Cached latest DOM snapshots: symbol -> DomUpdateMsg
  private readonly domCache = new Map<string, DomUpdateMsg>();

  // Cached latest Quote snapshots: symbol -> QuoteUpdateMsg
  private readonly quoteCache = new Map<string, QuoteUpdateMsg>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.symbolManager = new SymbolManager((this.env as Env)?.SYMBOLS_BUCKET);
    void this.symbolManager.loadFromR2((this.env as Env)?.SYMBOLS_BUCKET);
  }

  private ensureFeed(): UpstoxFeed {
    if (!this.upstoxFeed) {
      this.upstoxFeed = new UpstoxFeed({
        onUpdate: (update) => this.handleUpstoxUpdate(update),
      });
    }
    void getUpstoxToken(this.env as Env).then((token) => {
      if (token && this.upstoxFeed) {
        this.upstoxFeed.setToken(token);
      }
    });
    return this.upstoxFeed;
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
    await this.symbolManager.loadFromR2((this.env as Env)?.SYMBOLS_BUCKET);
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

    const clientId = `client-${++this.clientCounter}`;
    this.clients.set(server, {
      id: clientId,
      ws: server,
      barSubs: new Set(),
      domSubs: new Set(),
      quoteSubs: new Set(),
    });

    this.ensureFeed();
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
    ws: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    this.cleanupClient(ws);
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    this.cleanupClient(ws);
  }

  private cleanupClient(ws: WebSocket): void {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);

    const feed = this.upstoxFeed;
    if (!feed) return;

    // Unsubscribe bar feeds
    for (const subKey of client.barSubs) {
      const colonIdx = subKey.lastIndexOf(":");
      const symbol = colonIdx !== -1 ? subKey.slice(0, colonIdx) : subKey;
      const instrumentKey = this.symbolToInstrumentKey.get(symbol);
      if (instrumentKey) {
        feed.unsubscribe([instrumentKey], client.id);
      }
    }

    // Unsubscribe DOM feeds
    for (const symbol of client.domSubs) {
      const instrumentKey = this.symbolToInstrumentKey.get(symbol);
      if (instrumentKey) {
        feed.unsubscribe([instrumentKey], client.id);
      }
    }

    // Unsubscribe Quote feeds
    for (const symbol of client.quoteSubs) {
      const instrumentKey = this.symbolToInstrumentKey.get(symbol);
      if (instrumentKey) {
        feed.unsubscribe([instrumentKey], client.id);
      }
    }
  }

  private broadcastBarUpdate(symbol: string, tf: string, bar: BuiltCandle): void {
    const compactBar: CompactBar = [
      bar.time,
      bar.open,
      bar.high,
      bar.low,
      bar.close,
      bar.volume,
    ];
    const msg: BarUpdateMsg = {
      type: "bar_update",
      symbol,
      tf,
      bar: compactBar,
    };
    const raw = JSON.stringify(msg);
    const subKey = `${symbol}:${tf}`;

    for (const client of this.clients.values()) {
      if (client.barSubs.has(subKey)) {
        try {
          client.ws.send(raw);
        } catch {}
      }
    }
  }

  private broadcastDomUpdate(symbol: string, msg: DomUpdateMsg): void {
    const raw = JSON.stringify(msg);
    for (const client of this.clients.values()) {
      if (client.domSubs.has(symbol)) {
        try {
          client.ws.send(raw);
        } catch {}
      }
    }
  }

  private broadcastQuoteUpdate(symbol: string, msg: QuoteUpdateMsg): void {
    const raw = JSON.stringify(msg);
    for (const client of this.clients.values()) {
      if (client.quoteSubs.has(symbol)) {
        try {
          client.ws.send(raw);
        } catch {}
      }
    }
  }

  private handleUpstoxUpdate(update: FeedUpdate): void {
    const symbols = this.instrumentKeyToSymbols.get(update.instrumentKey);
    if (!symbols || symbols.size === 0) return;

    for (const symbol of symbols) {
      // ── 1. DOM / Quote updates ──
      if (update.depth.length > 0 || update.ltpc !== undefined) {
        const prev = this.domCache.get(symbol);
        const ltp = update.ltpc?.ltp ?? prev?.ltp;
        const cp = update.ltpc?.cp ?? prev?.cp;

        const bids: DomDepthLevel[] = [];
        const asks: DomDepthLevel[] = [];
        let totalBidQty = 0;
        let totalAskQty = 0;

        if (update.depth.length > 0) {
          for (const l of update.depth) {
            if (l.bidP > 0 && l.bidQ > 0) {
              bids.push({ price: l.bidP, quantity: l.bidQ });
              totalBidQty += l.bidQ;
            }
            if (l.askP > 0 && l.askQ > 0) {
              asks.push({ price: l.askP, quantity: l.askQ });
              totalAskQty += l.askQ;
            }
          }
        } else if (prev) {
          bids.push(...prev.bids);
          asks.push(...prev.asks);
          totalBidQty = prev.totalBidQty ?? 0;
          totalAskQty = prev.totalAskQty ?? 0;
        }

        bids.sort((a, b) => b.price - a.price);
        asks.sort((a, b) => a.price - b.price);

        const domMsg: DomUpdateMsg = {
          type: "dom_update",
          symbol,
          bids,
          asks,
          ltp,
          cp,
          totalBidQty,
          totalAskQty,
          ts: update.ltpc?.ltt ?? Date.now(),
        };
        this.domCache.set(symbol, domMsg);
        this.broadcastDomUpdate(symbol, domMsg);
      }

      // ── Realtime Quote dispatch ──
      const quoteLtp = update.ltpc?.ltp ?? update.ohlc[0]?.close;
      if (quoteLtp !== undefined && Number.isFinite(quoteLtp)) {
        const prevQuote = this.quoteCache.get(symbol);
        const effectiveCp = update.ltpc?.cp !== undefined ? update.ltpc.cp : prevQuote?.cp;
        const ch = effectiveCp !== undefined ? Number((quoteLtp - effectiveCp).toFixed(2)) : undefined;
        const chp =
          effectiveCp !== undefined && effectiveCp > 0
            ? Number((((quoteLtp - effectiveCp) / effectiveCp) * 100).toFixed(2))
            : undefined;
        const volume = update.ltpc?.ltq ?? update.ohlc[0]?.vol ?? prevQuote?.volume;
        const ts = update.ltpc?.ltt ?? update.ohlc[0]?.ts ?? Date.now();
        const open = update.ohlc[0]?.open ?? prevQuote?.open;
        const high = update.ohlc[0]?.high ?? prevQuote?.high;
        const low = update.ohlc[0]?.low ?? prevQuote?.low;

        const quoteMsg: QuoteUpdateMsg = {
          type: "quote_update",
          symbol,
          ltp: quoteLtp,
          cp: effectiveCp,
          ch,
          chp,
          volume,
          open,
          high,
          low,
          ts,
        };
        this.quoteCache.set(symbol, quoteMsg);
        this.broadcastQuoteUpdate(symbol, quoteMsg);
      }

      // ── 2. Realtime Candle Ingestion ──
      const price = update.ltpc?.ltp ?? update.ohlc[0]?.close;
      if (price !== undefined && Number.isFinite(price)) {
        const ts = update.ltpc?.ltt ?? update.ohlc[0]?.ts ?? Date.now();
        const volume = update.ltpc?.ltq ?? update.ohlc[0]?.vol ?? 0;

        for (const [key, builder] of this.candleBuilders) {
          if (key.startsWith(`${symbol}:`)) {
            builder.addTick({
              timestamp: ts,
              price,
              volume,
            });
          }
        }
      }
    }
  }

  private async handleMessage(ws: WebSocket, raw: string): Promise<void> {
    let msg: Partial<FeedClientMsg> | null = null;
    try {
      msg = JSON.parse(raw) as Partial<FeedClientMsg>;
    } catch {
      return;
    }

    if (!msg || !msg.type) return;

    let client = this.clients.get(ws);
    if (!client) {
      client = {
        id: `client-${++this.clientCounter}`,
        ws,
        barSubs: new Set(),
        domSubs: new Set(),
        quoteSubs: new Set(),
      };
      this.clients.set(ws, client);
    }

    // ── 1. get_bars: Historical Bar Request ──
    if (msg.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
      await this.handleGetBars(ws, msg as GetBarsClientMsg);
      return;
    }

    // ── 2. sub_bars: Realtime Candle Subscription ──
    if (msg.type === "sub_bars" && msg.symbol && msg.tf) {
      await this.handleSubBars(ws, msg as SubBarsClientMsg, client);
      return;
    }

    // ── 3. unsub_bars: Realtime Candle Unsubscription ──
    if (msg.type === "unsub_bars" && msg.symbol && msg.tf) {
      this.handleUnsubBars(msg as UnsubBarsClientMsg, client);
      return;
    }

    // ── 4. sub_dom: DOM Depth Subscription ──
    if (msg.type === "sub_dom" && msg.symbol) {
      await this.handleSubDom(ws, msg as SubDomClientMsg, client);
      return;
    }

    // ── 5. unsub_dom: DOM Depth Unsubscription ──
    if (msg.type === "unsub_dom" && msg.symbol) {
      this.handleUnsubDom(msg as UnsubDomClientMsg, client);
      return;
    }

    // ── 6. sub_quotes: Realtime Quotes Subscription ──
    if (msg.type === "sub_quotes" && Array.isArray(msg.symbols)) {
      await this.handleSubQuotes(ws, msg as SubQuotesClientMsg, client);
      return;
    }

    // ── 7. unsub_quotes: Realtime Quotes Unsubscription ──
    if (msg.type === "unsub_quotes" && Array.isArray(msg.symbols)) {
      this.handleUnsubQuotes(msg as UnsubQuotesClientMsg, client);
      return;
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

      try {
        ws.send(JSON.stringify(resp));
      } catch {}

      // Seed active candle builder if present and unseeded
      const subKey = `${symbol}:${tf}`;
      const builder = this.candleBuilders.get(subKey);
      if (builder && bars.length > 0 && !builder.getActiveCandle()) {
        const last = bars[bars.length - 1];
        if (last) {
          builder.seed([
            {
              time: last[0],
              open: last[1],
              high: last[2],
              low: last[3],
              close: last[4],
              volume: last[5],
            },
          ]);
        }
      }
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

  private async handleSubBars(
    _ws: WebSocket,
    msg: SubBarsClientMsg,
    client: ClientState,
  ): Promise<void> {
    const { symbol, tf } = msg;
    await this.symbolManager.loadFromR2((this.env as Env)?.SYMBOLS_BUCKET);
    const symbolItem = this.symbolManager.get(symbol);

    let instrumentKey = this.symbolToInstrumentKey.get(symbol);
    if (!instrumentKey) {
      try {
        instrumentKey = await this.provider.resolveInstrumentKeyAsync(symbol, symbolItem);
        this.symbolToInstrumentKey.set(symbol, instrumentKey);
      } catch (err) {
        console.warn(`[FeedDO] resolveInstrumentKey failed for ${symbol}:`, err);
        return;
      }
    }

    let symSet = this.instrumentKeyToSymbols.get(instrumentKey);
    if (!symSet) {
      symSet = new Set();
      this.instrumentKeyToSymbols.set(instrumentKey, symSet);
    }
    symSet.add(symbol);

    const subKey = `${symbol}:${tf}`;
    client.barSubs.add(subKey);

    // Get or create CandleBuilder for this symbol + timeframe
    if (!this.candleBuilders.has(subKey)) {
      const builder = new CandleBuilder({
        resolution: tf,
        onBarUpdate: (bar) => this.broadcastBarUpdate(symbol, tf, bar),
        onBarClose: (closedBar) => this.broadcastBarUpdate(symbol, tf, closedBar),
      });
      this.candleBuilders.set(subKey, builder);
    }

    // Subscribe upstream
    const feed = this.ensureFeed();
    feed.subscribe([instrumentKey], "full", client.id);
  }

  private handleUnsubBars(
    msg: UnsubBarsClientMsg,
    client: ClientState,
  ): void {
    const { symbol, tf } = msg;
    const subKey = `${symbol}:${tf}`;
    client.barSubs.delete(subKey);

    const instrumentKey = this.symbolToInstrumentKey.get(symbol);
    if (instrumentKey && this.upstoxFeed) {
      this.upstoxFeed.unsubscribe([instrumentKey], client.id);
    }

    // Clean up builder if no client is watching this series
    let anyWatching = false;
    for (const c of this.clients.values()) {
      if (c.barSubs.has(subKey)) {
        anyWatching = true;
        break;
      }
    }
    if (!anyWatching) {
      this.candleBuilders.delete(subKey);
    }
  }

  private async handleSubDom(
    ws: WebSocket,
    msg: SubDomClientMsg,
    client: ClientState,
  ): Promise<void> {
    const { symbol } = msg;
    await this.symbolManager.loadFromR2((this.env as Env)?.SYMBOLS_BUCKET);
    const symbolItem = this.symbolManager.get(symbol);

    let instrumentKey = this.symbolToInstrumentKey.get(symbol);
    if (!instrumentKey) {
      try {
        instrumentKey = await this.provider.resolveInstrumentKeyAsync(symbol, symbolItem);
        this.symbolToInstrumentKey.set(symbol, instrumentKey);
      } catch (err) {
        console.warn(`[FeedDO] resolveInstrumentKey failed for ${symbol}:`, err);
        return;
      }
    }

    let symSet = this.instrumentKeyToSymbols.get(instrumentKey);
    if (!symSet) {
      symSet = new Set();
      this.instrumentKeyToSymbols.set(instrumentKey, symSet);
    }
    symSet.add(symbol);

    client.domSubs.add(symbol);

    // If we have a cached DOM snapshot, immediately deliver it to the client
    const cached = this.domCache.get(symbol);
    if (cached) {
      try {
        ws.send(JSON.stringify(cached));
      } catch {}
    } else {
      const currentInstKey = instrumentKey;
      void getUpstoxToken(this.env as Env).then(async (token) => {
        if (!token || !currentInstKey) return;
        const snap = await fetchQuoteSnapshot(currentInstKey, token);
        if (snap) {
          const domMsg: DomUpdateMsg = {
            type: "dom_update",
            symbol,
            bids: snap.bids,
            asks: snap.asks,
            ltp: snap.ltp,
            cp: snap.cp,
            ucl: snap.ucl,
            lcl: snap.lcl,
            totalBidQty: snap.totalBidQty,
            totalAskQty: snap.totalAskQty,
            ts: Date.now(),
          };
          this.domCache.set(symbol, domMsg);
          try {
            ws.send(JSON.stringify(domMsg));
          } catch {}
        }
      });
    }

    // Upgrade to full_d30 if cash equity, otherwise full
    const isEquity =
      instrumentKey.startsWith("NSE_EQ|") ||
      instrumentKey.startsWith("BSE_EQ|");
    const mode: UpstoxFeedMode = isEquity ? "full_d30" : "full";

    // Subscribe upstream (multiplexed & ref-counted)
    const feed = this.ensureFeed();
    feed.subscribe([instrumentKey], mode, client.id);
  }

  private handleUnsubDom(
    msg: UnsubDomClientMsg,
    client: ClientState,
  ): void {
    const { symbol } = msg;
    client.domSubs.delete(symbol);

    const instrumentKey = this.symbolToInstrumentKey.get(symbol);
    if (instrumentKey && this.upstoxFeed) {
      this.upstoxFeed.unsubscribe([instrumentKey], client.id);
    }
  }

  private async handleSubQuotes(
    ws: WebSocket,
    msg: SubQuotesClientMsg,
    client: ClientState,
  ): Promise<void> {
    await this.symbolManager.loadFromR2((this.env as Env)?.SYMBOLS_BUCKET);
    const keysToSub: string[] = [];

    for (const symbol of msg.symbols) {
      if (!symbol || typeof symbol !== "string") continue;
      client.quoteSubs.add(symbol);

      // Send cached quote immediately if available
      const cached = this.quoteCache.get(symbol);
      if (cached) {
        try {
          ws.send(JSON.stringify(cached));
        } catch {}
      }

      const symbolItem = this.symbolManager.get(symbol);
      let instrumentKey = this.symbolToInstrumentKey.get(symbol);
      if (!instrumentKey) {
        try {
          instrumentKey = await this.provider.resolveInstrumentKeyAsync(symbol, symbolItem);
          this.symbolToInstrumentKey.set(symbol, instrumentKey);
        } catch {
          continue;
        }
      }

      let symSet = this.instrumentKeyToSymbols.get(instrumentKey);
      if (!symSet) {
        symSet = new Set();
        this.instrumentKeyToSymbols.set(instrumentKey, symSet);
      }
      symSet.add(symbol);
      keysToSub.push(instrumentKey);
    }

    if (keysToSub.length > 0) {
      const feed = this.ensureFeed();
      feed.subscribe(keysToSub, "full", client.id);
    }
  }

  private handleUnsubQuotes(
    msg: UnsubQuotesClientMsg,
    client: ClientState,
  ): void {
    for (const symbol of msg.symbols) {
      client.quoteSubs.delete(symbol);
      const instrumentKey = this.symbolToInstrumentKey.get(symbol);
      if (instrumentKey && this.upstoxFeed) {
        this.upstoxFeed.unsubscribe([instrumentKey], client.id);
      }
    }
  }
}
