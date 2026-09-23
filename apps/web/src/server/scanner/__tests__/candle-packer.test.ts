import { describe, expect, it } from "vitest";
import {
  decodeBars,
  encodeBars,
  patchLiveBar,
  populateScratchView,
  rollStockBuffer,
  shiftRingBuffer,
} from "../candle-packer.js";
import { BAR_COUNT, BYTES_PER_STOCK, type CompactBarInput, type SnapshotBar } from "../types.js";
import type { OhlcvView } from "@terminal/shared";

describe("candle-packer", () => {
  it("encodes and decodes 500 candles accurately", () => {
    const candles: CompactBarInput[] = [];
    const baseTime = 1700000000;

    for (let i = 0; i < 500; i++) {
      candles.push({
        t: baseTime + i * 86400,
        o: 100 + i * 0.5,
        h: 105 + i * 0.5,
        l: 95 + i * 0.5,
        c: 102 + i * 0.5,
        v: 1000 + i * 10,
      });
    }

    const buffer = encodeBars(candles);
    expect(buffer.byteLength).toBe(BYTES_PER_STOCK);

    const decoded = decodeBars(buffer);
    expect(decoded.length).toBe(500);
    expect(decoded[0]?.t).toBe(baseTime);
    expect(decoded[0]?.o).toBeCloseTo(100);
    expect(decoded[499]?.c).toBeCloseTo(102 + 499 * 0.5);
    expect(decoded[499]?.v).toBe(1000 + 499 * 10);
  });

  it("right-aligns when fewer than 500 bars are provided", () => {
    const candles: CompactBarInput[] = [
      { t: 1000, o: 10, h: 12, l: 9, c: 11, v: 50 },
      { t: 2000, o: 11, h: 14, l: 10, c: 13, v: 80 },
    ];

    const buffer = encodeBars(candles);
    const decoded = decodeBars(buffer);
    expect(decoded.length).toBe(2);
    expect(decoded[0]?.t).toBe(1000);
    expect(decoded[1]?.t).toBe(2000);
  });

  it("shifts ring buffer left by 1 and commits new bar at index 499", () => {
    const candles: CompactBarInput[] = [];
    for (let i = 0; i < 500; i++) {
      candles.push({
        t: i,
        o: i,
        h: i,
        l: i,
        c: i,
        v: i,
      });
    }

    const buffer = encodeBars(candles);
    const newBar: CompactBarInput = {
      t: 9999,
      o: 500,
      h: 510,
      l: 490,
      c: 505,
      v: 25000,
    };

    shiftRingBuffer(buffer, 0, newBar);
    const decoded = decodeBars(buffer);

    expect(decoded.length).toBe(500);
    // Old bar 0 was dropped, bar 1 is now first
    expect(decoded[0]?.t).toBe(1);
    // New bar is at index 499
    expect(decoded[499]?.t).toBe(9999);
    expect(decoded[499]?.c).toBe(505);
  });

  it("patches bar 499 in-place with live snapshot values", () => {
    const candles: CompactBarInput[] = [
      { t: 1000, o: 100, h: 110, l: 90, c: 105, v: 1000 },
    ];
    const buffer = encodeBars(candles);

    const snapshot: SnapshotBar = {
      symbol: "TEST",
      open: 102,
      high: 115,
      low: 99,
      close: 112,
      volume: 5000,
    };

    patchLiveBar(buffer, 0, snapshot);
    const decoded = decodeBars(buffer);
    const lastBar = decoded[decoded.length - 1];

    expect(lastBar?.o).toBeCloseTo(102);
    expect(lastBar?.h).toBeCloseTo(115);
    expect(lastBar?.l).toBeCloseTo(99);
    expect(lastBar?.c).toBeCloseTo(112);
    expect(lastBar?.v).toBe(5000);
  });

  it("rolls stock buffer forward by 1 trading session: shifts yesterday to bar 498 and resets bar 499", () => {
    const candles: CompactBarInput[] = [];
    for (let i = 0; i < 500; i++) {
      candles.push({
        t: 1000 + i * 86400,
        o: 100 + i,
        h: 105 + i,
        l: 95 + i,
        c: 102 + i,
        v: 1000 + i,
      });
    }

    const buffer = encodeBars(candles);
    const sessionTs = 1790000000;

    rollStockBuffer(buffer, 0, sessionTs);

    const decoded = decodeBars(buffer);
    expect(decoded.length).toBe(500);

    // Old bar 499 (c = 102 + 499 = 601) is now at bar 498 (C.1)
    const prevBar = decoded[498];
    expect(prevBar?.t).toBe(1000 + 499 * 86400);
    expect(prevBar?.c).toBeCloseTo(601);
    expect(prevBar?.o).toBeCloseTo(599);

    // Bar 499 is initialized for the new session with all OHLC values equal to previous close
    const todayBar = decoded[499];
    expect(todayBar?.t).toBe(sessionTs);
    expect(todayBar?.o).toBeCloseTo(601);
    expect(todayBar?.h).toBeCloseTo(601);
    expect(todayBar?.l).toBeCloseTo(601);
    expect(todayBar?.c).toBeCloseTo(601);
    expect(todayBar?.v).toBe(0);
  });

  it("patches bar 499 and aligns bar 498 (C.1) with official exchange prevClose", () => {
    const candles: CompactBarInput[] = [
      { t: 1000, o: 100, h: 110, l: 90, c: 105, v: 1000 },
      { t: 2000, o: 105, h: 115, l: 95, c: 110, v: 1200 },
    ];
    const buffer = encodeBars(candles);

    const snapshot: SnapshotBar = {
      symbol: "TEST",
      open: 112,
      high: 120,
      low: 111,
      close: 118,
      volume: 8000,
      prevClose: 109.5, // Adjusted previous close from exchange
    };

    patchLiveBar(buffer, 0, snapshot);
    const decoded = decodeBars(buffer);

    const last = decoded[decoded.length - 1];
    const prev = decoded[decoded.length - 2];

    expect(last?.c).toBeCloseTo(118);
    expect(prev?.c).toBeCloseTo(109.5);
  });

  it("populates scratch OhlcvView with Float64 data", () => {
    const candles: CompactBarInput[] = [
      { t: 100, o: 10, h: 12, l: 8, c: 11, v: 500 },
      { t: 200, o: 11, h: 13, l: 9, c: 12, v: 600 },
    ];
    const buffer = encodeBars(candles);

    const scratch: OhlcvView = {
      length: BAR_COUNT,
      open: new Float64Array(BAR_COUNT),
      high: new Float64Array(BAR_COUNT),
      low: new Float64Array(BAR_COUNT),
      close: new Float64Array(BAR_COUNT),
      volume: new Float64Array(BAR_COUNT),
    };

    populateScratchView(buffer, 0, scratch, 2);

    expect(scratch.close[0]).toBeCloseTo(11);
    expect(scratch.close[1]).toBeCloseTo(12);
    expect(scratch.volume[0]).toBe(500);
    expect(scratch.volume[1]).toBe(600);
  });
});
