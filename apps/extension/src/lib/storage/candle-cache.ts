/**
 * Candle-cache — reads & writes `candles/{SAFE_SYMBOL}/{TIMEFRAME}.csv`.
 *
 * Format:
 *   t,o,h,l,c,v
 *   1700000000,100,101,99,100.5,1000
 *
 * CSV is ~60% smaller than equivalent JSONL (no repeated key names), still
 * human-readable, and trivial to parse. A future `codec: 'csv' | 'bin'`
 * seam is available if we outgrow it.
 */

import type { Candle } from "@terminal/shared";

import { fsStore } from "./fs-store.js";

const CANDLES_DIR = "candles";

/** NSE:RELIANCE → NSE_RELIANCE (filesystem-safe). */
function safeSymbol(symbol: string): string {
  return symbol.replace(/[^A-Za-z0-9_.-]/g, "_");
}

function cachePath(symbol: string, timeframe: string): string[] {
  return [CANDLES_DIR, safeSymbol(symbol), `${timeframe}.csv`];
}

export async function readCandles(
  symbol: string,
  timeframe: string,
): Promise<Candle[] | null> {
  const raw = await fsStore.readFile(cachePath(symbol, timeframe));
  if (raw === null) return null;
  return parseCsv(raw);
}

export async function writeCandles(
  symbol: string,
  timeframe: string,
  candles: readonly Candle[],
): Promise<void> {
  const csv = serializeCsv(candles);
  await fsStore.writeFile(cachePath(symbol, timeframe), csv);
}

// ---------------------------------------------------------------------------

function serializeCsv(candles: readonly Candle[]): string {
  const lines: string[] = ["t,o,h,l,c,v"];
  for (const c of candles) {
    lines.push(
      `${c.t},${formatNum(c.o)},${formatNum(c.h)},${formatNum(c.l)},${formatNum(c.c)},${formatNum(c.v)}`,
    );
  }
  return lines.join("\n") + "\n";
}

/**
 * Compact number formatting — integers stay integers, floats use `toString`
 * (which already strips trailing zeros). No scientific notation, no locale.
 */
function formatNum(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return String(n);
}

function parseCsv(raw: string): Candle[] {
  const lines = raw.split(/\r?\n/);
  if (lines.length === 0) return [];
  // First line is the header — check for sanity but don't enforce order, we
  // write it ourselves.
  const header = lines[0]!.trim().toLowerCase();
  const start = header.startsWith("t,") ? 1 : 0;
  const out: Candle[] = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (line === "") continue;
    const parts = line.split(",");
    if (parts.length < 6) continue;
    const t = Number(parts[0]);
    const o = Number(parts[1]);
    const h = Number(parts[2]);
    const l = Number(parts[3]);
    const c = Number(parts[4]);
    const v = Number(parts[5]);
    if (![t, o, h, l, c, v].every(Number.isFinite)) continue;
    out.push({ t, o, h, l, c, v });
  }
  return out;
}
