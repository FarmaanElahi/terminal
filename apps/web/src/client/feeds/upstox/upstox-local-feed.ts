/**
 * UpstoxLocalFeed — browser-side Upstox integration.
 *
 * All Upstox concerns in one place:
 *   • Instrument key resolution   (NSE:SYMBOL → NSE_EQ|ISIN)
 *   • Historical bar fetching     (Upstox REST, no auth required)
 *   • Realtime WebSocket feed     (quotes, OHLC ticks, DOM depth)
 *   • Protobuf decoding           (inline via feed-decoder)
 *   • CandleBuilder management    (1-min → any-TF candle aggregation)
 *   • prev-close cache            (stable ch/chp computation across ticks)
 *
 * Singleton: UpstoxLocalFeed.getInstance()
 * Token: call setToken(token) or set via Settings.upstoxAccessToken.
 * Zero non-null assertions (!).
 */

import { CandleBuilder, type BuiltCandle } from "@terminal/shared";
import type { CompactBar } from "../../../server/shared/market-data-provider.js";
import type {
  DomDepthLevel,
  DomUpdateMsg,
  QuoteUpdateMsg,
} from "../../../server/feed/feed-protocol.js";
import { decodeFeedResponse, type FeedUpdate } from "./feed-decoder.js";
import { useSymbolStore } from "../../stores/symbol-store.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export type UpstoxFeedMode = "full" | "full_d30";

export type UpstoxLocalStatus =
  | "no_token"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export type BarHandler = (bar: CompactBar) => void;
export type QuoteHandler = (msg: QuoteUpdateMsg) => void;
export type DomHandler = (msg: DomUpdateMsg) => void;
export type StatusHandler = (status: UpstoxLocalStatus) => void;

// ─── Instrument key resolution ────────────────────────────────────────────────

const KNOWN_INDICES: Record<string, string> = {
  "NSE:NIFTY":       "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY":   "NSE_INDEX|Nifty Bank",
  "NSE:FINNIFTY":    "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY":  "NSE_INDEX|NIFTY MID SELECT",
  "BSE:SENSEX":      "BSE_INDEX|SENSEX",
  "BSE:BANKEX":      "BSE_INDEX|BANKEX",
};

/** Resolve a TradingView symbol (e.g. "NSE:RELIANCE") to an Upstox instrument key. */
export function resolveInstrumentKey(tvSymbol: string): string | null {
  const known = KNOWN_INDICES[tvSymbol];
  if (known) return known;

  const item = useSymbolStore.getState().getSymbol(tvSymbol);
  if (!item) return null;

  const exch = item.exch.toUpperCase();

  if (item.type === "index") {
    if (item.providers?.upstox) return item.providers.upstox;
    return `${exch}_INDEX|${item.n}`;
  }

  if (item.isin) return `${exch}_EQ|${item.isin}`;
  if (item.providers?.upstox) return item.providers.upstox;
  return null;
}

// ─── Historical bar fetching (REST, no auth) ──────────────────────────────────

const UPSTOX_API = "https://api.upstox.com/v3";

function parseResolution(tf: string): { unit: string; interval: number; isDailyOrAbove: boolean } {
  const u = tf.toUpperCase().trim();
  if (u === "D" || u === "1D") return { unit: "days",   interval: 1, isDailyOrAbove: true };
  if (u === "W" || u === "1W") return { unit: "weeks",  interval: 1, isDailyOrAbove: true };
  if (u === "M" || u === "1M") return { unit: "months", interval: 1, isDailyOrAbove: true };
  const n = parseInt(tf, 10);
  return { unit: "minutes", interval: isNaN(n) || n <= 0 ? 1 : n, isDailyOrAbove: false };
}

function toIstDateString(epochSec: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(epochSec * 1000),
  );
}

function normalizeCandleTime(raw: string, isDailyOrAbove: boolean): number {
  if (isDailyOrAbove) {
    const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
    if (y && m && d) return Date.UTC(y, m - 1, d);
  }
  return Date.parse(raw);
}

function parseCandles(rawCandles: unknown[], isDailyOrAbove: boolean): CompactBar[] {
  const out: CompactBar[] = [];
  for (const c of rawCandles) {
    if (!Array.isArray(c) || c.length < 6) continue;
    const t = normalizeCandleTime(String(c[0]), isDailyOrAbove);
    if (isNaN(t)) continue;
    out.push([t, Number(c[1]), Number(c[2]), Number(c[3]), Number(c[4]), Number(c[5]) || 0]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Fetch historical bars directly from Upstox REST (no auth required). */
export async function fetchUpstoxBars(
  tvSymbol: string,
  tf: string,
  toSec: number,
  count?: number,
): Promise<CompactBar[]> {
  const instrumentKey = resolveInstrumentKey(tvSymbol);
  if (!instrumentKey) return [];

  const { unit, interval, isDailyOrAbove } = parseResolution(tf);
  const toDate = toIstDateString(toSec);
  const todayIst = toIstDateString(Date.now() / 1000);

  const histUrl =
    `${UPSTOX_API}/historical-candle/${encodeURIComponent(instrumentKey)}` +
    `/${unit}/${interval}/${toDate}`;

  let bars: CompactBar[] = [];
  try {
    const resp = await fetch(histUrl, { headers: { Accept: "application/json" } });
    if (resp.ok) {
      const json = (await resp.json()) as { data?: { candles?: unknown[] } };
      if (Array.isArray(json.data?.candles)) {
        bars = parseCandles(json.data.candles, isDailyOrAbove);
      }
    }
  } catch { /* network error — return empty */ }

  // Append today's intraday candles for minute-resolution requests
  if (toDate >= todayIst && !isDailyOrAbove) {
    try {
      const intradayUrl =
        `${UPSTOX_API}/historical-candle/intraday/${encodeURIComponent(instrumentKey)}` +
        `/${unit}/${interval}`;
      const resp = await fetch(intradayUrl, { headers: { Accept: "application/json" } });
      if (resp.ok) {
        const json = (await resp.json()) as { data?: { candles?: unknown[] } };
        if (Array.isArray(json.data?.candles) && json.data.candles.length > 0) {
          const intra = parseCandles(json.data.candles, isDailyOrAbove);
          const byTime = new Map<number, CompactBar>();
          for (const b of bars) byTime.set(b[0], b);
          for (const b of intra) byTime.set(b[0], b);
          bars = Array.from(byTime.values()).sort((a, b) => a[0] - b[0]);
        }
      }
    } catch { /* ignore */ }
  }

  if (count !== undefined && bars.length > count) {
    bars = bars.slice(bars.length - count);
  }
  return bars;
}

// ─── UpstoxLocalFeed ──────────────────────────────────────────────────────────

interface ConsumerSubs {
  keys: Set<string>;
  mode: UpstoxFeedMode;
}

interface CandleSubscription {
  consumers: Set<string>;       // consumer IDs watching this symbol:tf
  callbacks: Set<BarHandler>;   // bar update callbacks
  builder: CandleBuilder;
}

export class UpstoxLocalFeed {
  private static instance: UpstoxLocalFeed | null = null;

  static getInstance(): UpstoxLocalFeed {
    if (!UpstoxLocalFeed.instance) {
      UpstoxLocalFeed.instance = new UpstoxLocalFeed();
    }
    return UpstoxLocalFeed.instance;
  }

  private ws: WebSocket | null = null;
  private token: string = "";
  private status: UpstoxLocalStatus = "no_token";
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;

  // Subscription state (instrument key level)
  private readonly subscribed = new Map<string, UpstoxFeedMode>();   // key → current mode
  private readonly consumerSubs = new Map<string, ConsumerSubs>();   // consumerId → {keys, mode}

  // Quote / DOM callbacks (instrument key → handlers)
  private readonly quoteHandlers = new Map<string, Set<QuoteHandler>>();
  private readonly domHandlers   = new Map<string, Set<DomHandler>>();

  // Candle builders (symbol:tf → subscription state)
  private readonly candleSubs = new Map<string, CandleSubscription>();

  // Symbol ↔ instrument key mappings
  private readonly symToKey  = new Map<string, string>();  // tvSymbol → instrumentKey
  private readonly keyToSyms = new Map<string, Set<string>>(); // instrumentKey → Set<tvSymbol>

  // Previous-close cache: populated from first valid ltpc.cp tick where cp ≠ ltp.
  // Reused on subsequent ticks so ch/chp never incorrectly show 0.
  private readonly prevCloseCache = new Map<string, number>(); // instrumentKey → prevClose

  private readonly statusListeners = new Set<StatusHandler>();

  private constructor() {}

  // ── Token ──────────────────────────────────────────────────────────────────

  setToken(token: string): void {
    const trimmed = token.trim();
    if (trimmed === this.token) return;
    this.token = trimmed;
    this.disconnect();
    if (trimmed) void this.connect();
    else this.setStatus("no_token");
  }

  getToken(): string { return this.token; }

  // ── Status ─────────────────────────────────────────────────────────────────

  getStatus(): UpstoxLocalStatus { return this.status; }

  onStatusChange(cb: StatusHandler): () => void {
    this.statusListeners.add(cb);
    return () => { this.statusListeners.delete(cb); };
  }

  private setStatus(s: UpstoxLocalStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const cb of this.statusListeners) cb(s);
  }

  // ── Realtime WebSocket ─────────────────────────────────────────────────────

  private async connect(): Promise<void> {
    if (this.ws) return;
    if (!this.token) { this.setStatus("no_token"); return; }

    this.setStatus("connecting");

    // Step 1: Get pre-signed WebSocket URL from Upstox authorize endpoint
    let wsUrl: string;
    try {
      const resp = await fetch(
        "https://api.upstox.com/v3/feed/market-data-feed/authorize",
        {
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/json",
          },
        },
      );

      if (!resp.ok) {
        console.warn("[UpstoxLocalFeed] authorize failed:", resp.status, resp.statusText);
        this.setStatus("error");
        this.scheduleReconnect();
        return;
      }

      const json = (await resp.json()) as {
        status?: string;
        data?: { authorizedRedirectUri?: string };
      };

      const uri = json?.data?.authorizedRedirectUri;
      if (!uri) {
        console.warn("[UpstoxLocalFeed] authorize response missing authorizedRedirectUri:", json);
        this.setStatus("error");
        this.scheduleReconnect();
        return;
      }

      wsUrl = uri;
    } catch (err) {
      console.warn("[UpstoxLocalFeed] authorize fetch error:", err);
      this.setStatus("error");
      this.scheduleReconnect();
      return;
    }

    // Step 2: Connect to the pre-signed WebSocket URL
    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.binaryType = "arraybuffer";

      ws.onopen = () => {
        this.reconnectDelay = 1000;
        this.setStatus("connected");
        this.resubscribeAll();
      };

      ws.onmessage = (evt) => {
        if (evt.data instanceof ArrayBuffer) {
          this.handleBinaryFrame(new Uint8Array(evt.data));
        }
      };

      ws.onerror = () => {
        this.setStatus("error");
      };

      ws.onclose = () => {
        this.ws = null;
        if (this.status !== "no_token") {
          this.setStatus("disconnected");
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      console.warn("[UpstoxLocalFeed] WebSocket connect error:", err);
      this.ws = null;
      this.setStatus("error");
      this.scheduleReconnect();
    }
  }

  private disconnect(): void {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState < WebSocket.CLOSING) {
      try { ws.close(); } catch { /* ignore */ }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.token) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000);
  }

  private resubscribeAll(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const byMode = new Map<UpstoxFeedMode, string[]>();
    for (const [key, mode] of this.subscribed) {
      let arr = byMode.get(mode);
      if (!arr) { arr = []; byMode.set(mode, arr); }
      arr.push(key);
    }
    for (const [mode, keys] of byMode) {
      this.sendSubscribeFrame("sub", mode, keys);
    }
  }

  private sendSubscribeFrame(method: "sub" | "unsub", mode: UpstoxFeedMode, keys: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || keys.length === 0) return;
    const BATCH = 200;
    for (let i = 0; i < keys.length; i += BATCH) {
      const chunk = keys.slice(i, i + BATCH);
      try {
        this.ws.send(JSON.stringify({ guid: `local-${Date.now()}`, method, data: { mode, instrumentKeys: chunk } }));
      } catch { /* ignore */ }
    }
  }

  // ── Subscription management (ref-counted per consumer) ────────────────────

  /**
   * Subscribe a consumer to instrument keys with a given mode.
   * Handles mode upgrades (full_d30 > full) and idempotent re-subscription.
   */
  subscribeKeys(keys: string[], mode: UpstoxFeedMode, consumerId: string): void {
    // Track per-consumer subscriptions
    let cs = this.consumerSubs.get(consumerId);
    if (!cs) { cs = { keys: new Set(), mode }; this.consumerSubs.set(consumerId, cs); }
    for (const k of keys) cs.keys.add(k);

    // Determine which keys need upstream SUB or mode upgrade
    const toSub: string[] = [];
    const toUpgrade: string[] = [];
    for (const k of keys) {
      const current = this.subscribed.get(k);
      if (!current) {
        this.subscribed.set(k, mode);
        toSub.push(k);
      } else if (mode === "full_d30" && current === "full") {
        this.subscribed.set(k, "full_d30");
        toUpgrade.push(k);
      }
    }

    if (toSub.length > 0) this.sendSubscribeFrame("sub", mode, toSub);
    if (toUpgrade.length > 0) this.sendSubscribeFrame("sub", "full_d30", toUpgrade);

    if (!this.ws) void this.connect();
  }

  unsubscribeKeys(keys: string[], consumerId: string): void {
    const cs = this.consumerSubs.get(consumerId);
    if (cs) for (const k of keys) cs.keys.delete(k);

    const toDrop: string[] = [];
    for (const k of keys) {
      // Check if any other consumer still holds this key
      let anyOther = false;
      for (const [id, other] of this.consumerSubs) {
        if (id !== consumerId && other.keys.has(k)) { anyOther = true; break; }
      }
      if (!anyOther) {
        this.subscribed.delete(k);
        toDrop.push(k);
      }
    }
    if (toDrop.length > 0) this.sendSubscribeFrame("unsub", "full", toDrop);
  }

  // ── Quote subscription API ─────────────────────────────────────────────────

  subscribeQuotes(tvSymbols: string[], onQuote: QuoteHandler, consumerId: string): () => void {
    const keys: string[] = [];
    for (const sym of tvSymbols) {
      const key = this.resolveAndMap(sym);
      if (!key) continue;
      keys.push(key);
      let handlers = this.quoteHandlers.get(key);
      if (!handlers) { handlers = new Set(); this.quoteHandlers.set(key, handlers); }
      handlers.add(onQuote);
    }
    if (keys.length > 0) this.subscribeKeys(keys, "full", consumerId);

    return () => {
      for (const sym of tvSymbols) {
        const key = this.symToKey.get(sym);
        if (!key) continue;
        this.quoteHandlers.get(key)?.delete(onQuote);
      }
      if (keys.length > 0) this.unsubscribeKeys(keys, consumerId);
    };
  }

  // ── DOM subscription API ───────────────────────────────────────────────────

  subscribeDom(tvSymbol: string, onDom: DomHandler, consumerId: string): () => void {
    const key = this.resolveAndMap(tvSymbol);
    if (!key) return () => {};

    let handlers = this.domHandlers.get(key);
    if (!handlers) { handlers = new Set(); this.domHandlers.set(key, handlers); }
    handlers.add(onDom);

    const isEquity = key.startsWith("NSE_EQ|") || key.startsWith("BSE_EQ|");
    const mode: UpstoxFeedMode = isEquity ? "full_d30" : "full";
    this.subscribeKeys([key], mode, consumerId);

    return () => {
      this.domHandlers.get(key)?.delete(onDom);
      this.unsubscribeKeys([key], consumerId);
    };
  }

  // ── Candle (bar) subscription API ─────────────────────────────────────────

  subscribeBars(tvSymbol: string, tf: string, onBar: BarHandler, consumerId: string): () => void {
    const key = this.resolveAndMap(tvSymbol);
    if (!key) return () => {};

    const subKey = `${tvSymbol}:${tf}`;
    let cs = this.candleSubs.get(subKey);
    if (!cs) {
      const builder = new CandleBuilder({
        resolution: tf,
        onBarUpdate: (bar: BuiltCandle) => this.dispatchBar(subKey, bar),
        onBarClose:  (bar: BuiltCandle) => this.dispatchBar(subKey, bar),
      });
      cs = { consumers: new Set(), callbacks: new Set(), builder };
      this.candleSubs.set(subKey, cs);
    }
    cs.consumers.add(consumerId);
    cs.callbacks.add(onBar);

    this.subscribeKeys([key], "full", consumerId);

    return () => {
      const entry = this.candleSubs.get(subKey);
      if (!entry) return;
      entry.callbacks.delete(onBar);
      entry.consumers.delete(consumerId);
      if (entry.consumers.size === 0) {
        this.candleSubs.delete(subKey);
        this.unsubscribeKeys([key], consumerId);
      }
    };
  }

  private dispatchBar(subKey: string, bar: BuiltCandle): void {
    const cs = this.candleSubs.get(subKey);
    if (!cs) return;
    const compact: CompactBar = [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume];
    for (const cb of cs.callbacks) cb(compact);
  }

  // ── Instrument key mapping ─────────────────────────────────────────────────

  private resolveAndMap(tvSymbol: string): string | null {
    const existing = this.symToKey.get(tvSymbol);
    if (existing) return existing;

    const key = resolveInstrumentKey(tvSymbol);
    if (!key) return null;

    this.symToKey.set(tvSymbol, key);
    let syms = this.keyToSyms.get(key);
    if (!syms) { syms = new Set(); this.keyToSyms.set(key, syms); }
    syms.add(tvSymbol);
    return key;
  }

  // ── Protobuf frame handling ────────────────────────────────────────────────

  private handleBinaryFrame(bytes: Uint8Array): void {
    let updates: FeedUpdate[];
    try { updates = decodeFeedResponse(bytes); } catch { return; }

    for (const update of updates) {
      this.handleUpdate(update);
    }
  }

  private handleUpdate(update: FeedUpdate): void {
    const { instrumentKey } = update;
    const syms = this.keyToSyms.get(instrumentKey);

    // ── Quote dispatch ──────────────────────────────────────────────────────
    const quoteLtp = update.ltpc?.ltp ?? update.ohlc[0]?.close;
    if (quoteLtp !== undefined && Number.isFinite(quoteLtp) && syms) {
      const dayOhlc = update.ohlc.find((o) => o.interval === "1d") ?? update.ohlc[0];
      const cpRaw = update.ltpc?.cp;

      // Cache the first valid prev-close (cp ≠ ltp) for this instrument.
      if (cpRaw !== undefined && cpRaw > 0 && Math.abs(cpRaw - quoteLtp) > 0.0001) {
        this.prevCloseCache.set(instrumentKey, cpRaw);
      }
      const cp = this.prevCloseCache.get(instrumentKey);

      const ch  = cp !== undefined ? Number((quoteLtp - cp).toFixed(2))                   : undefined;
      const chp = cp !== undefined ? Number((((quoteLtp - cp) / cp) * 100).toFixed(2))    : undefined;

      const msg: QuoteUpdateMsg = {
        type: "quote_update",
        symbol: "",          // filled per symbol below
        ltp: quoteLtp,
        cp: cpRaw,
        ch,
        chp,
        volume: update.ltpc?.ltq ?? dayOhlc?.vol,
        open:   dayOhlc?.open,
        high:   dayOhlc?.high,
        low:    dayOhlc?.low,
        ts:     update.ltpc?.ltt ?? dayOhlc?.ts ?? Date.now(),
      };

      for (const sym of syms) {
        const handlers = this.quoteHandlers.get(instrumentKey);
        if (!handlers || handlers.size === 0) continue;
        const symMsg: QuoteUpdateMsg = { ...msg, symbol: sym };
        for (const h of handlers) h(symMsg);
      }
    }

    // ── DOM dispatch ────────────────────────────────────────────────────────
    if (update.depth.length > 0 && syms) {
      const bids: DomDepthLevel[] = [];
      const asks: DomDepthLevel[] = [];
      let totalBidQty = 0, totalAskQty = 0;
      for (const l of update.depth) {
        if (l.bidP > 0 && l.bidQ > 0) { bids.push({ price: l.bidP, quantity: l.bidQ }); totalBidQty += l.bidQ; }
        if (l.askP > 0 && l.askQ > 0) { asks.push({ price: l.askP, quantity: l.askQ }); totalAskQty += l.askQ; }
      }
      bids.sort((a, b) => b.price - a.price);
      asks.sort((a, b) => a.price - b.price);

      const ltp = update.ltpc?.ltp;
      const cpRaw = update.ltpc?.cp;

      for (const sym of syms) {
        const handlers = this.domHandlers.get(instrumentKey);
        if (!handlers || handlers.size === 0) continue;
        const domMsg: DomUpdateMsg = {
          type: "dom_update",
          symbol: sym,
          bids,
          asks,
          ltp,
          cp: cpRaw,
          ucl: undefined,
          lcl: undefined,
          totalBidQty,
          totalAskQty,
          ts: update.ltpc?.ltt ?? Date.now(),
        };
        for (const h of handlers) h(domMsg);
      }
    }

    // ── Candle builder tick dispatch ────────────────────────────────────────
    const price = update.ltpc?.ltp ?? update.ohlc[0]?.close;
    if (price !== undefined && Number.isFinite(price) && syms) {
      const ts     = update.ltpc?.ltt ?? update.ohlc[0]?.ts ?? Date.now();
      const volume = update.ltpc?.ltq ?? update.ohlc[0]?.vol ?? 0;

      for (const sym of syms) {
        for (const [subKey, cs] of this.candleSubs) {
          if (subKey.startsWith(`${sym}:`)) {
            cs.builder.addTick({ timestamp: ts, price, volume });
          }
        }
      }
    }
  }
}
