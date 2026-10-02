import { describe, expect, it } from "vitest";
import {
  aggregateMultiTimeframeBars,
  getIsoWeekKey,
  getMonthKey,
} from "../candle-aggregator.js";
import type { CompactBarInput } from "../types.js";

describe("candle-aggregator", () => {
  it("computes ISO week keys correctly across weekend sessions", () => {
    // 2026-09-28 (Monday)
    const mon = Math.floor(Date.UTC(2026, 8, 28, 9, 15, 0) / 1000);
    // 2026-10-02 (Friday)
    const fri = Math.floor(Date.UTC(2026, 9, 2, 15, 30, 0) / 1000);
    // 2026-10-03 (Saturday - special session)
    const sat = Math.floor(Date.UTC(2026, 9, 3, 11, 0, 0) / 1000);
    // 2026-10-04 (Sunday - special Muhurat)
    const sun = Math.floor(Date.UTC(2026, 9, 4, 18, 0, 0) / 1000);
    // 2026-10-05 (Next Monday)
    const nextMon = Math.floor(Date.UTC(2026, 9, 5, 9, 15, 0) / 1000);

    const weekKey = getIsoWeekKey(mon);
    expect(getIsoWeekKey(fri)).toBe(weekKey);
    expect(getIsoWeekKey(sat)).toBe(weekKey);
    expect(getIsoWeekKey(sun)).toBe(weekKey);
    expect(getIsoWeekKey(nextMon)).not.toBe(weekKey);
  });

  it("aggregates daily bars into proper weekly OHLCV", () => {
    const bars: CompactBarInput[] = [
      // Week 1 (Mon - Wed)
      { t: Math.floor(Date.UTC(2026, 8, 28) / 1000), o: 100, h: 110, l: 95, c: 105, v: 1000 },
      { t: Math.floor(Date.UTC(2026, 8, 29) / 1000), o: 106, h: 115, l: 102, c: 112, v: 1200 },
      { t: Math.floor(Date.UTC(2026, 8, 30) / 1000), o: 112, h: 113, l: 90, c: 92, v: 800 },
      // Saturday special session in same week
      { t: Math.floor(Date.UTC(2026, 9, 3) / 1000), o: 93, h: 98, l: 91, c: 96, v: 500 },
      // Week 2 (Next Mon)
      { t: Math.floor(Date.UTC(2026, 9, 5) / 1000), o: 97, h: 105, l: 96, c: 104, v: 1500 },
    ];

    const res = aggregateMultiTimeframeBars(bars);
    expect(res.weekly.length).toBe(2);

    const w1 = res.weekly[0]!;
    expect(w1.o).toBe(100);       // Mon Open
    expect(w1.h).toBe(115);       // Max High across week
    expect(w1.l).toBe(90);        // Min Low across week
    expect(w1.c).toBe(96);        // Sat Close
    expect(w1.v).toBe(3500);      // Sum of volumes: 1000 + 1200 + 800 + 500

    const w2 = res.weekly[1]!;
    expect(w2.o).toBe(97);
    expect(w2.h).toBe(105);
    expect(w2.l).toBe(96);
    expect(w2.c).toBe(104);
    expect(w2.v).toBe(1500);
  });

  it("aggregates daily bars into proper monthly OHLCV across month change", () => {
    const bars: CompactBarInput[] = [
      // September
      { t: Math.floor(Date.UTC(2026, 8, 28) / 1000), o: 200, h: 220, l: 195, c: 210, v: 5000 },
      { t: Math.floor(Date.UTC(2026, 8, 30) / 1000), o: 210, h: 225, l: 205, c: 215, v: 4000 },
      // October
      { t: Math.floor(Date.UTC(2026, 9, 1) / 1000), o: 216, h: 230, l: 212, c: 228, v: 6000 },
      { t: Math.floor(Date.UTC(2026, 9, 2) / 1000), o: 228, h: 235, l: 220, c: 222, v: 7000 },
    ];

    const res = aggregateMultiTimeframeBars(bars);
    expect(res.monthly.length).toBe(2);

    const sep = res.monthly[0]!;
    expect(sep.o).toBe(200);
    expect(sep.h).toBe(225);
    expect(sep.l).toBe(195);
    expect(sep.c).toBe(215);
    expect(sep.v).toBe(9000);

    const oct = res.monthly[1]!;
    expect(oct.o).toBe(216);
    expect(oct.h).toBe(235);
    expect(oct.l).toBe(212);
    expect(oct.c).toBe(222);
    expect(oct.v).toBe(13000);
  });
});
