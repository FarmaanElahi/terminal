import type {
  BackendSymbolItem,
  RawBar,
} from "../providers/market-data-provider";
import { ProviderRouter } from "../providers/provider-router";
import symbolsCatalog from "../symbols.json";

interface InMemStore {
  bars: Map<number, RawBar>;
  earliestTime: number;
  noMoreOlderData: boolean;
}

interface ChartSession {
  chartId: string;
  symbol: string;
  resolution: string;
}

const MAX_CACHED_SERIES = 200;
const MAX_CANDLES_PER_SERIES = 10000;

function parseResolution(resolution: string): {
  unit: string;
  interval: number;
  isDailyOrAbove: boolean;
} {
  const resUpper = resolution.toUpperCase().trim();
  if (resUpper === "D" || resUpper === "1D") {
    return { unit: "days", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "W" || resUpper === "1W") {
    return { unit: "weeks", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "M" || resUpper === "1M") {
    return { unit: "months", interval: 1, isDailyOrAbove: true };
  }
  let num = parseInt(resolution, 10);
  if (isNaN(num) || num <= 0) num = 1;
  return { unit: "minutes", interval: num, isDailyOrAbove: false };
}

export class ChartHubDO implements DurableObject {
  private readonly router = new ProviderRouter();
  private readonly symbolsMap = new Map<string, BackendSymbolItem>();
  private readonly symbolStores = new Map<string, InMemStore>();
  private readonly storeAccessOrder: string[] = []; // LRU tracking
  private readonly inFlightFetches = new Map<string, Promise<void>>();
  private readonly connections = new Map<WebSocket, Map<string, ChartSession>>();

  constructor(_state: DurableObjectState, private readonly env: any) {
    // Populate backend symbol catalog with bundled seed
    if (Array.isArray(symbolsCatalog.symbols)) {
      for (const item of symbolsCatalog.symbols as BackendSymbolItem[]) {
        this.symbolsMap.set(item.s, item);
      }
    }
    // Asynchronously load compact symbol lookup from R2 if available
    void this.loadCompactSymbolsFromR2();
  }

  async loadCompactSymbolsFromR2(): Promise<number> {
    if (!this.env?.SYMBOLS_BUCKET) return 0;
    try {
      const obj = await this.env.SYMBOLS_BUCKET.get("symbols-compact.json");
      if (!obj) return 0;
      const text = await obj.text();
      const items = JSON.parse(text) as BackendSymbolItem[];
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.s) {
            this.symbolsMap.set(item.s, item);
          }
        }
        return items.length;
      }
    } catch (err) {
      console.warn("[ChartHubDO] failed to load compact symbols from R2:", err);
    }
    return 0;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal hook: reload symbols from R2
    if (url.pathname === "/internal/reload-symbols") {
      const count = await this.loadCompactSymbolsFromR2();
      return new Response(JSON.stringify({ ok: true, count, total: this.symbolsMap.size }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // WebSocket upgrade path
    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket" || url.pathname === "/ws") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      server.accept();
      this.handleWebSocket(server);

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return new Response("ChartHubDO active", { status: 200 });
  }

  private handleWebSocket(ws: WebSocket): void {
    this.connections.set(ws, new Map());

    ws.addEventListener("message", async (event) => {
      try {
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw) return;
        const msg = JSON.parse(raw);
        await this.handleClientMessage(ws, msg);
      } catch (err) {
        console.error("[ChartHubDO] message handling error:", err);
      }
    });

    const cleanup = () => {
      this.connections.delete(ws);
    };

    ws.addEventListener("close", cleanup);
    ws.addEventListener("error", cleanup);
  }

  private async handleClientMessage(ws: WebSocket, msg: any): Promise<void> {
    const chartSessions = this.connections.get(ws);
    if (!chartSessions) return;

    const { type, chartId } = msg;
    if (!chartId || typeof chartId !== "string") return;

    switch (type) {
      case "chart:init": {
        chartSessions.set(chartId, {
          chartId,
          symbol: msg.symbol || "NSE:NIFTY",
          resolution: msg.resolution || "15",
        });
        break;
      }

      case "chart:get_bars": {
        const {
          reqId,
          symbol,
          resolution,
          toSec,
          countBack = 300,
          firstDataRequest = false,
        } = msg;

        try {
          const result = await this.getBars({
            symbol,
            resolution,
            toSec: Number(toSec),
            countBack: Number(countBack),
            firstDataRequest: Boolean(firstDataRequest),
          });

          this.sendSafe(ws, {
            type: "chart:bars_result",
            chartId,
            reqId,
            bars: result.bars,
            noData: result.noData,
          });
        } catch (err) {
          this.sendSafe(ws, {
            type: "chart:error",
            chartId,
            reqId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        break;
      }

      case "chart:subscribe": {
        const session = chartSessions.get(chartId) || {
          chartId,
          symbol: msg.symbol,
          resolution: msg.resolution,
        };
        session.symbol = msg.symbol;
        session.resolution = msg.resolution;
        chartSessions.set(chartId, session);
        break;
      }

      case "chart:unsubscribe": {
        const session = chartSessions.get(chartId);
        if (session) {
          // Prepared for streaming ticker unbinding
        }
        break;
      }

      case "chart:close": {
        chartSessions.delete(chartId);
        break;
      }
    }
  }

  /**
   * Evaluates bar request:
   * 1. Checks in-memory store.
   * 2. If needed, uses singleflight request coalescing to fetch maximum allowable batch from provider.
   * 3. Slices requested `countBack` strictly up to `toSec` (< toSec on incremental, <= toSec on first load).
   */
  async getBars(params: {
    symbol: string;
    resolution: string;
    toSec: number;
    countBack: number;
    firstDataRequest: boolean;
  }): Promise<{ bars: RawBar[]; noData: boolean }> {
    const { symbol, resolution, toSec, countBack, firstDataRequest } = params;
    const symbolItem = this.symbolsMap.get(symbol);
    if (!symbolItem) {
      return { bars: [], noData: true };
    }

    const provider = this.router.getProviderForSymbol(symbolItem);
    if (!provider) {
      return { bars: [], noData: true };
    }

    const instrumentKey = provider.resolveInstrumentKey(symbolItem);
    if (!instrumentKey) {
      return { bars: [], noData: true };
    }

    const { unit, interval, isDailyOrAbove } = parseResolution(resolution);
    const toMs = toSec * 1000;
    const maxAllowedTime = firstDataRequest ? toMs : toMs - 1;

    const storeKey = `${symbol}:${resolution}`;
    let store = this.symbolStores.get(storeKey);
    if (!store) {
      this.evictLruIfNeeded();
      store = {
        bars: new Map(),
        earliestTime: Infinity,
        noMoreOlderData: false,
      };
      this.symbolStores.set(storeKey, store);
    }
    this.touchLru(storeKey);

    const getAvailableBars = (): RawBar[] => {
      const out: RawBar[] = [];
      for (const bar of store!.bars.values()) {
        if (bar.time <= maxAllowedTime) {
          out.push(bar);
        }
      }
      return out.sort((a, b) => a.time - b.time);
    };

    let availableBars = getAvailableBars();

    const needsNetworkFetch =
      store.bars.size === 0 ||
      (availableBars.length === 0 && !store.noMoreOlderData);

    if (needsNetworkFetch) {
      let targetToDateStr: string;
      if (store.bars.size > 0 && store.earliestTime < Infinity) {
        const prevDate = new Date(store.earliestTime - 86400 * 1000);
        targetToDateStr = prevDate.toISOString().slice(0, 10);
      } else {
        targetToDateStr = new Date(toMs).toISOString().slice(0, 10);
      }

      const fetchKey = `${storeKey}:${targetToDateStr}`;
      let fetchPromise = this.inFlightFetches.get(fetchKey);

      if (!fetchPromise) {
        fetchPromise = (async () => {
          try {
            const rawCandles = await provider.fetchHistoricalCandles(
              instrumentKey,
              unit,
              interval,
              targetToDateStr,
              isDailyOrAbove,
            );

            if (rawCandles.length > 0) {
              for (const c of rawCandles) {
                store!.bars.set(c.time, c);
                if (c.time < store!.earliestTime) {
                  store!.earliestTime = c.time;
                }
              }
              this.trimSeriesToMaxCandles(store!);
            } else {
              store!.noMoreOlderData = true;
            }

            // On first data request for minute units, also ingest completed intraday candles
            if (firstDataRequest && unit === "minutes" && provider.fetchIntradayCandles) {
              try {
                const intradayCandles = await provider.fetchIntradayCandles(
                  instrumentKey,
                  unit,
                  interval,
                  isDailyOrAbove,
                );
                for (const c of intradayCandles) {
                  store!.bars.set(c.time, c);
                }
              } catch {}
            }
          } finally {
            this.inFlightFetches.delete(fetchKey);
          }
        })();

        this.inFlightFetches.set(fetchKey, fetchPromise);
      }

      await fetchPromise;
      availableBars = getAvailableBars();
    }

    if (availableBars.length === 0) {
      return { bars: [], noData: store.noMoreOlderData };
    }

    const returnBars =
      countBack && availableBars.length > countBack
        ? availableBars.slice(-countBack)
        : availableBars;

    return { bars: returnBars, noData: false };
  }

  private trimSeriesToMaxCandles(store: InMemStore): void {
    if (store.bars.size <= MAX_CANDLES_PER_SERIES) return;
    const sortedTimes = Array.from(store.bars.keys()).sort((a, b) => a - b);
    const dropCount = store.bars.size - MAX_CANDLES_PER_SERIES;
    for (let i = 0; i < dropCount; i++) {
      const timeToDrop = sortedTimes[i];
      if (timeToDrop !== undefined) {
        store.bars.delete(timeToDrop);
      }
    }
    // Recompute earliestTime after trim
    const newEarliest = sortedTimes[dropCount];
    if (newEarliest !== undefined) {
      store.earliestTime = newEarliest;
    }
  }

  private touchLru(key: string): void {
    const idx = this.storeAccessOrder.indexOf(key);
    if (idx !== -1) {
      this.storeAccessOrder.splice(idx, 1);
    }
    this.storeAccessOrder.push(key);
  }

  private evictLruIfNeeded(): void {
    while (this.symbolStores.size >= MAX_CACHED_SERIES && this.storeAccessOrder.length > 0) {
      const oldestKey = this.storeAccessOrder.shift();
      if (oldestKey) {
        this.symbolStores.delete(oldestKey);
      }
    }
  }

  private sendSafe(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch (err) {
      console.warn("[ChartHubDO] ws.send failed:", err);
    }
  }
}
