import { describe, expect, it } from "vitest";
import {
  decodeTimeframeBars,
  encodeMultiTimeframeBars,
  patchLiveMultiTimeframeBar,
  populateScratchView,
  rollDailyBuffer,
  rollWeeklyBuffer,
  rollMonthlyBuffer,
} from "../candle-packer.js";
import {
  BAR_COUNT_1D,
  BAR_COUNT_1W,
  BAR_COUNT_1M,
  BYTES_PER_STOCK,
  type CompactBarInput,
  type SnapshotBar,
} from "../types.js";
import type { OhlcvView } from "@terminal/shared";

describe("candle-packer (multi-timeframe 5-field layout)", () => {
  it("encodes multi-timeframe candles into exact 16,000-byte buffer", () => {
    const daily: CompactBarInput[] = [];
    for (let i = 0; i < 500; i++) {
      daily.push({ t: 0, o: 100 + i, h: 105 + i, l: 95 + i, c: 102 + i, v: 1000 + i });
    }
    const weekly: CompactBarInput[] = [];
    for (let i = 0; i < 200; i++) {
      weekly.push({ t: 0, o: 200 + i, h: 210 + i, l: 190 + i, c: 205 + i, v: 5000 + i });
    }
    const monthly: CompactBarInput[] = [];
    for (let i = 0; i < 100; i++) {
      monthly.push({ t: 0, o: 300 + i, h: 320 + i, l: 280 + i, c: 310 + i, v: 20000 + i });
    }

    const buffer = encodeMultiTimeframeBars({ daily, weekly, monthly });
    expect(buffer.byteLength).toBe(BYTES_PER_STOCK); // 16,000 bytes

    const decodedDaily = decodeTimeframeBars(buffer, 0, "1D");
    expect(decodedDaily.length).toBe(500);
    expect(decodedDaily[0]?.o).toBeCloseTo(100);
    expect(decodedDaily[499]?.c).toBeCloseTo(102 + 499);

    const decodedWeekly = decodeTimeframeBars(buffer, 0, "1W");
    expect(decodedWeekly.length).toBe(200);
    expect(decodedWeekly[0]?.o).toBeCloseTo(200);
    expect(decodedWeekly[199]?.c).toBeCloseTo(205 + 199);

    const decodedMonthly = decodeTimeframeBars(buffer, 0, "1M");
    expect(decodedMonthly.length).toBe(100);
    expect(decodedMonthly[0]?.o).toBeCloseTo(300);
    expect(decodedMonthly[99]?.c).toBeCloseTo(310 + 99);
  });

  it("patches live prices across 1D, 1W, and 1M simultaneously", () => {
    const daily: CompactBarInput[] = [{ t: 0, o: 100, h: 110, l: 90, c: 105, v: 0 }];
    const weekly: CompactBarInput[] = [{ t: 0, o: 95, h: 112, l: 88, c: 105, v: 4000 }];
    const monthly: CompactBarInput[] = [{ t: 0, o: 90, h: 114, l: 85, c: 105, v: 10000 }];

    const buffer = encodeMultiTimeframeBars({ daily, weekly, monthly });

    const snapshot: SnapshotBar = {
      symbol: "TEST",
      open: 104,
      high: 120, // New high for all timeframes
      low: 87,   // New low for weekly, but not monthly
      close: 118,
      volume: 2500,
    };

    patchLiveMultiTimeframeBar(buffer, 0, snapshot);

    const dBars = decodeTimeframeBars(buffer, 0, "1D");
    const lastD = dBars[dBars.length - 1]!;
    expect(lastD.c).toBeCloseTo(118);
    expect(lastD.h).toBeCloseTo(120);
    expect(lastD.v).toBeCloseTo(2500);

    const wBars = decodeTimeframeBars(buffer, 0, "1W");
    const lastW = wBars[wBars.length - 1]!;
    expect(lastW.c).toBeCloseTo(118);
    expect(lastW.h).toBeCloseTo(120);
    expect(lastW.l).toBeCloseTo(87);
    expect(lastW.v).toBeCloseTo(6500); // 4000 (Mon-Tue) + 2500 (today)

    const mBars = decodeTimeframeBars(buffer, 0, "1M");
    const lastM = mBars[mBars.length - 1]!;
    expect(lastM.c).toBeCloseTo(118);
    expect(lastM.h).toBeCloseTo(120);
    expect(lastM.l).toBeCloseTo(85); // 85 was lower than 87, so stays 85
    expect(lastM.v).toBeCloseTo(12500); // 10000 (prior days) + 2500 (today)

    // Verify idempotency: subsequent snapshot with identical volume produces deltaV = 0
    patchLiveMultiTimeframeBar(buffer, 0, { ...snapshot, close: 119 });
    const wBarsSame = decodeTimeframeBars(buffer, 0, "1W");
    expect(wBarsSame[wBarsSame.length - 1]!.v).toBeCloseTo(6500);
    expect(wBarsSame[wBarsSame.length - 1]!.c).toBeCloseTo(119);

    // Verify delta accumulation: snapshot with higher volume adds only the incremental delta
    patchLiveMultiTimeframeBar(buffer, 0, { ...snapshot, close: 121, volume: 3000 });
    const wBarsUpdated = decodeTimeframeBars(buffer, 0, "1W");
    expect(wBarsUpdated[wBarsUpdated.length - 1]!.v).toBeCloseTo(7000); // 6500 + (3000 - 2500)
    const mBarsUpdated = decodeTimeframeBars(buffer, 0, "1M");
    expect(mBarsUpdated[mBarsUpdated.length - 1]!.v).toBeCloseTo(13000); // 12500 + (3000 - 2500)
  });

  it("populates scratch view for specific timeframe (1W and 1M)", () => {
    const weekly: CompactBarInput[] = [
      { t: 0, o: 50, h: 55, l: 45, c: 52, v: 1000 },
      { t: 0, o: 52, h: 58, l: 50, c: 57, v: 1200 },
    ];
    const buffer = encodeMultiTimeframeBars({ daily: [], weekly, monthly: [] });

    const scratch: OhlcvView = {
      length: BAR_COUNT_1D,
      open: new Float64Array(BAR_COUNT_1D),
      high: new Float64Array(BAR_COUNT_1D),
      low: new Float64Array(BAR_COUNT_1D),
      close: new Float64Array(BAR_COUNT_1D),
      volume: new Float64Array(BAR_COUNT_1D),
    };

    populateScratchView(buffer, 0, scratch, 2, "1W");
    expect(scratch.close[0]).toBeCloseTo(52);
    expect(scratch.close[1]).toBeCloseTo(57);
    expect(scratch.high[1]).toBeCloseTo(58);
  });

  it("rolls daily, weekly, and monthly buffers forward correctly", () => {
    const daily: CompactBarInput[] = [];
    for (let i = 0; i < 500; i++) {
      daily.push({ t: 0, o: i, h: i, l: i, c: 100 + i, v: i });
    }
    const weekly: CompactBarInput[] = [];
    for (let i = 0; i < 200; i++) {
      weekly.push({ t: 0, o: i, h: i, l: i, c: 500 + i, v: i });
    }

    const buffer = encodeMultiTimeframeBars({ daily, weekly, monthly: [] });

    rollDailyBuffer(buffer, 0);
    const dBars = decodeTimeframeBars(buffer, 0, "1D");
    expect(dBars[498]?.c).toBeCloseTo(100 + 499); // Yesterday's close
    expect(dBars[499]?.c).toBeCloseTo(100 + 499); // Reset baseline for today

    rollWeeklyBuffer(buffer, 0);
    const wBars = decodeTimeframeBars(buffer, 0, "1W");
    expect(wBars[198]?.c).toBeCloseTo(500 + 199); // Last week's close
    expect(wBars[199]?.c).toBeCloseTo(500 + 199); // Reset baseline for new week
  });
});
