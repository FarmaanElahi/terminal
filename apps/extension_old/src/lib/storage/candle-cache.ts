/**
 * Candle cache — IndexedDB store of historical OHLCV bars per
 * `(symbol, timeframe)`.
 *
 * Was previously FSA-backed (`candles/{SAFE_SYMBOL}/{TIMEFRAME}.csv`),
 * moved to IDB so the SW can also read them — needed for chrome.alarms-
 * driven background work that wants historical bars (full-universe
 * sweeps, etc.) without round-tripping the proxy on every wake.
 *
 * Storage shape (one row per `(symbol, timeframe)`):
 *
 *   ```
 *   {
 *     key: "NSE:RELIANCE|1D",
 *     v: 2,                       // schema version
 *     t: Float64Array,            // timestamps (unix seconds)
 *     o, h, l, c, vol: Float64Array,  // OHLCV columns, all same length as t
 *     updatedAt: 1700000000000    // ms
 *   }
 *   ```
 *
 * **Why typed-array columns instead of `Candle[]`** — structured-clone
 * (the algorithm IDB uses to (de)serialise records) walks an object
 * graph and allocates a fresh JS object for every reachable node. A
 * single record's `Candle[]` of 5 000 bars is 5 000 small objects =
 * 5 000 allocations on read. At 3 000 symbols across 1–2 timeframes
 * that's ~15M allocations on cold load and the GC pressure dominates
 * the screener boot. Typed arrays are cloned as a buffer copy of the
 * underlying `ArrayBuffer` — six allocations per record, regardless of
 * bar count. ~10–50× faster end-to-end on the universe sweep.
 *
 * Old `bars: Candle[]` records are detected by version probing and
 * silently treated as misses; the user can `Settings → Clear candles`
 * to force a fresh sync. We don't auto-upgrade because the next sync
 * overwrites them anyway.
 */

import type { Candle } from "@terminal/shared";

import { getOne, openDB, putOne, STORE_CANDLES } from "./idb.js";

const SCHEMA_VERSION = 2;

interface CandleRecord {
  key: string;
  v: number;
  t: Float64Array;
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  vol: Float64Array;
  updatedAt: number;
}

/**
 * Column-oriented bar slice — what the cache returns and what the
 * `OhlcvStore.loadHistoryColumns` fast-path consumes. All six arrays
 * are guaranteed to have the same length.
 */
export interface BarColumns {
  t: Float64Array;
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  v: Float64Array;
}

function makeKey(symbol: string, timeframe: string): string {
  return `${symbol}|${timeframe}`;
}

function packCandles(candles: readonly Candle[]): BarColumns {
  const n = candles.length;
  const t = new Float64Array(n);
  const o = new Float64Array(n);
  const h = new Float64Array(n);
  const l = new Float64Array(n);
  const c = new Float64Array(n);
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = candles[i]!;
    t[i] = k.t;
    o[i] = k.o;
    h[i] = k.h;
    l[i] = k.l;
    c[i] = k.c;
    v[i] = k.v;
  }
  return { t, o, h, l, c, v };
}

function isCurrentRecord(rec: unknown): rec is CandleRecord {
  if (rec === null || typeof rec !== "object") return false;
  const r = rec as Partial<CandleRecord>;
  return (
    r.v === SCHEMA_VERSION &&
    r.t instanceof Float64Array &&
    r.o instanceof Float64Array &&
    r.h instanceof Float64Array &&
    r.l instanceof Float64Array &&
    r.c instanceof Float64Array &&
    r.vol instanceof Float64Array
  );
}

/**
 * Best-effort cache read. Returns `null` when the entry is missing,
 * uses an old schema, or any IDB error occurs — the caller treats
 * `null` as a cache miss and falls through to a proxy fetch.
 */
export async function readCandles(
  symbol: string,
  timeframe: string,
): Promise<BarColumns | null> {
  try {
    const rec = await getOne<unknown>(
      STORE_CANDLES,
      makeKey(symbol, timeframe),
    );
    if (!isCurrentRecord(rec)) return null;
    return { t: rec.t, o: rec.o, h: rec.h, l: rec.l, c: rec.c, v: rec.vol };
  } catch (err) {
    console.warn("[terminal:candle-cache] read failed:", err);
    return null;
  }
}

/**
 * Batch read — one IDB transaction, N gets queued in parallel inside it.
 * Massively faster than calling `readCandles` in a loop (which opens a
 * fresh transaction per call, paying ~1–5 ms transaction-setup cost
 * each — adds up to seconds for 3 000 symbols on cold load).
 *
 * Returns a map keyed by `${symbol}|${timeframe}` for cache hits with
 * the typed-array column buffers ready to feed straight into
 * `OhlcvStore.loadHistoryColumns`.
 */
export async function readManyCandles(
  keys: ReadonlyArray<{ symbol: string; timeframe: string }>,
): Promise<Map<string, BarColumns>> {
  if (keys.length === 0) return new Map();
  const db = await openDB();
  return new Promise<Map<string, BarColumns>>((resolve, reject) => {
    const out = new Map<string, BarColumns>();
    const tx = db.transaction(STORE_CANDLES, "readonly");
    const store = tx.objectStore(STORE_CANDLES);
    for (const { symbol, timeframe } of keys) {
      const k = makeKey(symbol, timeframe);
      const req = store.get(k);
      req.onsuccess = () => {
        const rec = req.result as unknown;
        if (isCurrentRecord(rec)) {
          out.set(k, {
            t: rec.t,
            o: rec.o,
            h: rec.h,
            l: rec.l,
            c: rec.c,
            v: rec.vol,
          });
        }
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Peek-only freshness probe. Returns the `updatedAt` (ms epoch) for a
 * `(symbol, timeframe)` cache entry, or `null` on miss / wrong schema /
 * IDB error. Avoids copying the column buffers — used by sync paths to
 * skip re-fetching symbols whose cached bars are still fresh.
 *
 * Both the UI's manual sync and the SW's chrome.alarms EOD refresh
 * funnel writes through `writeCandles`, which stamps `updatedAt`. Reading
 * just that field is the cheapest dedup check we can do across realms
 * (sidepanel + full-tab + SW all share the same IDB).
 */
export async function readCandleFreshness(
  symbol: string,
  timeframe: string,
): Promise<number | null> {
  try {
    const rec = await getOne<unknown>(
      STORE_CANDLES,
      makeKey(symbol, timeframe),
    );
    if (!isCurrentRecord(rec)) return null;
    return typeof rec.updatedAt === "number" ? rec.updatedAt : null;
  } catch (err) {
    console.warn("[terminal:candle-cache] freshness read failed:", err);
    return null;
  }
}

/**
 * Batched freshness probe — single IDB transaction, one get per key. The
 * EOD refresh and the manual sync both walk thousands of symbols; doing
 * one transaction beats N round-trips by orders of magnitude on cold
 * start.
 */
export async function readManyCandleFreshness(
  keys: ReadonlyArray<{ symbol: string; timeframe: string }>,
): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const db = await openDB();
  return new Promise<Map<string, number>>((resolve, reject) => {
    const out = new Map<string, number>();
    const tx = db.transaction(STORE_CANDLES, "readonly");
    const store = tx.objectStore(STORE_CANDLES);
    for (const { symbol, timeframe } of keys) {
      const k = makeKey(symbol, timeframe);
      const req = store.get(k);
      req.onsuccess = () => {
        const rec = req.result as unknown;
        if (isCurrentRecord(rec) && typeof rec.updatedAt === "number") {
          out.set(k, rec.updatedAt);
        }
      };
    }
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Best-effort cache write. Errors swallowed — the in-memory ring
 * buffer still has the bars for this session; next sync picks back up.
 */
export async function writeCandles(
  symbol: string,
  timeframe: string,
  candles: readonly Candle[],
): Promise<void> {
  try {
    const cols = packCandles(candles);
    const rec: CandleRecord = {
      key: makeKey(symbol, timeframe),
      v: SCHEMA_VERSION,
      t: cols.t,
      o: cols.o,
      h: cols.h,
      l: cols.l,
      c: cols.c,
      vol: cols.v,
      updatedAt: Date.now(),
    };
    await putOne(STORE_CANDLES, rec);
  } catch (err) {
    console.warn("[terminal:candle-cache] write failed:", err);
  }
}
