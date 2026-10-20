import { ChartSessionManager } from "./chart-sessions";
import { QuoteSessionPool } from "./quote-sessions";
import { UpstreamClient } from "./upstream";
import {
  loadConfig,
  type Bar,
  type ClientMessage,
  type Config,
  type QsdFrame,
  type QuoteFields,
  type ServerMessage,
  type TvFrame,
  type WorkerEnv,
} from "./protocol";

interface WsAttachment {
  clientId: string;
  fields: string[] | null;
  symbols: string[];
}

export class TradingViewProxyDO {
  private readonly cfg: Config;
  private readonly upstream: UpstreamClient;
  private readonly quotes: QuoteSessionPool;
  private readonly charts: ChartSessionManager;
  private readonly latestQuote = new Map<string, QuoteFields>();
  // ws -> tag used to look up chart ownership / client id
  private readonly wsClientIds = new WeakMap<WebSocket, string>();
  // HTTP-owned pending bars requests — key is chart_id
  private readonly httpChartOwners = new Map<string, null>();
  private upstreamStartedAt = 0;
  // In-memory indices for O(1) QSD fanout — rebuilt on wake-from-hibernation.
  // Avoids deserializeAttachment() + Array.includes() on every incoming quote tick.
  private readonly symbolSubscribers = new Map<string, Set<WebSocket>>();
  private readonly wsFields = new Map<WebSocket, string[] | null>();

  constructor(
    private readonly state: DurableObjectState,
    env: WorkerEnv,
  ) {
    this.cfg = loadConfig(env);
    this.upstream = new UpstreamClient(this.cfg, {
      onReady: () => this.onUpstreamReady(),
      onFrame: (f) => this.onUpstreamFrame(f),
      onDisconnect: () => this.onUpstreamDisconnect(),
    });
    this.quotes = new QuoteSessionPool(this.cfg, (m) => this.upstream.send(m));
    this.charts = new ChartSessionManager(
      this.cfg,
      (m) => this.upstream.send(m),
      (chartId, ownerWsId, bar) => this.onChartBarUpdate(chartId, ownerWsId, bar),
    );

    // Wake-from-hibernation: rebuild in-memory subscription state from the
    // surviving client WebSockets and their serialized attachments.
    const surviving = this.state.getWebSockets();
    for (const ws of surviving) {
      const att = this.loadAttachment(ws);
      if (!att) continue;
      this.wsClientIds.set(ws, att.clientId);
      this.wsFields.set(ws, att.fields);
      if (att.symbols.length > 0) {
        this.quotes.subscribe(att.symbols);
        this.indexSubscribe(ws, att.symbols);
      }
    }
    if (surviving.length > 0) this.upstream.connect();
  }

  // --- DO entrypoints ---

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const upgrade = req.headers.get("Upgrade");
    if (upgrade?.toLowerCase() === "websocket") return this.handleWsUpgrade();
    // Internal RPC from the Worker entry (see http.ts). Path is /_/<op>.
    if (url.pathname.startsWith("/_/")) return this.handleRpc(url, req);
    return new Response("not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer): Promise<void> {
    const text = typeof msg === "string" ? msg : new TextDecoder().decode(msg);
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(text) as ClientMessage;
    } catch {
      this.sendToClient(ws, {
        type: "error",
        code: "bad_json",
        message: "could not parse message",
      });
      return;
    }
    await this.handleClientMessage(ws, parsed);
  }

  webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): void {
    this.cleanupClient(ws);
    this.shutdownIfIdle(ws);
  }

  webSocketError(ws: WebSocket, _err: unknown): void {
    this.cleanupClient(ws);
    this.shutdownIfIdle(ws);
  }

  /**
   * Demand gate: once the last browser client is gone, drop the TradingView
   * upstream and its reconnect loop. Keeping it open pinned this Durable
   * Object in memory for hours after the chart was closed, billing the 128 MB
   * floor with nobody reading the data.
   */
  private shutdownIfIdle(closing: WebSocket): void {
    const remaining = this.state.getWebSockets().filter((ws) => ws !== closing);
    if (remaining.length > 0) return;
    this.quotes.reset();
    this.upstream.close();
  }

  // --- WS upgrade ---

  private handleWsUpgrade(): Response {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    const clientId = crypto.randomUUID();
    this.wsClientIds.set(server, clientId);
    this.wsFields.set(server, null);
    this.saveAttachment(server, { clientId, fields: null, symbols: [] });
    this.upstream.reopen();
    this.sendToClient(server, {
      type: "welcome",
      client_id: clientId,
      default_fields: this.cfg.defaultFields,
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- Client message dispatch ---

  private async handleClientMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case "ping":
        this.sendToClient(ws, { type: "pong" });
        return;

      case "subscribe": {
        const symbols = dedup(msg.symbols);
        if (symbols.length === 0) return;
        const att = this.loadAttachment(ws);
        if (!att) return;
        if (msg.fields !== undefined) {
          att.fields = dedup(msg.fields);
          this.wsFields.set(ws, att.fields);
        }
        const existing = new Set(att.symbols);
        const added = symbols.filter((s) => !existing.has(s));
        if (added.length > 0) {
          this.quotes.subscribe(added);
          this.indexSubscribe(ws, added);
          att.symbols = [...existing, ...added];
          this.saveAttachment(ws, att);
        }
        this.sendToClient(ws, { type: "subscribed", symbols });
        // Flush any cached quotes immediately.
        const fields = this.wsFields.get(ws) ?? null;
        for (const sym of symbols) {
          const cached = this.latestQuote.get(sym);
          if (cached) this.emitQuote(ws, sym, cached, fields);
        }
        return;
      }

      case "unsubscribe": {
        const symbols = dedup(msg.symbols);
        const att = this.loadAttachment(ws);
        if (!att) return;
        const held = new Set(att.symbols);
        const toDrop = symbols.filter((s) => held.has(s));
        if (toDrop.length > 0) {
          this.quotes.unsubscribe(toDrop);
          this.indexUnsubscribe(ws, toDrop);
          att.symbols = att.symbols.filter((s) => !toDrop.includes(s));
          this.saveAttachment(ws, att);
        }
        this.sendToClient(ws, { type: "unsubscribed", symbols: toDrop });
        return;
      }

      case "create_chart": {
        const clientId = this.wsClientIds.get(ws) ?? "unknown";
        try {
          await this.upstream.waitUntilReady(this.cfg.upstreamReadyTimeoutMs);
          const { chartId, bars } = await this.charts.createChart({
            symbol: msg.symbol,
            resolution: msg.resolution,
            initialCount: msg.initial_count ?? 500,
            ownerWsId: clientId,
          });
          this.sendToClient(ws, {
            type: "chart_created",
            req_id: msg.req_id,
            chart_id: chartId,
            symbol: msg.symbol,
            resolution: msg.resolution,
            bars,
          });
        } catch (err) {
          this.sendToClient(ws, {
            type: "error",
            req_id: msg.req_id,
            code: "create_chart_failed",
            message: (err as Error).message,
          });
        }
        return;
      }

      case "load_more_bars": {
        const clientId = this.wsClientIds.get(ws);
        const owner = this.charts.getOwner(msg.chart_id);
        if (owner === undefined) {
          this.sendToClient(ws, {
            type: "error",
            req_id: msg.req_id,
            code: "chart_not_found",
            message: `unknown chart_id ${msg.chart_id}`,
          });
          return;
        }
        if (owner !== null && owner !== clientId) {
          this.sendToClient(ws, {
            type: "error",
            req_id: msg.req_id,
            code: "chart_not_owned",
            message: `chart_id ${msg.chart_id} is not owned by this client`,
          });
          return;
        }
        try {
          const bars = await this.charts.loadMore(msg.chart_id, msg.count);
          this.sendToClient(ws, {
            type: "more_bars",
            req_id: msg.req_id,
            chart_id: msg.chart_id,
            bars,
          });
        } catch (err) {
          this.sendToClient(ws, {
            type: "error",
            req_id: msg.req_id,
            code: "load_more_failed",
            message: (err as Error).message,
          });
        }
        return;
      }

      case "close_chart": {
        this.charts.close(msg.chart_id, "client_request");
        this.sendToClient(ws, { type: "chart_closed", chart_id: msg.chart_id });
        return;
      }
    }
  }

  private cleanupClient(ws: WebSocket): void {
    const att = this.loadAttachment(ws);
    if (att && att.symbols.length > 0) {
      this.quotes.unsubscribe(att.symbols);
      this.indexUnsubscribe(ws, att.symbols);
    }
    this.wsFields.delete(ws);
    const clientId = this.wsClientIds.get(ws);
    if (clientId) this.charts.closeForOwner(clientId);
  }

  // --- Upstream handlers ---

  private onUpstreamReady(): void {
    this.upstreamStartedAt = Date.now();
    this.quotes.onUpstreamReady();
    this.charts.onUpstreamReady();
  }

  private onUpstreamDisconnect(): void {
    this.quotes.onUpstreamDisconnect();
    this.charts.onUpstreamDisconnect();
    this.latestQuote.clear();
  }

  private onChartBarUpdate(chartId: string, ownerWsId: string, bar: Bar): void {
    for (const ws of this.state.getWebSockets()) {
      const att = this.loadAttachment(ws);
      if (att?.clientId === ownerWsId) {
        this.sendToClient(ws, { type: "bar_update", chart_id: chartId, bar });
        return;
      }
    }
  }

  private onUpstreamFrame(frame: TvFrame): void {
    if (this.charts.handleFrame(frame)) return;
    if (frame.m === "qsd") this.onQsd(frame as QsdFrame);
  }

  private onQsd(frame: QsdFrame): void {
    const payload = frame.p?.[1];
    if (!payload) return;
    const { n: symbol, v: delta } = payload;
    if (!symbol || !delta) return;
    const merged = { ...(this.latestQuote.get(symbol) ?? {}), ...delta };
    this.latestQuote.set(symbol, merged);
    // O(1) fanout via in-memory index — no attachment deserialization per tick.
    const subs = this.symbolSubscribers.get(symbol);
    if (!subs) return;
    for (const ws of subs) {
      this.emitQuote(ws, symbol, merged, this.wsFields.get(ws) ?? null);
    }
  }

  private indexSubscribe(ws: WebSocket, symbols: string[]): void {
    for (const sym of symbols) {
      let subs = this.symbolSubscribers.get(sym);
      if (!subs) { subs = new Set(); this.symbolSubscribers.set(sym, subs); }
      subs.add(ws);
    }
  }

  private indexUnsubscribe(ws: WebSocket, symbols: string[]): void {
    for (const sym of symbols) {
      const subs = this.symbolSubscribers.get(sym);
      if (!subs) continue;
      subs.delete(ws);
      if (subs.size === 0) this.symbolSubscribers.delete(sym);
    }
  }

  private emitQuote(
    ws: WebSocket,
    symbol: string,
    data: QuoteFields,
    fields: string[] | null,
  ): void {
    const filtered = fields === null ? data : pickFields(data, fields);
    this.sendToClient(ws, { type: "quote", symbol, data: filtered });
  }

  // --- HTTP RPC from index.ts ---

  private async handleRpc(url: URL, req: Request): Promise<Response> {
    const op = url.pathname.slice(3); // strip "/_/"
    try {
      switch (op) {
        case "bars":
          return this.rpcBarsOneShot(url);
        case "chart/create":
          return this.rpcChartCreate(await req.json());
        case "chart/more":
          return this.rpcChartMore(await req.json());
        case "chart/close":
          return this.rpcChartClose(await req.json());
        case "quote":
          return this.rpcQuote(url);
        case "quotes":
          return this.rpcQuotes(url);
        case "health":
          return this.rpcHealth();
        default:
          return jsonResp({ error: "unknown_op" }, 404);
      }
    } catch (err) {
      return jsonResp({ error: (err as Error).message }, 500);
    }
  }

  private async rpcBarsOneShot(url: URL): Promise<Response> {
    const symbol = url.searchParams.get("symbol");
    const resolution = url.searchParams.get("resolution") ?? "1D";
    const count = Number(url.searchParams.get("count") ?? 500);
    if (!symbol) return jsonResp({ error: "missing symbol" }, 400);
    await this.upstream.waitUntilReady(this.cfg.upstreamReadyTimeoutMs);
    const { chartId, bars } = await this.charts.createChart({
      symbol,
      resolution,
      initialCount: count,
      ownerWsId: null,
    });
    // One-shot: close immediately.
    this.charts.close(chartId, "one_shot_done");
    return jsonResp({ symbol, resolution, bars });
  }

  private async rpcChartCreate(body: {
    symbol: string;
    resolution?: string;
    count?: number;
  }): Promise<Response> {
    if (!body?.symbol) return jsonResp({ error: "missing symbol" }, 400);
    await this.upstream.waitUntilReady(this.cfg.upstreamReadyTimeoutMs);
    const { chartId, bars } = await this.charts.createChart({
      symbol: body.symbol,
      resolution: body.resolution ?? "1D",
      initialCount: body.count ?? 500,
      ownerWsId: null,
    });
    this.httpChartOwners.set(chartId, null);
    return jsonResp({ chart_id: chartId, bars });
  }

  private async rpcChartMore(body: {
    chart_id: string;
    count: number;
  }): Promise<Response> {
    if (!body?.chart_id) return jsonResp({ error: "missing chart_id" }, 400);
    const bars = await this.charts.loadMore(body.chart_id, body.count ?? 100);
    return jsonResp({ bars });
  }

  private async rpcChartClose(body: { chart_id: string }): Promise<Response> {
    if (!body?.chart_id) return jsonResp({ error: "missing chart_id" }, 400);
    this.charts.close(body.chart_id, "http_close");
    this.httpChartOwners.delete(body.chart_id);
    return jsonResp({ ok: true });
  }

  private rpcQuote(url: URL): Response {
    const symbol = url.searchParams.get("symbol");
    if (!symbol) return jsonResp({ error: "missing symbol" }, 400);
    const data = this.latestQuote.get(symbol);
    if (!data) return jsonResp({ error: "not_cached" }, 404);
    return jsonResp({ symbol, data });
  }

  private async rpcQuotes(url: URL): Promise<Response> {
    const raw = url.searchParams.get("symbols");
    if (!raw) return jsonResp({ error: "missing symbols" }, 400);
    const symbols = dedup(raw.split(",").map((s) => s.trim()).filter(Boolean));
    const missing = symbols.filter((s) => !this.latestQuote.has(s));
    if (missing.length > 0) {
      await this.upstream.waitUntilReady(this.cfg.upstreamReadyTimeoutMs);
      this.quotes.subscribe(missing);
      await this.waitForQuotes(missing, this.cfg.httpQuoteWaitMs);
      // Release refs held purely for this HTTP call.
      this.quotes.unsubscribe(missing);
    }
    const out: Record<string, QuoteFields | null> = {};
    for (const s of symbols) out[s] = this.latestQuote.get(s) ?? null;
    return jsonResp(out);
  }

  private async waitForQuotes(symbols: string[], timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const missing = symbols.filter((s) => !this.latestQuote.has(s));
      if (missing.length === 0) return;
      await sleep(100);
    }
  }

  private rpcHealth(): Response {
    return jsonResp({
      upstream: this.upstream.currentState,
      upstream_since: this.upstreamStartedAt || null,
      clients: this.state.getWebSockets().length,
      subs: this.quotes.stats().activeSymbols,
      quote_sessions: this.quotes.stats().sessions,
      chart_sessions: this.charts.stats().count,
      cached_quotes: this.latestQuote.size,
    });
  }

  // --- Attachment helpers ---

  private loadAttachment(ws: WebSocket): WsAttachment | null {
    try {
      const a = ws.deserializeAttachment() as WsAttachment | null;
      if (!a) return null;
      if (!this.wsClientIds.has(ws)) this.wsClientIds.set(ws, a.clientId);
      return a;
    } catch {
      return null;
    }
  }

  private saveAttachment(ws: WebSocket, att: WsAttachment): void {
    ws.serializeAttachment(att);
  }

  private sendToClient(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch (err) {
      console.warn("send to client failed", err);
    }
  }
}

function dedup(arr: string[]): string[] {
  return [...new Set(arr)];
}

function pickFields(data: QuoteFields, fields: string[]): QuoteFields {
  const out: QuoteFields = {};
  for (const k of fields) if (k in data) out[k] = data[k];
  return out;
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
