import { describe, expect, it, beforeEach } from "vitest";
import { MatrixStore } from "../matrix-store.js";
import { LiveTickPatcher } from "../live-tick-patcher.js";
import {
  decodeTimeframeBars,
  patchLiveMultiTimeframeBar,
} from "../candle-packer.js";

describe("LiveTickPatcher", () => {
  beforeEach(() => {
    LiveTickPatcher.reset();
  });

  it("patches close, updates high/low, and accumulates volume across 1D, 1W, and 1M", () => {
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

    const d1 = decodeTimeframeBars(buf, offset, "1D");
    const lastD1 = d1[d1.length - 1]!;
    expect(lastD1.c).toBe(2500);
    expect(lastD1.h).toBe(2500);
    expect(lastD1.l).toBe(2500);
    expect(lastD1.v).toBe(100);

    const w1 = decodeTimeframeBars(buf, offset, "1W");
    const lastW1 = w1[w1.length - 1]!;
    expect(lastW1.c).toBe(2500);
    expect(lastW1.v).toBe(100);

    const m1 = decodeTimeframeBars(buf, offset, "1M");
    const lastM1 = m1[m1.length - 1]!;
    expect(lastM1.c).toBe(2500);
    expect(lastM1.v).toBe(100);

    // Second tick: higher price
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2520,
      ltq: 50,
      ltt: 1700000001,
      cp: 2490,
    });

    const d2 = decodeTimeframeBars(buf, offset, "1D");
    const lastD2 = d2[d2.length - 1]!;
    expect(lastD2.c).toBe(2520);
    expect(lastD2.h).toBe(2520);
    expect(lastD2.l).toBe(2500);
    expect(lastD2.v).toBe(150);

    // Third tick: lower price
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltp: 2480,
      ltq: 75,
      ltt: 1700000002,
      cp: 2490,
    });

    const d3 = decodeTimeframeBars(buf, offset, "1D");
    const lastD3 = d3[d3.length - 1]!;
    expect(lastD3.c).toBe(2480);
    expect(lastD3.h).toBe(2520);
    expect(lastD3.l).toBe(2480);
    expect(lastD3.v).toBe(225);
  });

  it("deduplicates ticks with identical or older ltt to avoid inflated volume", () => {
    const matrix = new MatrixStore(10);
    const sym = "NSE:INFY";
    matrix.allocateOrGetIndex(sym);
    const offset = matrix.getByteOffsetForSymbol(sym)!;
    const buf = matrix.buffer;

    // First tick with trade at T=100
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE009A01021",
      ltp: 1500,
      ltq: 200,
      ltt: 1700000100,
      cp: 1490,
    });

    let d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(200);

    // Duplicate tick with same ltt (e.g., repeated quote frame with stale ltq)
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE009A01021",
      ltp: 1500,
      ltq: 200,
      ltt: 1700000100,
      cp: 1490,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    // Volume must not double to 400
    expect(d[d.length - 1]!.v).toBe(200);

    // Stale tick with older ltt (T=99)
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE009A01021",
      ltp: 1500,
      ltq: 150,
      ltt: 1700000099,
      cp: 1490,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(200);

    // Legitimate new trade with strictly greater ltt (T=101)
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE009A01021",
      ltp: 1505,
      ltq: 300,
      ltt: 1700000101,
      cp: 1490,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(500);
  });

  it("respects setLastLtt from REST snapshots and only accumulates strictly newer trades", () => {
    const matrix = new MatrixStore(10);
    const sym = "NSE:TCS";
    matrix.allocateOrGetIndex(sym);
    const offset = matrix.getByteOffsetForSymbol(sym)!;
    const buf = matrix.buffer;

    // Snapshot sets lastLtt to 1700000500
    LiveTickPatcher.setLastLtt(sym, 1700000500);

    // Incoming tick with timestamp <= snapshot timestamp is ignored for volume
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE467B01029",
      ltp: 3800,
      ltq: 50,
      ltt: 1700000500,
      cp: 3790,
    });

    let d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(0);

    // Newer trade at T=1700000505 accumulates
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE467B01029",
      ltp: 3805,
      ltq: 120,
      ltt: 1700000505,
      cp: 3790,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(120);
  });

  it("seamlessly continues accumulation after REST snapshot overrides baseline", () => {
    const matrix = new MatrixStore(10);
    const sym = "NSE:HDFCBANK";
    matrix.allocateOrGetIndex(sym);
    const offset = matrix.getByteOffsetForSymbol(sym)!;
    const buf = matrix.buffer;

    // 1. Initial REST snapshot sets baseline volume to 1,000,000
    patchLiveMultiTimeframeBar(buf, offset, {
      symbol: sym,
      open: 1600,
      high: 1620,
      low: 1595,
      close: 1615,
      volume: 1_000_000,
      timestamp: 1700001000,
    });
    LiveTickPatcher.setLastLtt(sym, 1700001000);

    let d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(1_000_000);

    // 2. Sub-second WebSocket ticks arrive and accumulate on top of baseline
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE040A01034",
      ltp: 1616,
      ltq: 500,
      ltt: 1700001001,
      cp: 1600,
    });
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE040A01034",
      ltp: 1616.5,
      ltq: 300,
      ltt: 1700001002,
      cp: 1600,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(1_000_800);

    // 3. 30s Poll snapshot arrives with authoritative exchange volume: 1,001,200
    patchLiveMultiTimeframeBar(buf, offset, {
      symbol: sym,
      open: 1600,
      high: 1622,
      low: 1595,
      close: 1617,
      volume: 1_001_200,
      timestamp: 1700001030,
    });
    LiveTickPatcher.setLastLtt(sym, 1700001030);

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(1_001_200);

    // 4. Live ticks continue to accumulate immediately after the snapshot override
    LiveTickPatcher.patchTick(matrix, sym, {
      instrumentKey: "NSE_EQ|INE040A01034",
      ltp: 1617.5,
      ltq: 150,
      ltt: 1700001031,
      cp: 1600,
    });

    d = decodeTimeframeBars(buf, offset, "1D");
    expect(d[d.length - 1]!.v).toBe(1_001_350);
  });
});

