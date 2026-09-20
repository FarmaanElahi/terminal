/**
 * /feed — WebSocket endpoint for historical bars, realtime candle streaming,
 * and live DOM order book depth.
 * Uses Hono's upgradeWebSocket on Cloudflare Workers (direct Worker processing, zero DO).
 * Multi-consumer symbol ref-counting ensures exactly 1 upstream request to Upstox per symbol.
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import { upgradeWebSocket } from "hono/cloudflare-workers";
import { CandleBuilder, type BuiltCandle } from "@terminal/shared";
import type { Env } from "../env";
import { UpstoxProvider } from "../feed/upstox/UpstoxProvider";
import { SymbolManager } from "../symbols/SymbolManager";
import { UpstoxFeed, type UpstoxFeedMode } from "../feed/upstox/UpstoxFeed";
import type { FeedUpdate } from "../feed/upstox/feed-decoder";
import type { CompactBar } from "../shared/market-data-provider";
import type {
  BarUpdateMsg,
  BarsServerMsg,
  DomDepthLevel,
  DomUpdateMsg,
  FeedClientMsg,
} from "../feed/feed-protocol";

const feedRoute = new Hono<{ Bindings: Env }>();

let cachedSymbolManager: SymbolManager | null = null;
const provider = new UpstoxProvider();
let upstoxFeed: UpstoxFeed | null = null;
let clientCounter = 0;

// Symbol / Instrument Key mappings
const instrumentKeyToSymbols = new Map<string, Set<string>>();
const symbolToInstrumentKey = new Map<string, string>();

// Live Candle Builders: "${symbol}:${tf}" -> CandleBuilder
const candleBuilders = new Map<string, CandleBuilder>();

// Cached latest DOM snapshots: symbol -> DomUpdateMsg
const domCache = new Map<string, DomUpdateMsg>();

interface ClientState {
  id: string;
  ws: { send: (data: string) => void };
  barSubs: Set<string>; // "${symbol}:${tf}"
  domSubs: Set<string>; // "${symbol}"
}

const clients = new Map<unknown, ClientState>();

async function getUpstoxToken(env: Env): Promise<string | null> {
  if (env.UPSTOX_SECRET && typeof env.UPSTOX_SECRET.get === "function") {
    try {
      const val = await env.UPSTOX_SECRET.get();
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    } catch (err) {
      console.warn("[feed] UPSTOX_SECRET.get() error:", err);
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

function ensureFeed(env: Env): UpstoxFeed {
  if (!upstoxFeed) {
    upstoxFeed = new UpstoxFeed({
      onUpdate: handleUpstoxUpdate,
    });
  }
  void getUpstoxToken(env).then((token) => {
    if (token && upstoxFeed) {
      upstoxFeed.setToken(token);
    }
  });
  return upstoxFeed;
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
    console.warn(`[feed] fetchQuoteSnapshot error for ${instrumentKey}:`, err);
    return null;
  }
}

function broadcastBarUpdate(symbol: string, tf: string, bar: BuiltCandle): void {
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

  for (const client of clients.values()) {
    if (client.barSubs.has(subKey)) {
      try {
        client.ws.send(raw);
      } catch {}
    }
  }
}

function broadcastDomUpdate(symbol: string, msg: DomUpdateMsg): void {
  const raw = JSON.stringify(msg);
  for (const client of clients.values()) {
    if (client.domSubs.has(symbol)) {
      try {
        client.ws.send(raw);
      } catch {}
    }
  }
}

function handleUpstoxUpdate(update: FeedUpdate): void {
  const symbols = instrumentKeyToSymbols.get(update.instrumentKey);
  if (!symbols || symbols.size === 0) return;

  for (const symbol of symbols) {
    // ── 1. DOM / Quote updates ──
    if (update.depth.length > 0 || update.ltpc !== undefined) {
      const prev = domCache.get(symbol);
      const ltp = update.ltpc?.ltp ?? prev?.ltp;
      const cp = update.ltpc?.cp ?? prev?.cp;
      const depth =
        update.depth.length > 0 ? update.depth : (prev ? [] : []);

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
      domCache.set(symbol, domMsg);
      broadcastDomUpdate(symbol, domMsg);
    }

    // ── 2. Realtime Candle Ingestion ──
    const price = update.ltpc?.ltp ?? update.ohlc[0]?.close;
    if (price !== undefined && Number.isFinite(price)) {
      const ts = update.ltpc?.ltt ?? update.ohlc[0]?.ts ?? Date.now();
      const volume = update.ltpc?.ltq ?? update.ohlc[0]?.vol ?? 0;

      for (const [key, builder] of candleBuilders) {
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

feedRoute.get(
  "/",
  upgradeWebSocket((c) => {
    if (!cachedSymbolManager) {
      cachedSymbolManager = new SymbolManager(c.env.SYMBOLS_BUCKET);
    }
    const symbolManager = cachedSymbolManager;
    void symbolManager.loadFromR2();

    const feed = ensureFeed(c.env);
    const clientId = `client-${++clientCounter}`;

    return {
      async onMessage(event, ws) {
        let client = clients.get(ws);
        if (!client) {
          client = {
            id: clientId,
            ws,
            barSubs: new Set(),
            domSubs: new Set(),
          };
          clients.set(ws, client);
        }

        let msg: Partial<FeedClientMsg> | null = null;
        try {
          const raw =
            typeof event.data === "string"
              ? event.data
              : new TextDecoder().decode(event.data as ArrayBuffer);
          msg = JSON.parse(raw) as Partial<FeedClientMsg>;
        } catch {
          return;
        }

        if (!msg || !msg.type) return;

        // ── 1. get_bars: Historical Bar Request ──
        if (msg.type === "get_bars" && msg.symbol && msg.tf && msg.to != null) {
          try {
            await symbolManager.loadFromR2();
            const symbolItem = symbolManager.get(msg.symbol);
            const bars = await provider.fetchBars(
              {
                symbol: msg.symbol,
                tf: msg.tf,
                toSec: msg.to,
                count: msg.count,
              },
              symbolItem,
            );

            const resp: BarsServerMsg = {
              type: "bars",
              reqId: msg.reqId,
              symbol: msg.symbol,
              tf: msg.tf,
              bars,
              noData: bars.length === 0,
            };
            ws.send(JSON.stringify(resp));

            // Seed active candle builder if present and unseeded
            const subKey = `${msg.symbol}:${msg.tf}`;
            const builder = candleBuilders.get(subKey);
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
            console.error("[feed] Error in get_bars:", err);
            const errorResp: BarsServerMsg = {
              type: "bars",
              reqId: msg.reqId,
              symbol: msg.symbol ?? "",
              tf: msg.tf ?? "",
              bars: [],
              noData: true,
            };
            try {
              ws.send(JSON.stringify(errorResp));
            } catch {}
          }
          return;
        }

        // ── 2. sub_bars: Realtime Candle Subscription ──
        if (msg.type === "sub_bars" && msg.symbol && msg.tf) {
          const { symbol, tf } = msg;
          await symbolManager.loadFromR2();
          const symbolItem = symbolManager.get(symbol);
          let instrumentKey = symbolToInstrumentKey.get(symbol);
          if (!instrumentKey) {
            try {
              instrumentKey = provider.resolveInstrumentKey(symbol, symbolItem);
              symbolToInstrumentKey.set(symbol, instrumentKey);
            } catch (err) {
              console.warn(`[feed] resolveInstrumentKey failed for ${symbol}:`, err);
              return;
            }
          }

          let symSet = instrumentKeyToSymbols.get(instrumentKey);
          if (!symSet) {
            symSet = new Set();
            instrumentKeyToSymbols.set(instrumentKey, symSet);
          }
          symSet.add(symbol);

          const subKey = `${symbol}:${tf}`;
          client.barSubs.add(subKey);

          // Get or create CandleBuilder for this symbol + timeframe
          if (!candleBuilders.has(subKey)) {
            const builder = new CandleBuilder({
              resolution: tf,
              onBarUpdate: (bar) => broadcastBarUpdate(symbol, tf, bar),
              onBarClose: (closedBar) => broadcastBarUpdate(symbol, tf, closedBar),
            });
            candleBuilders.set(subKey, builder);

            // Seed asynchronously with latest bar
            void provider
              .fetchBars(
                {
                  symbol,
                  tf,
                  toSec: Math.floor(Date.now() / 1000),
                  count: 5,
                },
                symbolItem,
              )
              .then((bars) => {
                if (bars.length > 0) {
                  const last = bars[bars.length - 1];
                  if (last && !builder.getActiveCandle()) {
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
              })
              .catch(() => {});
          }

          // Subscribe upstream (multiplexed & ref-counted)
          feed.subscribe([instrumentKey], "full", client.id);
          return;
        }

        // ── 3. unsub_bars: Realtime Candle Unsubscription ──
        if (msg.type === "unsub_bars" && msg.symbol && msg.tf) {
          const { symbol, tf } = msg;
          const subKey = `${symbol}:${tf}`;
          client.barSubs.delete(subKey);

          const instrumentKey = symbolToInstrumentKey.get(symbol);
          if (instrumentKey) {
            feed.unsubscribe([instrumentKey], client.id);
          }

          // Check if any other clients watch this symbol:tf
          let anyWatching = false;
          for (const cState of clients.values()) {
            if (cState.barSubs.has(subKey)) {
              anyWatching = true;
              break;
            }
          }
          if (!anyWatching) {
            candleBuilders.delete(subKey);
          }
          return;
        }

        // ── 4. sub_dom: DOM Depth Subscription ──
        if (msg.type === "sub_dom" && msg.symbol) {
          const { symbol } = msg;
          await symbolManager.loadFromR2();
          const symbolItem = symbolManager.get(symbol);
          let instrumentKey = symbolToInstrumentKey.get(symbol);
          if (!instrumentKey) {
            try {
              instrumentKey = provider.resolveInstrumentKey(symbol, symbolItem);
              symbolToInstrumentKey.set(symbol, instrumentKey);
            } catch (err) {
              console.warn(`[feed] resolveInstrumentKey failed for ${symbol}:`, err);
              return;
            }
          }

          let symSet = instrumentKeyToSymbols.get(instrumentKey);
          if (!symSet) {
            symSet = new Set();
            instrumentKeyToSymbols.set(instrumentKey, symSet);
          }
          symSet.add(symbol);

          client.domSubs.add(symbol);

          // If we have a cached DOM snapshot, immediately deliver it to the client
          const cached = domCache.get(symbol);
          if (cached) {
            try {
              ws.send(JSON.stringify(cached));
            } catch {}
          } else {
            const currentInstKey = instrumentKey;
            void getUpstoxToken(c.env).then(async (token) => {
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
                domCache.set(symbol, domMsg);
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
          feed.subscribe([instrumentKey], mode, client.id);
          return;
        }

        // ── 5. unsub_dom: DOM Depth Unsubscription ──
        if (msg.type === "unsub_dom" && msg.symbol) {
          const { symbol } = msg;
          client.domSubs.delete(symbol);

          const instrumentKey = symbolToInstrumentKey.get(symbol);
          if (instrumentKey) {
            feed.unsubscribe([instrumentKey], client.id);
          }
          return;
        }
      },

      onClose(_event, ws) {
        const client = clients.get(ws);
        if (!client) return;
        clients.delete(ws);

        // Unsubscribe all active upstream keys on behalf of this client
        const keysToUnsub = new Set<string>();
        for (const subKey of client.barSubs) {
          const parts = subKey.split(":");
          const sym = parts.slice(0, 2).join(":");
          const key = symbolToInstrumentKey.get(sym);
          if (key) keysToUnsub.add(key);
        }
        for (const sym of client.domSubs) {
          const key = symbolToInstrumentKey.get(sym);
          if (key) keysToUnsub.add(key);
        }

        if (keysToUnsub.size > 0 && upstoxFeed) {
          upstoxFeed.unsubscribe(Array.from(keysToUnsub), client.id);
        }
      },

      onError(err) {
        console.warn("[feed] WebSocket error:", err);
      },
    };
  }),
);

export default feedRoute;
