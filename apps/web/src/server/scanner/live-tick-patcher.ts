/**
 * LiveTickPatcher — Zero-allocation binary mutator for real-time market ticks.
 * Updates bar 499 (1D), bar 199 (1W), and bar 99 (1M) simultaneously in the MatrixStore buffer.
 * Zero non-null assertions (!).
 */

import type { LtpcTick } from "./feed-decoder.js";
import type { MatrixStore } from "./matrix-store.js";
import {
  BAR_COUNT_1D,
  BAR_COUNT_1W,
  BAR_COUNT_1M,
  OFFSET_TIMEFRAME_1D,
  OFFSET_TIMEFRAME_1W,
  OFFSET_TIMEFRAME_1M,
} from "./types.js";

export class LiveTickPatcher {
  private static readonly lastLttBySymbol = new Map<string, number>();

  /**
   * Resets timestamp tracking (used during test teardown or session rolls).
   */
  static reset(): void {
    this.lastLttBySymbol.clear();
  }

  /**
   * Updates the last seen trade timestamp for a symbol (e.g. from REST snapshot).
   */
  static setLastLtt(symbol: string, ltt: number): void {
    this.lastLttBySymbol.set(symbol, ltt);
  }

  /**
   * Patches an incoming LTPC tick into the multi-timeframe matrix buffer (1D, 1W, 1M).
   * Updates close price, extends high/low extremes, and accumulates volume across all timeframes.
   * Uses trade timestamp (ltt) deduplication to prevent duplicate packets from inflating volume.
   */
  static patchTick(matrix: MatrixStore, symbol: string, tick: LtpcTick): void {
    const offset = matrix.getByteOffsetForSymbol(symbol);
    if (offset === undefined) return;

    const prevLtt = this.lastLttBySymbol.get(symbol) ?? 0;
    const isNewTrade =
      tick.ltq > 0 && (tick.ltt === undefined || tick.ltt === 0 || tick.ltt > prevLtt);

    if (tick.ltt !== undefined && tick.ltt > 0) {
      this.lastLttBySymbol.set(symbol, tick.ltt);
    }

    const buf = matrix.buffer;

    // Daily bar (bar 499)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1D, BAR_COUNT_1D, tick, isNewTrade);
    // Weekly bar (bar 199)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1W, BAR_COUNT_1W, tick, isNewTrade);
    // Monthly bar (bar 99)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1M, BAR_COUNT_1M, tick, isNewTrade);
  }

  private static patchSubBlock(
    buf: ArrayBuffer,
    subOffset: number,
    barCount: number,
    tick: LtpcTick,
    isNewTrade: boolean,
  ): void {
    const fieldBytes = barCount * 4;
    const o = new Float32Array(buf, subOffset, barCount);
    const h = new Float32Array(buf, subOffset + fieldBytes, barCount);
    const l = new Float32Array(buf, subOffset + fieldBytes * 2, barCount);
    const c = new Float32Array(buf, subOffset + fieldBytes * 3, barCount);
    const v = new Float32Array(buf, subOffset + fieldBytes * 4, barCount);

    const last = barCount - 1;
    c[last] = tick.ltp;

    const curO = o[last];
    if (curO === undefined || Number.isNaN(curO)) {
      o[last] = tick.ltp;
    }

    const curH = h[last];
    if (curH === undefined || Number.isNaN(curH) || tick.ltp > curH) {
      h[last] = tick.ltp;
    }

    const curL = l[last];
    if (curL === undefined || curL === 0 || Number.isNaN(curL) || tick.ltp < curL) {
      l[last] = tick.ltp;
    }

    if (isNewTrade) {
      const curV = v[last];
      v[last] = (curV === undefined || Number.isNaN(curV) ? 0 : curV) + tick.ltq;
    }
  }
}
