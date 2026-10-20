/**
 * ChartDO — Global Singleton Durable Object for Chart Data Multiplexing.
 * Routes market data requests to decoupled upstream providers (NSE, BSE, Crypto, etc.),
 * builds real-time forming candles, and fans out updates to connected clients over WebSocket.
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { CandleBuilder } from "./candle-builder.js";
import type { ClientChartMessage, ServerChartMessage } from "./protocol.js";
import { parseTicker, UpstreamProviderRegistry } from "./providers/registry.js";
import type {
  BarRange,
  ExchangeCalendarInfo,
  OHLCV,
  SymbolDescriptor,
  UpstreamTick,
} from "./providers/types.js";
import { UpstoxDataProvider } from "./providers/upstox-provider.js";

export class ChartDO extends DurableObject<Env> {
  private readonly registry = new UpstreamProviderRegistry();
  private readonly candleBuilder = new CandleBuilder();

  /** Map of client WebSocket -> Set of subscribed channel keys (`${ticker}:${timeframe}`) */
  private readonly clientChannels = new Map<WebSocket, Set<string>>();

  /** Map of channel key (`${ticker}:${timeframe}`) -> Set of subscribed client WebSockets */
  private readonly channelClients = new Map<string, Set<WebSocket>>();

  /** Map of standard raw symbol (e.g. "NSE:RELIANCE") -> active upstream unsubscribe callback */
  private readonly upstreamSubscriptions = new Map<string, () => void>();

  /** Map of standard raw symbol -> total subscriber count across all timeframes */
  private readonly symbolSubscriberCounts = new Map<string, number>();

  private isInitialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.registerDefaultProviders();
  }

  /**
   * Registers default market data providers into the registry.
   * Modular: future providers (Binance, IBKR, Fyers) can be registered here.
   */
  private registerDefaultProviders(): void {
    const upstox = new UpstoxDataProvider({ env: this.env });
    this.registry.register(upstox);
  }

  private async ensureInitialized(): Promise<void> {
    if (this.isInitialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const providers = this.registry.listProviders();
        await Promise.allSettled(
          providers.map(async (p) => {
            if (typeof p.init === "function") {
              await p.init(this.env);
            }
          }),
        );
        this.isInitialized = true;
      } catch (err) {
        console.warn("[ChartDO] Provider initialization warning:", err);
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  // ─── RPC Endpoints (Queried by /api/chart/* REST routes) ────────────────────

  async getSymbols(): Promise<SymbolDescriptor[]> {
    await this.ensureInitialized();
    return this.registry.getAllSymbols();
  }

  async getCalendar(range?: { from?: number; to?: number }): Promise<ExchangeCalendarInfo[]> {
    await this.ensureInitialized();
    return this.registry.getAllCalendars(range);
  }

  async getBars(
    ticker: string,
    timeframe: string,
    range?: BarRange,
  ): Promise<OHLCV[]> {
    if (timeframe === "T") {
      throw new Error("Historical bars are not supported for tick timeframe 'T'");
    }

    await this.ensureInitialized();
    const symbol = parseTicker(ticker);
    const provider = this.registry.getProviderFor(symbol);

    if (!provider) {
      throw new Error(`No market data provider registered for exchange: ${symbol.exchange}`);
    }

    const bars = await provider.getBars(symbol, timeframe, range || {});

    // Seed the latest bar into candle builder for seamless live continuity
    // Only seed if this is a live query (range.to is unset or near current time), not a past historical backfill
    const isHistoricalPast = typeof range?.to === "number" && range.to < Date.now() - 300_000;
    if (!isHistoricalPast && bars.length > 0) {
      const lastBar = bars[bars.length - 1];
      if (lastBar) {
        this.candleBuilder.seedLastBar(symbol.raw, timeframe, lastBar);
      }
    }

    return bars;
  }

  async simulateTick(ticker: string, price: number, volume?: number): Promise<OHLCV> {
    await this.ensureInitialized();
    const symbol = parseTicker(ticker);
    const tick: UpstreamTick = {
      symbol: symbol.raw,
      price,
      time: Date.now(),
      volume: volume ?? 100,
    };
    this.onUpstreamTick(symbol.raw, tick);
    return (
      this.candleBuilder.getCurrentBar(symbol.raw, "1D") ??
      this.candleBuilder.getCurrentBar(symbol.raw, "1m") ?? {
        time: Date.now(),
        open: price,
        high: price,
        low: price,
        close: price,
        volume: volume ?? 100,
      }
    );
  }

  // ─── HTTP / WebSocket Upgrade ──────────────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    await this.ensureInitialized();

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);
    this.clientChannels.set(server, new Set());

    return new Response(null, { status: 101, webSocket: client });
  }

  // ─── WebSocket Event Handlers ──────────────────────────────────────────────

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;

    let msg: ClientChartMessage;
    try {
      msg = JSON.parse(raw) as ClientChartMessage;
    } catch {
      this.send(ws, { type: "error", message: "Malformed JSON payload" });
      return;
    }

    if (!msg || typeof msg.type !== "string") return;

    try {
      switch (msg.type) {
        case "ping":
          this.send(ws, { type: "pong", ts: Date.now() });
          return;

        case "get_bars": {
          await this.handleGetBars(ws, msg);
          return;
        }

        case "subscribe": {
          this.handleSubscribe(ws, msg);
          return;
        }

        case "unsubscribe": {
          this.handleUnsubscribe(ws, msg);
          return;
        }

        default:
          return;
      }
    } catch (err) {
      console.warn(`[ChartDO] Error processing message type ${msg.type}:`, err);
      this.send(ws, {
        type: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    this.cleanupClient(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.cleanupClient(ws);
  }

  // ─── Message Handling Logic ────────────────────────────────────────────────

  private async handleGetBars(
    ws: WebSocket,
    msg: Extract<ClientChartMessage, { type: "get_bars" }>,
  ): Promise<void> {
    console.log("[ChartDO:handleGetBars] Received:", {
      req_id: msg.req_id,
      ticker: msg.ticker,
      timeframe: msg.timeframe,
      range: msg.range,
    });

    try {
      const bars = await this.getBars(msg.ticker, msg.timeframe, msg.range);
      const symbol = parseTicker(msg.ticker);

      const firstBar = bars[0];
      const endBar = bars.length > 0 ? bars[bars.length - 1] : undefined;
      console.log("[ChartDO:handleGetBars] Responding:", {
        req_id: msg.req_id,
        ticker: symbol.raw,
        timeframe: msg.timeframe,
        count: bars.length,
        firstTime: firstBar ? new Date(firstBar.time).toISOString() : null,
        lastTime: endBar ? new Date(endBar.time).toISOString() : null,
      });

      this.send(ws, {
        type: "bars",
        req_id: msg.req_id,
        ticker: symbol.raw,
        timeframe: msg.timeframe,
        bars,
      });
    } catch (err) {
      this.send(ws, {
        type: "error",
        req_id: msg.req_id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private handleSubscribe(
    ws: WebSocket,
    msg: Extract<ClientChartMessage, { type: "subscribe" }>,
  ): void {
    const symbol = parseTicker(msg.ticker);
    const channel = `${symbol.raw}:${msg.timeframe}`;

    // Add ws to channel
    let clients = this.channelClients.get(channel);
    if (!clients) {
      clients = new Set();
      this.channelClients.set(channel, clients);
    }
    clients.add(ws);

    // Track channel on client
    let channels = this.clientChannels.get(ws);
    if (!channels) {
      channels = new Set();
      this.clientChannels.set(ws, channels);
    }
    channels.add(channel);

    // Increment overall subscriber count for symbol
    const currentCount = this.symbolSubscriberCounts.get(symbol.raw) || 0;
    this.symbolSubscriberCounts.set(symbol.raw, currentCount + 1);

    // If first subscriber across all timeframes for this symbol, subscribe upstream
    if (currentCount === 0) {
      const provider = this.registry.getProviderFor(symbol);
      if (provider) {
        const unsub = provider.subscribe(symbol, (tick: UpstreamTick) => {
          this.onUpstreamTick(symbol.raw, tick);
        });
        this.upstreamSubscriptions.set(symbol.raw, unsub);
      } else {
        console.warn(`[ChartDO] Cannot subscribe upstream: No provider for ${symbol.raw}`);
      }
    }

    // Immediately send current forming bar if available (not applicable for tick timeframe T)
    if (msg.timeframe !== "T") {
      const currentBar = this.candleBuilder.getCurrentBar(symbol.raw, msg.timeframe);
      if (currentBar) {
        this.send(ws, {
          type: "bar_update",
          ticker: symbol.raw,
          timeframe: msg.timeframe,
          bar: currentBar,
        });
      }
    }
  }

  private handleUnsubscribe(
    ws: WebSocket,
    msg: Extract<ClientChartMessage, { type: "unsubscribe" }>,
  ): void {
    const symbol = parseTicker(msg.ticker);
    const channel = `${symbol.raw}:${msg.timeframe}`;

    this.removeClientFromChannel(ws, channel, symbol.raw);
  }

  private removeClientFromChannel(ws: WebSocket, channel: string, rawSymbol: string): void {
    const clients = this.channelClients.get(channel);
    if (clients && clients.has(ws)) {
      clients.delete(ws);
      if (clients.size === 0) {
        this.channelClients.delete(channel);
      }

      // Decrement symbol subscriber count
      const count = this.symbolSubscriberCounts.get(rawSymbol) || 1;
      const nextCount = Math.max(0, count - 1);

      if (nextCount === 0) {
        this.symbolSubscriberCounts.delete(rawSymbol);
        const unsub = this.upstreamSubscriptions.get(rawSymbol);
        if (unsub) {
          try {
            unsub();
          } catch (err) {
            console.warn(`[ChartDO] Upstream unsubscribe error for ${rawSymbol}:`, err);
          }
          this.upstreamSubscriptions.delete(rawSymbol);
        }
      } else {
        this.symbolSubscriberCounts.set(rawSymbol, nextCount);
      }
    }

    const channels = this.clientChannels.get(ws);
    if (channels) {
      channels.delete(channel);
    }

    // Demand gate: with no channels and no sockets left there is nothing to
    // stream, so release every upstream provider. Holding an accepted market
    // WebSocket here pins the Durable Object in memory and bills its 128 MB
    // floor indefinitely, which is what kept ChartDO resident all day.
    if (this.channelClients.size === 0 && this.symbolSubscriberCounts.size === 0) {
      this.releaseUpstreamProviders();
    }
  }

  private releaseUpstreamProviders(): void {
    for (const [symbol, unsub] of this.upstreamSubscriptions) {
      try {
        unsub();
      } catch (err) {
        console.warn(`[ChartDO] Upstream unsubscribe error for ${symbol}:`, err);
      }
    }
    this.upstreamSubscriptions.clear();
    this.symbolSubscriberCounts.clear();
    for (const provider of this.registry.listProviders()) {
      if (typeof provider.dispose === "function") {
        try {
          provider.dispose();
        } catch (err) {
          console.warn(`[ChartDO] Provider dispose error for ${provider.id}:`, err);
        }
      }
    }
  }

  private cleanupClient(ws: WebSocket): void {
    const channels = this.clientChannels.get(ws);
    if (channels) {
      for (const channel of channels) {
        const colonIndex = channel.lastIndexOf(":");
        const rawSymbol = colonIndex > 0 ? channel.slice(0, colonIndex) : channel;
        this.removeClientFromChannel(ws, channel, rawSymbol);
      }
      this.clientChannels.delete(ws);
    }
  }

  /**
   * Ingests a new tick from an upstream provider, updates forming candles across
   * all subscribed timeframes, and broadcasts forming bar updates to listening clients.
   */
  private onUpstreamTick(rawSymbol: string, tick: UpstreamTick): void {
    // Collect active timeframes for this raw symbol
    const activeTimeframes = new Set<string>();
    const prefix = `${rawSymbol}:`;

    for (const channel of this.channelClients.keys()) {
      if (channel.startsWith(prefix)) {
        const tf = channel.slice(prefix.length);
        if (tf) activeTimeframes.add(tf);
      }
    }

    // Ensure common timeframes are tracked in candleBuilder
    if (activeTimeframes.size === 0) {
      activeTimeframes.add("1m");
      activeTimeframes.add("5m");
      activeTimeframes.add("1D");
    }

    for (const timeframe of activeTimeframes) {
      const channel = `${rawSymbol}:${timeframe}`;
      const clients = this.channelClients.get(channel);

      const updatedBar: OHLCV =
        timeframe === "T"
          ? {
              time: tick.time,
              open: tick.price,
              high: tick.price,
              low: tick.price,
              close: tick.price,
              volume: tick.volume ?? 0,
            }
          : this.candleBuilder.processTick(rawSymbol, timeframe, tick);

      if (clients && clients.size > 0) {
        const updateMsg: ServerChartMessage = {
          type: "bar_update",
          ticker: rawSymbol,
          timeframe,
          bar: updatedBar,
        };

        for (const ws of clients) {
          this.send(ws, updateMsg);
        }
      }
    }
  }

  private send(ws: WebSocket, msg: ServerChartMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ws might be closing or dead, will be reaped by close/error handler
    }
  }
}
