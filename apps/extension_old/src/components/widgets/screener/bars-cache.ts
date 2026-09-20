/**
 * Bars cache shared across all screener instances.
 *
 * Strategy:
 *   - **Initial subscribe (1D)**: try the FSA-backed candle cache first; on
 *     miss, one-shot `/bars` (chart opened, fetched, closed). Writes back
 *     to FSA so next session is instant.
 *   - **Initial subscribe (1W / 1M / 3M / 6M / 12M)**: subscribe to the
 *     underlying 1D series and aggregate locally. No separate fetch.
 *   - **1D snapshot updates**: the screener polls `/scan` every 10 s with
 *     OHLCV + `daily-bar.time` columns and feeds each row into
 *     `applyScanSnapshot`. That patches today's 1D bar and recomputes the
 *     trailing bar of every active derived timeframe for the symbol.
 *     (Quote ticks no longer touch this cache — they only drive the
 *     screener's built-in `Last / Chg % / Volume` row columns.)
 *   - **`refreshBars(symbols)` / `persistBars(symbols)`**: force-fetch
 *     daily history and write to FSA. The global "Sync market data" action
 *     uses `persistBars` (no in-memory store) for thousands of symbols.
 *
 * Future (in-plan):
 *   - End-of-session scheduled refresh.
 *
 * Streaming intraday bars are now live: the proxy pushes `bar_update`
 * for the forming bar on every timeframe, and BarStreamHub fans those
 * out to subscribers (mini-chart, alert-runner, this cache when bars
 * are ref-counted in for the screener).
 */

import { OhlcvStore, type Candle } from "@terminal/shared";

import { getBusClient } from "../../../lib/bus-client.js";
import type { Bar, QuoteData } from "../../../lib/protocol.js";
import {
  readCandleFreshness,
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

/** Capacity per (symbol, timeframe). 5000 = ~20 years of daily history. */
const CAPACITY = 5_000;
/** What `refreshBars` fetches per symbol (matches CAPACITY by design). */
const FULL_REFRESH_COUNT = 5_000;
/** First-time subscriber when no FSA cache: fetch this many bars. */
const MIN_INITIAL_BARS = 200;

export type BarsState = "idle" | "loading" | "loaded" | "error";

interface CacheEntry {
  state: BarsState;
  refCount: number;
  error?: string;
}

const store = new OhlcvStore(CAPACITY);
const entries = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

/**
 * Per-symbol monotonic version counter. Bumped whenever any timeframe of
 * the symbol's bars changes (load, applyScanSnapshot, derived re-aggregate). The
 * screener uses this to skip `buildRow` work for rows whose symbol hasn't
 * changed — without this, a single quote tick on one symbol would invalidate
 * the buildRow cache for all 3 000 rows on every animation frame, which is
 * the dominant source of scroll-stutter under live data.
 */
const symbolVersions = new Map<string, number>();
function bumpSymbol(symbol: string): void {
  symbolVersions.set(symbol, (symbolVersions.get(symbol) ?? 0) + 1);
}
export function getSymbolVersion(symbol: string): number {
  return symbolVersions.get(symbol) ?? 0;
}

/**
 * Per-symbol set of derived timeframes that currently have subscribers.
 * Used to decide which derived (symbol, tf) pairs to recompute when the
 * underlying 1D series changes.
 */
const derivedSubscribers = new Map<string, Set<DerivedTimeframe>>();

function makeKey(symbol: string, timeframe: string): string {
  return `${symbol}|${timeframe}`;
}

/**
 * Coalesced notify — multiple `notify()` calls within the same animation
 * frame fire listeners ONCE on the next paint. Critical for large lists:
 * when 3,000 bars finish loading from FSA the per-symbol notifies would
 * otherwise trigger 3,000 React re-renders × 3,000-row builds each. This
 * collapses the burst to a single re-render per frame.
 *
 * Using `requestAnimationFrame` (where available) ties the cadence to the
 * browser's paint loop. Falls back to a 0ms timer for non-browser contexts
 * (vitest in node).
 */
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
  if (typeof requestAnimationFrame !== "undefined") {
    requestAnimationFrame(fire);
  } else {
    setTimeout(fire, 0);
  }
}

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

/**
 * Increment ref-count for `(symbol, timeframe)` and trigger a one-shot fetch
 * if the cache hasn't loaded yet. Returns a disposer that decrements the ref.
 *
 * For derived timeframes (1W, 1M, 3M, 6M, 12M) this routes through the
 * underlying 1D subscription and aggregates locally — no separate fetch.
 *
 * The cache stays warm even at refCount=0 — bars are useful if the user
 * re-opens the same screener; they're cleared at the next page reload.
 */
/**
 * Cold-load fast path. Reads every `(symbol, timeframe)` from IDB in a
 * **single transaction**, hydrates the in-memory `OhlcvStore`, and
 * marks the matching entries as `"loaded"`. Subsequent
 * `subscribeBars(...)` calls for those keys then short-circuit — no
 * second IDB hit, no `loadBars` queued.
 *
 * Without this, the screener would open one IDB transaction per symbol
 * (3 000+ on NSE), each paying ~1–5 ms of transaction setup. With the
 * batch path, the same data lands in tens of ms.
 *
 * Best-effort — IDB / parsing errors fall through silently; missing
 * keys still go through the normal `subscribeBars` → network path.
 */
export async function prefetchBars(
  symbols: ReadonlyArray<string>,
  timeframes: ReadonlyArray<string>,
): Promise<void> {
  if (symbols.length === 0 || timeframes.length === 0) return;

  // Skip derived timeframes — those don't have their own cache; they
  // aggregate from 1D on demand. The 1D timeframe handles itself
  // through this prefetch when present.
  const realTfs = timeframes.filter((tf) => !isDerivedTimeframe(tf));
  if (realTfs.length === 0) return;

  const keys: Array<{ symbol: string; timeframe: string }> = [];
  for (const symbol of symbols) {
    for (const tf of realTfs) {
      const k = makeKey(symbol, tf);
      const entry = entries.get(k);
      // Skip pairs already loaded / in-flight — the existing entry
      // owns the load lifecycle and we don't want to overwrite a
      // network response that's already underway.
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
    // Fast path: typed-array buffers come straight from IDB structured
    // clone. `loadHistoryColumns` does up to six `TypedArray.set()`
    // copies — orders of magnitude faster than the per-candle loop the
    // old `loadHistory` path took on cold load.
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
  // Recompute every active derived (1W / 1M / …) once after the bulk
  // load so subscribers see consistent data.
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

/**
 * Subscribe to a derived timeframe (1W / 1M / 3M / 6M / 12M).
 *   - Holds an underlying 1D subscription so the daily series is loaded.
 *   - Tracks itself in `derivedSubscribers` so post-load and per-tick
 *     aggregation can find it.
 *   - Triggers an initial aggregate; subsequent updates are driven by the
 *     1D path (loadBars or applyScanSnapshot) calling `recomputeDerived`.
 */
function subscribeDerivedBars(
  symbol: string,
  tf: DerivedTimeframe,
  lookback: number,
): () => void {
  // Make sure the underlying 1D series will cover this lookback.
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

  // Try an initial aggregate now (may be a no-op if 1D isn't loaded yet —
  // loadBars's success path will trigger another aggregate when ready).
  fullAggregate(symbol, tf);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const e = entries.get(k);
    if (e !== undefined) e.refCount -= 1;
    const tracked = derivedSubscribers.get(symbol);
    if (tracked !== undefined) {
      // Only un-track if no other widget on the same (symbol, tf) is around.
      if ((e?.refCount ?? 0) <= 0) {
        tracked.delete(tf);
        if (tracked.size === 0) derivedSubscribers.delete(symbol);
      }
    }
    dailyDispose();
  };
}

/** Aggregate the full 1D series for `symbol` into `tf` and store the result. */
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

/** Re-aggregate just the trailing (in-progress) bar for `tf`. Called per tick. */
function recomputeTrailingDerived(symbol: string, tf: DerivedTimeframe): void {
  const dailyView = store.getView(symbol, "1D");
  if (dailyView === null) return;
  const bar = trailingDerivedBar(dailyView, tf);
  if (bar === null) return;
  store.addRealtime(symbol, tf, bar);
}

/** Run `fn` for every derived tf currently subscribed for `symbol`. */
function forEachDerived(
  symbol: string,
  fn: (tf: DerivedTimeframe) => void,
): void {
  const tracked = derivedSubscribers.get(symbol);
  if (tracked === undefined) return;
  for (const tf of tracked) fn(tf);
}

export interface SyncProgressFn {
  (done: number, total: number, lastSymbol: string, ok: boolean): void;
}

export interface CancelToken {
  readonly cancelled: boolean;
}

/**
 * Default parallelism for `persistBars`. Tuned conservatively:
 *   - The proxy multiplexes one upstream WS to TV; each chart session
 *     does ~5 message round-trips. A handful of concurrent sessions
 *     interleave fine over a single connection.
 *   - TV's upstream may rate-limit at higher fan-out — empirically 8 is a
 *     comfortable steady state without rejections.
 *   - The FSA write path is sequential per directory entry; high parallelism
 *     buys little there.
 */
const DEFAULT_CONCURRENCY = 8;

/**
 * Per-symbol freshness window for `persistBars`. If `updatedAt` was
 * written within this many ms, skip the network fetch and count the
 * symbol as already-done.
 *
 * Why short? Two cases this covers:
 *   - User clicks "Start sync" twice in a row by accident.
 *   - Sidepanel and full-tab popout both run sync at the same time —
 *     the workers race, but as soon as one realm writes a symbol the
 *     other realm's per-symbol check sees fresh and skips.
 *
 * 30 s is short enough that a deliberate re-sync several minutes later
 * still does real work, long enough to swallow concurrent realm runs.
 */
const PERSIST_FRESHNESS_MS = 30_000;

/**
 * Per-symbol /bars timeout during a sync. TV occasionally swallows bar
 * requests under rate-limit pressure; without a timeout the pending entry
 * sits forever, the worker slot stays pinned, and eventually all N workers
 * are stuck — sync hangs partway through "Fetching X/Y". Treating a slow
 * symbol as failed lets the worker move on; the retry pass in `syncAllBars`
 * sweeps stragglers up.
 */
const PERSIST_BARS_TIMEOUT_MS = 30_000;

/**
 * Bulk-persist daily candles for many symbols to FSA without keeping them
 * in memory. Used by the global "Sync market data" action — for thousands
 * of symbols, pinning every ring buffer in RAM is unworkable.
 *
 * Runs `concurrency` symbols in parallel via a simple worker pool: every
 * worker pulls the next index off a shared counter and processes it; the
 * pool drains when the counter passes the symbol-list length.
 *
 * The in-memory `OhlcvStore` is filled lazily by `subscribeBars` when a
 * screener actually displays a symbol. If a symbol is already in the store
 * (because a widget is showing it), this function refreshes that copy too.
 */
export async function persistBars(
  symbols: readonly string[],
  timeframe: string = "1D",
  count: number = FULL_REFRESH_COUNT,
  onProgress?: SyncProgressFn,
  cancel?: CancelToken,
  concurrency: number = DEFAULT_CONCURRENCY,
): Promise<{ ok: number; failed: number; failedSymbols: string[] }> {
  let nextIndex = 0;
  let completed = 0;
  let ok = 0;
  let failed = 0;
  const failedSymbols: string[] = [];

  const worker = async (): Promise<void> => {
    for (;;) {
      if (cancel?.cancelled === true) return;
      const i = nextIndex++;
      if (i >= symbols.length) return;
      const symbol = symbols[i]!;
      let success = false;
      try {
        // Skip the network fetch if another worker / realm just wrote
        // fresh bars for this (symbol, timeframe). Re-checked per
        // symbol — the freshness window is short, so the worker pool
        // still does real work; it only short-circuits genuinely
        // duplicated effort.
        const updatedAt = await readCandleFreshness(symbol, timeframe);
        const isFresh =
          updatedAt !== null && Date.now() - updatedAt < PERSIST_FRESHNESS_MS;
        if (isFresh) {
          success = true;
        } else {
          const result = await getBusClient().getBars(
            symbol,
            timeframe,
            count,
            { timeoutMs: PERSIST_BARS_TIMEOUT_MS },
          );
          const candles = barsToCandles(result.bars);
          try {
            getBusClient().closeChart(result.chartId);
          } catch {
            // best-effort
          }
          if (candles.length > 0) {
            await writeCandles(symbol, timeframe, candles);

            // If a screener is actively displaying this (symbol, tf), refresh
            // the in-memory store too so the live view reflects the new data.
            const k = makeKey(symbol, timeframe);
            const entry = entries.get(k);
            if (entry !== undefined) {
              store.loadHistory(symbol, timeframe, candles);
              entry.state = "loaded";
              entry.error = undefined;
              // 1D refresh → re-aggregate any derived TFs of this symbol.
              if (timeframe === "1D") {
                forEachDerived(symbol, (tf) => fullAggregate(symbol, tf));
              }
              notify();
            }
          }
          success = true;
        }
      } catch (err) {
        console.warn(
          `[terminal:bars-cache] persistBars(${symbol}, ${timeframe}) failed:`,
          err,
        );
      }
      // Progress is reported in completion order, not submission order — the
      // counter still advances monotonically, so the UI stays well-behaved.
      completed++;
      if (success) {
        ok++;
      } else {
        failed++;
        failedSymbols.push(symbol);
      }
      onProgress?.(completed, symbols.length, symbol, success);
    }
  };

  const pool = Math.max(1, Math.min(concurrency, symbols.length || 1));
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return { ok, failed, failedSymbols };
}

/**
 * Force-refresh `symbols` at `timeframe` (default 1D), pulling
 * FULL_REFRESH_COUNT candles per symbol and overwriting the FSA cache. Also
 * loads results into the in-memory store. Used for refreshing a small known
 * list; for thousands of symbols use `persistBars` instead.
 */
export async function refreshBars(
  symbols: readonly string[],
  timeframe: string = "1D",
  onProgress?: SyncProgressFn,
): Promise<{ ok: number; failed: number }> {
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < symbols.length; i++) {
    const symbol = symbols[i]!;
    const k = makeKey(symbol, timeframe);
    const entry = entries.get(k) ?? { state: "idle", refCount: 0 };
    entries.set(k, entry);
    entry.state = "loading";
    notify();
    try {
      await fetchAndStore(symbol, timeframe, FULL_REFRESH_COUNT, /* writeFsa */ true);
      entry.state = "loaded";
      entry.error = undefined;
      if (timeframe === "1D") {
        forEachDerived(symbol, (tf) => fullAggregate(symbol, tf));
      }
      ok++;
    } catch (err) {
      entry.state = "error";
      entry.error = err instanceof Error ? err.message : String(err);
      failed++;
    }
    onProgress?.(i + 1, symbols.length, symbol, entry.state === "loaded");
    notify();
  }
  return { ok, failed };
}

// ─── internal ───────────────────────────────────────────────────────

/**
 * Cap on concurrent `loadBars` invocations. Subscribing a 3,000-symbol
 * screener fires 3,000 reads at once; the browser's FSA queue serializes
 * them anyway, but a soft cap keeps the queue responsive (we yield slots
 * to the rest of the app between batches) and keeps `/bars` fetches from
 * stampeding the proxy on cache misses. 16 is empirically responsive.
 */
const LOAD_BARS_MAX_CONCURRENCY = 16;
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
      // 1) Try IDB cache first (only daily timeframe supported in v1).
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

      // 2) Network fetch — minimum lookback or MIN_INITIAL_BARS.
      const want = Math.max(lookback, MIN_INITIAL_BARS);
      await fetchAndStore(symbol, timeframe, want, /* writeFsa */ timeframe === "1D");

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
      console.warn(
        `[terminal:bars-cache] loadBars(${symbol}, ${timeframe}) failed:`,
        err,
      );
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
  writeFsa: boolean,
): Promise<void> {
  const result = await getBusClient().getBars(symbol, timeframe, count);
  const candles = barsToCandles(result.bars);
  store.loadHistory(symbol, timeframe, candles);
  try {
    getBusClient().closeChart(result.chartId);
  } catch {
    // best-effort
  }
  if (writeFsa && candles.length > 0) {
    try {
      await writeCandles(symbol, timeframe, candles);
    } catch (err) {
      console.warn(
        `[terminal:bars-cache] writeCandles(${symbol}, ${timeframe}) failed:`,
        err,
      );
    }
  }
}

/**
 * Snapshot of today's 1D OHLCV from the `/scan` poll. `t` is the bar's
 * timestamp in seconds since epoch (TV's `daily-bar.time` column).
 */
export interface ScanSnapshot {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/**
 * Apply a periodic `/scan` snapshot to today's 1D bar. Mutates only the
 * in-memory `OhlcvStore` — the FSA-backed candle cache stays untouched
 * because today's bar isn't final (the EOD background refresh writes
 * closed bars).
 *
 * If the loaded series ends on an older day than the snapshot, append a
 * new bar (handles the open-screener-across-midnight case). If the
 * snapshot is older than the trailing bar, drop it as stale.
 */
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

  // Stale snapshot — the loaded series already has a bar past this timestamp.
  if (snap.t < lastTs) return;

  // Same-day snapshot: skip when nothing changed (cheap fast-path that
  // saves a re-aggregate + notify across thousands of symbols).
  if (
    snap.t === lastTs &&
    snap.o === view.open[i] &&
    snap.h === view.high[i] &&
    snap.l === view.low[i] &&
    snap.c === view.close[i] &&
    snap.v === view.volume[i]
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

  // Trailing-bar update for every active derived timeframe of this symbol.
  forEachDerived(symbol, (tf) => recomputeTrailingDerived(symbol, tf));

  bumpSymbol(symbol);
  notify();
}

function isSameDay(t1: number, t2: number): boolean {
  const d1 = new Date(t1 * 1000);
  const d2 = new Date(t2 * 1000);
  if (
    d1.getUTCFullYear() === d2.getUTCFullYear() &&
    d1.getUTCMonth() === d2.getUTCMonth() &&
    d1.getUTCDate() === d2.getUTCDate()
  ) {
    return true;
  }
  const ist1 = Math.floor((t1 + 19800) / 86400);
  const ist2 = Math.floor((t2 + 19800) / 86400);
  return ist1 === ist2;
}

function applyQuoteSnapshotInternal(symbol: string, quote: QuoteData): boolean {
  const lp = quote.lp;
  if (typeof lp !== "number" || !Number.isFinite(lp)) {
    return false;
  }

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
  const curO = view.open[i]!;
  const curH = view.high[i]!;
  const curL = view.low[i]!;
  const curC = view.close[i]!;
  const curV = view.volume[i]!;

  const tickTs = quote.lp_time ?? Math.floor(Date.now() / 1000);

  // Stale quote tick from before the current daily bar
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
    // Session rollover — append a new daily bar
    const newO = typeof quote.open_price === "number" && quote.open_price > 0 ? quote.open_price : lp;
    const newH = typeof quote.high_price === "number" && quote.high_price > 0 ? Math.max(quote.high_price, lp) : lp;
    const newL = typeof quote.low_price === "number" && quote.low_price > 0 ? Math.min(quote.low_price, lp) : lp;
    const newC = lp;
    const newV = typeof quote.volume === "number" && quote.volume >= 0 ? quote.volume : 0;

    store.addRealtime(symbol, "1D", {
      t: tickTs,
      o: newO,
      h: newH,
      l: newL,
      c: newC,
      v: newV,
    });
  }

  forEachDerived(symbol, (tf) => recomputeTrailingDerived(symbol, tf));
  bumpSymbol(symbol);
  return true;
}

/**
 * Ingest a single real-time quote snapshot into the 1D store and recompute
 * trailing derived bars.
 */
export function applyQuoteSnapshot(symbol: string, quote: QuoteData): void {
  if (applyQuoteSnapshotInternal(symbol, quote)) {
    notify();
  }
}

/**
 * Ingest a batch of real-time quotes into the 1D store. Schedules a single
 * coalesced notify for all updated symbols.
 */
export function applyQuotesSnapshot(
  quotes: ReadonlyMap<string, QuoteData> | Record<string, QuoteData>,
): void {
  let anyChanged = false;
  if (quotes instanceof Map) {
    for (const [symbol, quote] of quotes) {
      if (applyQuoteSnapshotInternal(symbol, quote)) {
        anyChanged = true;
      }
    }
  } else {
    for (const [symbol, quote] of Object.entries(quotes)) {
      if (quote && applyQuoteSnapshotInternal(symbol, quote)) {
        anyChanged = true;
      }
    }
  }
  if (anyChanged) {
    notify();
  }
}

function barsToCandles(bars: Bar[]): Candle[] {
  return bars.map((b) => ({
    t: b[0],
    o: b[1],
    h: b[2],
    l: b[3],
    c: b[4],
    v: b[5],
  }));
}
