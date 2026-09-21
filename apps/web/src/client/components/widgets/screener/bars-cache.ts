/**
 * Bars cache shared across all screener instances.
 * Stores historical bars in OhlcvStore + IndexedDB.
 * Aggregates derived timeframes locally.
 * Fetches missing bars via WsChartTransport.
 * Zero non-null assertions (!).
 */

import { OhlcvStore, type Candle } from "@terminal/shared";
import { WsChartTransport } from "../../../chart/ws-chart-transport.js";
import { TvWsClient } from "../../../lib/tv-ws-client.js";
export { persistBars } from "../../../lib/bars-sync.js";
import {
  readCandles,
  readManyCandles,
  writeCandles,
} from "../../../lib/storage/candle-cache.js";
import {
  aggregateBars,
  dailyMultiplier,
  isDerivedTimeframe,
  trailingDerivedBar,
  type DerivedTimeframe,
} from "./bars-aggregate.js";

const CAPACITY = 5_000;
const MIN_INITIAL_BARS = 200;
const LOAD_BARS_MAX_CONCURRENCY = 6;

export type BarsState = "idle" | "loading" | "loaded" | "error";

interface CacheEntry {
  state: BarsState;
  refCount: number;
  error?: string;
}

export interface QuoteData {
  lp?: number;
  ch?: number;
  chp?: number;
  volume?: number;
  open_price?: number;
  high_price?: number;
  low_price?: number;
  lp_time?: number;
}

const store = new OhlcvStore(CAPACITY);
const entries = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

const symbolVersions = new Map<string, number>();
const latestQuotes = new Map<string, QuoteData>();

export function getLatestQuote(symbol: string): QuoteData | undefined {
  return latestQuotes.get(symbol);
}

function bumpSymbol(symbol: string): void {
  symbolVersions.set(symbol, (symbolVersions.get(symbol) ?? 0) + 1);
  notify();
}
export function getSymbolVersion(symbol: string): number {
  return symbolVersions.get(symbol) ?? 0;
}

const derivedSubscribers = new Map<string, Set<DerivedTimeframe>>();

function makeKey(symbol: string, timeframe: string): string {
  return `${symbol}|${timeframe}`;
}

let notifyScheduled = false;
function notify(): void {
  if (notifyScheduled) return;
  notifyScheduled = true;
  const fire = (): void => {
    notifyScheduled = false;
    for (const fn of listeners) {
      try {
        fn();
      } catch (err) {
        console.error("[terminal:bars-cache] listener threw:", err);
      }
    }
  };
  setTimeout(fire, 0);
}

export const applyQuoteSnapshot = applyQuotesSnapshot;

export function subscribeToCache(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getView(symbol: string, timeframe: string) {
  return store.getView(symbol, timeframe);
}

export function getState(symbol: string, timeframe: string): BarsState {
  return entries.get(makeKey(symbol, timeframe))?.state ?? "idle";
}

export async function prefetchBars(
  symbols: ReadonlyArray<string>,
  timeframes: ReadonlyArray<string>,
): Promise<void> {
  if (symbols.length === 0 || timeframes.length === 0) return;

  const realTfs = timeframes.filter((tf) => !isDerivedTimeframe(tf));
  if (realTfs.length === 0) return;

  const keys: Array<{ symbol: string; timeframe: string }> = [];
  for (const symbol of symbols) {
    for (const tf of realTfs) {
      const k = makeKey(symbol, tf);
      const entry = entries.get(k);
      if (entry !== undefined && entry.state !== "idle" && entry.state !== "error") {
        continue;
      }
      keys.push({ symbol, timeframe: tf });
    }
  }
  if (keys.length === 0) return;

  let cached: Awaited<ReturnType<typeof readManyCandles>>;
  try {
    cached = await readManyCandles(keys);
  } catch (err) {
    console.warn("[bars-cache] prefetch failed:", err);
    return;
  }
  if (cached.size === 0) return;

  const touched = new Set<string>();
  for (const { symbol, timeframe } of keys) {
    const k = makeKey(symbol, timeframe);
    const cols = cached.get(k);
    if (cols === undefined || cols.t.length === 0) continue;
    store.loadHistoryColumns(symbol, timeframe, cols);
    let entry = entries.get(k);
    if (entry === undefined) {
      entry = { state: "loaded", refCount: 0 };
      entries.set(k, entry);
    } else {
      entry.state = "loaded";
      entry.error = undefined;
    }
    touched.add(symbol);
  }

  for (const symbol of symbols) {
    forEachDerived(symbol, (tf) => fullAggregate(symbol, tf));
  }
  for (const symbol of touched) bumpSymbol(symbol);
  notify();
}

export function subscribeBars(
  symbol: string,
  timeframe: string,
  lookback: number,
): () => void {
  if (isDerivedTimeframe(timeframe)) {
    return subscribeDerivedBars(symbol, timeframe, lookback);
  }

  const k = makeKey(symbol, timeframe);
  let entry = entries.get(k);
  if (entry === undefined) {
    entry = { state: "idle", refCount: 0 };
    entries.set(k, entry);
  }
  entry.refCount += 1;

  if (entry.state === "idle" || entry.state === "error") {
    void loadBars(symbol, timeframe, lookback);
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const e = entries.get(k);
    if (e === undefined) return;
    e.refCount -= 1;
  };
}

function subscribeDerivedBars(
  symbol: string,
  tf: DerivedTimeframe,
  lookback: number,
): () => void {
  const dailyLookback = lookback * dailyMultiplier(tf);
  const dailyDispose = subscribeBars(symbol, "1D", dailyLookback);

  const k = makeKey(symbol, tf);
  let entry = entries.get(k);
  if (entry === undefined) {
    entry = { state: "idle", refCount: 0 };
    entries.set(k, entry);
  }
  entry.refCount += 1;

  let trackedSet = derivedSubscribers.get(symbol);
  if (trackedSet === undefined) {
    trackedSet = new Set();
    derivedSubscribers.set(symbol, trackedSet);
  }
  trackedSet.add(tf);

  fullAggregate(symbol, tf);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const e = entries.get(k);
    if (e !== undefined) e.refCount -= 1;
    const tracked = derivedSubscribers.get(symbol);
    if (tracked !== undefined) {
      if ((e?.refCount ?? 0) <= 0) {
        tracked.delete(tf);
        if (tracked.size === 0) derivedSubscribers.delete(symbol);
      }
    }
    dailyDispose();
  };
}

function fullAggregate(symbol: string, tf: DerivedTimeframe): void {
  const dailyView = store.getView(symbol, "1D");
  if (dailyView === null || dailyView.length === 0) return;
  const bars = aggregateBars(dailyView, tf);
  if (bars.length === 0) return;
  store.loadHistory(symbol, tf, bars);
  const e = entries.get(makeKey(symbol, tf));
  if (e !== undefined) {
    e.state = "loaded";
    e.error = undefined;
  }
}

function recomputeTrailingDerived(symbol: string, tf: DerivedTimeframe): void {
  const dailyView = store.getView(symbol, "1D");
  if (dailyView === null) return;
  const bar = trailingDerivedBar(dailyView, tf);
  if (bar === null) return;
  store.addRealtime(symbol, tf, bar);
}

function forEachDerived(
  symbol: string,
  fn: (tf: DerivedTimeframe) => void,
): void {
  const tracked = derivedSubscribers.get(symbol);
  if (tracked === undefined) return;
  for (const tf of tracked) fn(tf);
}

let loadBarsActive = 0;
const loadBarsQueue: Array<() => void> = [];

function acquireLoadBarsSlot(): Promise<void> {
  if (loadBarsActive < LOAD_BARS_MAX_CONCURRENCY) {
    loadBarsActive++;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    loadBarsQueue.push(() => {
      loadBarsActive++;
      resolve();
    });
  });
}

function releaseLoadBarsSlot(): void {
  loadBarsActive--;
  const next = loadBarsQueue.shift();
  if (next !== undefined) next();
}

async function loadBars(
  symbol: string,
  timeframe: string,
  lookback: number,
): Promise<void> {
  const k = makeKey(symbol, timeframe);
  const existing = inflight.get(k);
  if (existing !== undefined) return existing;

  const entry = entries.get(k);
  if (entry !== undefined) entry.state = "loading";

  const promise = (async () => {
    await acquireLoadBarsSlot();
    try {
      const cached = timeframe === "1D" ? await readCandles(symbol, timeframe) : null;
      if (cached !== null && cached.t.length > 0) {
        store.loadHistoryColumns(symbol, timeframe, cached);
        if (cached.t.length >= lookback) {
          const e = entries.get(k);
          if (e !== undefined) {
            e.state = "loaded";
            e.error = undefined;
          }
          if (timeframe === "1D") {
            forEachDerived(symbol, (tf) => fullAggregate(symbol, tf));
          }
          bumpSymbol(symbol);
          notify();
          return;
        }
      }

      const want = Math.max(lookback, MIN_INITIAL_BARS);
      await fetchAndStore(symbol, timeframe, want, timeframe === "1D");

      const e = entries.get(k);
      if (e !== undefined) {
        e.state = "loaded";
        e.error = undefined;
      }
      if (timeframe === "1D") {
        forEachDerived(symbol, (tf) => fullAggregate(symbol, tf));
      }
      bumpSymbol(symbol);
      notify();
    } catch (err) {
      const e = entries.get(k);
      if (e !== undefined) {
        e.state = "error";
        e.error = err instanceof Error ? err.message : String(err);
      }
      console.warn(`[terminal:bars-cache] loadBars(${symbol}, ${timeframe}) failed:`, err);
      notify();
    } finally {
      inflight.delete(k);
      releaseLoadBarsSlot();
    }
  })();
  inflight.set(k, promise);
  return promise;
}

async function fetchAndStore(
  symbol: string,
  timeframe: string,
  count: number,
  writeToIdb: boolean,
): Promise<void> {
  const candles: Candle[] = [];

  try {
    const transport = WsChartTransport.getInstance();
    const toSec = Math.floor(Date.now() / 1000);
    const res = await transport.getBars(symbol, timeframe, toSec, count);
    for (const b of res.bars) {
      if (!b || b.length < 6) continue;
      candles.push({
        t: b[0] ?? 0,
        o: b[1] ?? 0,
        h: b[2] ?? 0,
        l: b[3] ?? 0,
        c: b[4] ?? 0,
        v: b[5] ?? 0,
      });
    }
  } catch {
    // Fall back to TradingView WebSocket
  }

  if (candles.length === 0) {
    try {
      const tvWs = TvWsClient.getInstance();
      const res = await tvWs.getBars(symbol, timeframe, count);
      for (const b of res.bars) {
        if (!b || b.length < 6) continue;
        candles.push({
          t: b[0] ?? 0,
          o: b[1] ?? 0,
          h: b[2] ?? 0,
          l: b[3] ?? 0,
          c: b[4] ?? 0,
          v: b[5] ?? 0,
        });
      }
      try {
        tvWs.closeChart(res.chartId);
      } catch {}
    } catch (err) {
      console.warn(`[bars-cache] TvWsClient fetch failed for ${symbol}:`, err);
    }
  }

  store.loadHistory(symbol, timeframe, candles);
  if (writeToIdb && candles.length > 0) {
    void writeCandles(symbol, timeframe, candles);
  }
}

export interface ScanSnapshot {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  ch?: number;
  chp?: number;
}

export function applyScanSnapshot(symbol: string, snap: ScanSnapshot): void {
  if (
    !Number.isFinite(snap.t) ||
    !Number.isFinite(snap.o) ||
    !Number.isFinite(snap.h) ||
    !Number.isFinite(snap.l) ||
    !Number.isFinite(snap.c) ||
    !Number.isFinite(snap.v)
  ) {
    return;
  }

  // Update latestQuotes for instant builtin field access
  latestQuotes.set(symbol, {
    lp: snap.c,
    open_price: snap.o,
    high_price: snap.h,
    low_price: snap.l,
    volume: snap.v,
    lp_time: snap.t,
    ch: snap.ch,
    chp: snap.chp,
  });

  const view = store.getView(symbol, "1D");
  if (view === null || view.length === 0) {
    store.loadHistory(symbol, "1D", [
      {
        t: snap.t,
        o: snap.o,
        h: snap.h,
        l: snap.l,
        c: snap.c,
        v: snap.v,
      },
    ]);
    bumpSymbol(symbol);
    notify();
    return;
  }

  const i = view.length - 1;
  const lastTs = view.timestamp?.[i] ?? 0;

  if (snap.t < lastTs) return;

  if (
    snap.t === lastTs &&
    snap.o === (view.open[i] ?? 0) &&
    snap.h === (view.high[i] ?? 0) &&
    snap.l === (view.low[i] ?? 0) &&
    snap.c === (view.close[i] ?? 0) &&
    snap.v === (view.volume[i] ?? 0)
  ) {
    return;
  }

  store.addRealtime(symbol, "1D", {
    t: snap.t,
    o: snap.o,
    h: snap.h,
    l: snap.l,
    c: snap.c,
    v: snap.v,
  });

  forEachDerived(symbol, (tf) => recomputeTrailingDerived(symbol, tf));

  bumpSymbol(symbol);
  notify();
}

function isSameDay(t1: number, t2: number): boolean {
  const d1 = new Date(t1 * 1000);
  const d2 = new Date(t2 * 1000);
  return (
    d1.getUTCFullYear() === d2.getUTCFullYear() &&
    d1.getUTCMonth() === d2.getUTCMonth() &&
    d1.getUTCDate() === d2.getUTCDate()
  );
}

export function applyQuotesSnapshot(symbol: string, quote: QuoteData): boolean {
  const lp = quote.lp;
  if (typeof lp !== "number" || !Number.isFinite(lp)) return false;

  const view = store.getView(symbol, "1D");
  if (view === null || view.length === 0) {
    const tickTs = quote.lp_time ?? Math.floor(Date.now() / 1000);
    store.loadHistory(symbol, "1D", [
      {
        t: tickTs,
        o: typeof quote.open_price === "number" && quote.open_price > 0 ? quote.open_price : lp,
        h: typeof quote.high_price === "number" && quote.high_price > 0 ? Math.max(quote.high_price, lp) : lp,
        l: typeof quote.low_price === "number" && quote.low_price > 0 ? Math.min(quote.low_price, lp) : lp,
        c: lp,
        v: typeof quote.volume === "number" && quote.volume >= 0 ? quote.volume : 0,
      },
    ]);
    bumpSymbol(symbol);
    return true;
  }

  const i = view.length - 1;
  const lastTs = view.timestamp?.[i] ?? 0;
  const curO = view.open[i] ?? 0;
  const curH = view.high[i] ?? 0;
  const curL = view.low[i] ?? 0;
  const curC = view.close[i] ?? 0;
  const curV = view.volume[i] ?? 0;

  const tickTs = quote.lp_time ?? Math.floor(Date.now() / 1000);

  if (tickTs < lastTs && !isSameDay(lastTs, tickTs)) {
    return false;
  }

  if (isSameDay(lastTs, tickTs)) {
    const newO = typeof quote.open_price === "number" && quote.open_price > 0 ? quote.open_price : curO;
    const newH = typeof quote.high_price === "number" && quote.high_price > 0
      ? Math.max(quote.high_price, lp, curH)
      : Math.max(curH, lp);
    const newL = typeof quote.low_price === "number" && quote.low_price > 0
      ? Math.min(quote.low_price, lp, curL)
      : Math.min(curL, lp);
    const newC = lp;
    const newV = typeof quote.volume === "number" && quote.volume >= 0 ? quote.volume : curV;

    if (
      newO === curO &&
      newH === curH &&
      newL === curL &&
      newC === curC &&
      newV === curV
    ) {
      return false;
    }

    store.addRealtime(symbol, "1D", {
      t: lastTs,
      o: newO,
      h: newH,
      l: newL,
      c: newC,
      v: newV,
    });
  } else {
    store.addRealtime(symbol, "1D", {
      t: tickTs,
      o: typeof quote.open_price === "number" && quote.open_price > 0 ? quote.open_price : lp,
      h: typeof quote.high_price === "number" && quote.high_price > 0 ? Math.max(quote.high_price, lp) : lp,
      l: typeof quote.low_price === "number" && quote.low_price > 0 ? Math.min(quote.low_price, lp) : lp,
      c: lp,
      v: typeof quote.volume === "number" && quote.volume >= 0 ? quote.volume : 0,
    });
  }

  forEachDerived(symbol, (tf) => recomputeTrailingDerived(symbol, tf));
  bumpSymbol(symbol);
  return true;
}
