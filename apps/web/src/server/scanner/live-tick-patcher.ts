/**
 * LiveTickPatcher — Zero-allocation binary mutator for real-time market ticks.
 * Updates bar 499 (latest bar) in the MatrixStore buffer.
 * Zero non-null assertions (!).
 */

import type { LtpcTick } from "./feed-decoder.js";
import type { MatrixStore } from "./matrix-store.js";
import {
  BAR_COUNT,
  OFFSET_CLOSE,
  OFFSET_HIGH,
  OFFSET_LOW,
  OFFSET_VOLUME,
} from "./types.js";

const LAST_BAR_INDEX = BAR_COUNT - 1;

export class LiveTickPatcher {
  /**
   * Patches an incoming LTPC tick into the 500-day matrix buffer.
   * Updates close price, extends high/low extremes, and accumulates volume.
   */
  static patchTick(matrix: MatrixStore, symbol: string, tick: LtpcTick): void {
    let offset = matrix.getByteOffsetForSymbol(symbol);
    if (offset === undefined) {
      const idx = matrix.allocateOrGetIndex(symbol);
      offset = matrix.getByteOffset(idx);
    }

    const buf = matrix.buffer;

    const h = new Float32Array(buf, offset + OFFSET_HIGH, BAR_COUNT);
    const l = new Float32Array(buf, offset + OFFSET_LOW, BAR_COUNT);
    const c = new Float32Array(buf, offset + OFFSET_CLOSE, BAR_COUNT);
    const v = new Float32Array(buf, offset + OFFSET_VOLUME, BAR_COUNT);

    c[LAST_BAR_INDEX] = tick.ltp;

    const currentHigh = h[LAST_BAR_INDEX];
    if (currentHigh === undefined || Number.isNaN(currentHigh) || tick.ltp > currentHigh) {
      h[LAST_BAR_INDEX] = tick.ltp;
    }

    const currentLow = l[LAST_BAR_INDEX];
    if (currentLow === undefined || currentLow === 0 || Number.isNaN(currentLow) || tick.ltp < currentLow) {
      l[LAST_BAR_INDEX] = tick.ltp;
    }

    if (tick.ltq > 0) {
      const currentVol = v[LAST_BAR_INDEX];
      v[LAST_BAR_INDEX] =
        (currentVol === undefined || Number.isNaN(currentVol) ? 0 : currentVol) + tick.ltq;
    }
  }
}
