import { describe, expect, it } from "vitest";
import { MatrixStore } from "../matrix-store.js";
import { LiveTickPatcher } from "../live-tick-patcher.js";
import {
  BAR_COUNT,
  OFFSET_CLOSE,
  OFFSET_HIGH,
  OFFSET_LOW,
  OFFSET_VOLUME,
} from "../types.js";

describe("LiveTickPatcher", () => {
  it("patches close, updates high/low, and accumulates volume", () => {
    const matrix = new MatrixStore(10);
    const sym = "NSE:RELIANCE";
    matrix.allocateOrGetIndex(sym);

    // First tick
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2500,
      ltq: 100,
      ltt: 1700000000,
      cp: 2490,
    });

    const offset = matrix.getByteOffsetForSymbol(sym)!;
    const buf = matrix.buffer;
    const last = BAR_COUNT - 1;

    const c = new Float32Array(buf, offset + OFFSET_CLOSE, BAR_COUNT);
    const h = new Float32Array(buf, offset + OFFSET_HIGH, BAR_COUNT);
    const l = new Float32Array(buf, offset + OFFSET_LOW, BAR_COUNT);
    const v = new Float32Array(buf, offset + OFFSET_VOLUME, BAR_COUNT);

    expect(c[last]).toBe(2500);
    expect(h[last]).toBe(2500);
    expect(l[last]).toBe(2500);
    expect(v[last]).toBe(100);

    // Second tick: higher price
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2520,
      ltq: 50,
      ltt: 1700000001,
      cp: 2490,
    });

    expect(c[last]).toBe(2520);
    expect(h[last]).toBe(2520);
    expect(l[last]).toBe(2500);
    expect(v[last]).toBe(150);

    // Third tick: lower price
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2480,
      ltq: 75,
      ltt: 1700000002,
      cp: 2490,
    });

    expect(c[last]).toBe(2480);
    expect(h[last]).toBe(2520);
    expect(l[last]).toBe(2480);
    expect(v[last]).toBe(225);
  });
});
