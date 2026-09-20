/**
 * Candle cache — IndexedDB store of historical OHLCV bars per (symbol, timeframe).
 * Uses columnar typed-array storage (Float64Array) for zero-allocation loads.
 * Zero non-null assertions (!).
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
    const k = candles[i];
    if (k) {
      t[i] = k.t;
      o[i] = k.o;
      h[i] = k.h;
      l[i] = k.l;
      c[i] = k.c;
      v[i] = k.v;
    }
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

export async function readManyCandles(
  keys: ReadonlyArray<{ symbol: string; timeframe: string }>,
): Promise<Map<string, BarColumns>> {
  if (keys.length === 0) return new Map();
  try {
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
  } catch (err) {
    console.warn("[terminal:candle-cache] readMany failed:", err);
    return new Map();
  }
}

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

export async function readManyCandleFreshness(
  keys: ReadonlyArray<{ symbol: string; timeframe: string }>,
): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  try {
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
  } catch (err) {
    console.warn("[terminal:candle-cache] readManyFreshness failed:", err);
    return new Map();
  }
}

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
