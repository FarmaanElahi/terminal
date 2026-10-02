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
  /**
   * Patches an incoming LTPC tick into the multi-timeframe matrix buffer (1D, 1W, 1M).
   * Updates close price, extends high/low extremes, and accumulates volume across all timeframes.
   */
  static patchTick(matrix: MatrixStore, symbol: string, tick: LtpcTick): void {
    const offset = matrix.getByteOffsetForSymbol(symbol);
    if (offset === undefined) return;

    const buf = matrix.buffer;

    // Daily bar (bar 499)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1D, BAR_COUNT_1D, tick);
    // Weekly bar (bar 199)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1W, BAR_COUNT_1W, tick);
    // Monthly bar (bar 99)
    this.patchSubBlock(buf, offset + OFFSET_TIMEFRAME_1M, BAR_COUNT_1M, tick);
  }

  private static patchSubBlock(
    buf: ArrayBuffer,
    subOffset: number,
    barCount: number,
    tick: LtpcTick,
  ): void {
    const fieldBytes = barCount * 4;
    const h = new Float32Array(buf, subOffset + fieldBytes, barCount);
    const l = new Float32Array(buf, subOffset + fieldBytes * 2, barCount);
    const c = new Float32Array(buf, subOffset + fieldBytes * 3, barCount);
    const v = new Float32Array(buf, subOffset + fieldBytes * 4, barCount);

    const last = barCount - 1;
    c[last] = tick.ltp;

    const curH = h[last];
    if (curH === undefined || Number.isNaN(curH) || tick.ltp > curH) {
      h[last] = tick.ltp;
    }

    const curL = l[last];
    if (curL === undefined || curL === 0 || Number.isNaN(curL) || tick.ltp < curL) {
      l[last] = tick.ltp;
    }

    if (tick.ltq > 0) {
      const curV = v[last];
      v[last] = (curV === undefined || Number.isNaN(curV) ? 0 : curV) + tick.ltq;
    }
  }
}
