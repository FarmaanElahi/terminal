import { describe, expect, it } from "vitest";

import { DataStore, SYMBOLS, generateDailyBars, resampleBars } from "../src/core/data.js";
import type { Bar } from "../src/core/types.js";

function bar(t: number, c: number, patch: Partial<Bar> = {}): Bar {
  return {
    t,
    o: c,
    h: c + 1,
    l: c - 1,
    c,
    v: 1,
    ...patch,
  };
}

describe("data", () => {
  it("generates bars satisfying OHLC invariants", () => {
    const bars = generateDailyBars("NVDA", 200);
    expect(bars.length).toBe(200);
    for (const item of bars) {
      expect(item.h).toBeGreaterThanOrEqual(Math.max(item.o, item.c));
      expect(item.l).toBeLessThanOrEqual(Math.min(item.o, item.c));
      expect(item.h).toBeGreaterThan(0);
      expect(item.l).toBeGreaterThan(0);
      expect(item.v).toBeGreaterThan(0);
    }
    for (let i = 1; i < bars.length; i += 1) {
      const current = bars[i];
      const previous = bars[i - 1];
      if (!current || !previous) throw new Error("missing bar");
      expect(current.t).toBeGreaterThan(previous.t);
    }
  });

  it("generates deterministic, distinct series for configured symbols", () => {
    expect(SYMBOLS.length).toBeGreaterThanOrEqual(4);
    const a = generateDailyBars("NVDA", 20);
    const b = generateDailyBars("NVDA", 20);
    const c = generateDailyBars("AAPL", 20);
    expect(a).toEqual(b);
    expect(a.map((item) => item.c)).not.toEqual(c.map((item) => item.c));
  });

  it("aggregates OHLCV for weekly resampling", () => {
    const bars: Bar[] = [
      bar(Date.UTC(2024, 0, 1), 105, { o: 100, h: 110, l: 99, v: 10 }),
      bar(Date.UTC(2024, 0, 2), 102, { o: 105, h: 108, l: 101, v: 20 }),
      bar(Date.UTC(2024, 0, 3), 114, { o: 102, h: 115, l: 100, v: 30 }),
      bar(Date.UTC(2024, 0, 8), 118, { o: 114, h: 120, l: 113, v: 40 }),
    ];
    const weekly = resampleBars(bars, "1W");
    expect(weekly.length).toBe(2);
    expect(weekly[0]).toEqual({
      t: bars[0]?.t,
      o: 100,
      h: 115,
      l: 99,
      c: 114,
      v: 60,
    });
    expect(weekly[1]?.o).toBe(114);
    expect(weekly[1]?.c).toBe(118);
    expect(weekly[1]?.v).toBe(40);
  });

  it("groups monthly resampling by calendar month", () => {
    const bars: Bar[] = [
      bar(Date.UTC(2024, 0, 5), 11, { o: 10, h: 12, l: 9, v: 1 }),
      bar(Date.UTC(2024, 0, 25), 13, { o: 11, h: 14, l: 10, v: 2 }),
      bar(Date.UTC(2024, 1, 1), 14, { o: 13, h: 15, l: 12, v: 3 }),
    ];
    const monthly = resampleBars(bars, "1M");
    expect(monthly.length).toBe(2);
    expect(monthly[0]?.h).toBe(14);
    expect(monthly[0]?.l).toBe(9);
    expect(monthly[0]?.v).toBe(3);
    expect(monthly[1]?.o).toBe(13);
  });

  it("passes daily resampling through", () => {
    const bars = generateDailyBars("MSFT", 10);
    expect(resampleBars(bars, "1D")).toEqual(bars);
  });

  it("enforces its bar cap and supports prepend", () => {
    const store = new DataStore({ maxBars: 5 });
    store.setBars(Array.from({ length: 8 }, (_, i) => bar(i, i)));
    expect(store.length).toBe(5);
    expect(store.at(0)?.t).toBe(3);

    const roomy = new DataStore({ maxBars: 20 });
    roomy.setBars(Array.from({ length: 8 }, (_, i) => bar(100 + i, i)));
    const added = roomy.prepend([bar(1, 1), bar(2, 2), bar(3, 3)]);
    expect(added).toBe(3);
    expect(roomy.at(0)?.t).toBe(1);
    expect(roomy.length).toBe(11);
  });

  it("finds exact and nearest timestamps", () => {
    const store = new DataStore();
    store.setBars([bar(100, 1), bar(200, 2), bar(300, 3)]);
    expect(store.indexForTime(200)).toBe(1);
    expect(store.indexForTime(120)).toBe(0);
    expect(store.indexForTime(280)).toBe(2);
    expect(store.indexForTime(999)).toBe(2);
    expect(store.indexForTime(0)).toBe(0);
    expect(store.last()?.c).toBe(3);
  });

  it("merges a last-bar patch without changing the identity of earlier bars", () => {
    const store = new DataStore();
    store.setBars([bar(1, 10, { v: 1 }), bar(2, 20, { v: 2 })]);
    const first = store.at(0);
    store.updateLast({ c: 25, v: 3 });
    expect(store.at(0)).toBe(first);
    expect(store.last()).toEqual(bar(2, 20, { o: 20, h: 21, l: 19, c: 25, v: 3 }));
  });
});
