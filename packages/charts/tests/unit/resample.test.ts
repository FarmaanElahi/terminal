import { describe, expect, it } from "vitest";

import { SESSION_INFO } from "../../src/core/data.js";
import { buildTradeBars, resampleBars } from "../../src/core/resample.js";
import type { Trade } from "../../src/core/resample.js";
import { zonedTimeToUtc } from "../../src/core/session.js";
import { formatTimeframe } from "../../src/core/timeframe.js";
import type { Bar, Timeframe } from "../../src/core/types.js";

const session = SESSION_INFO;
const NY = session.timezone;

function bar(t: number, c: number, patch: Partial<Bar> = {}): Bar {
  return { t, o: c, h: c + 1, l: c - 1, c, v: 1, ...patch };
}

function nyWall(year: number, month: number, day: number, hour: number, minute: number): number {
  return zonedTimeToUtc(Date.UTC(year, month - 1, day, hour, minute), NY);
}

function trade(t: number, price: number, volume = 1): Trade {
  return { t, price, volume };
}

describe("session-aware time resampling", () => {
  const open = nyWall(2024, 1, 8, 9, 30);

  it("aggregates OHLCV and anchors 5m buckets to the session open", () => {
    const bars = [
      bar(open, 100, { o: 100, h: 101, l: 99, v: 10 }),
      bar(open + 60_000, 102, { o: 102, h: 103, l: 101, v: 20 }),
      bar(open + 2 * 60_000, 99, { o: 99, h: 104, l: 98, v: 30 }),
      bar(open + 3 * 60_000, 101, { o: 101, h: 102, l: 97, v: 40 }),
      bar(open + 4 * 60_000, 105, { o: 105, h: 106, l: 100, v: 50 }),
    ];
    const five = resampleBars(bars, "5m", { session });
    expect(five).toHaveLength(1);
    expect(five[0]).toEqual({
      t: open,
      o: 100,
      h: 106,
      l: 97,
      c: 105,
      v: 150,
    });
    expect(five[0]?.t).not.toBe(Date.UTC(2024, 0, 8, 9, 30));
    expect(five[0]?.t).toBe(Date.UTC(2024, 0, 8, 14, 30));
  });

  it("starts a new bucket exactly at the next session-aligned boundary", () => {
    const bars = [bar(open, 10), bar(open + 4 * 60_000, 11), bar(open + 5 * 60_000, 12)];
    const five = resampleBars(bars, "5m", { session });
    expect(five.map((item) => item.t)).toEqual([open, open + 5 * 60_000]);
  });

  it("uses exchange-local days, not UTC midnight", () => {
    const late = bar(nyWall(2024, 1, 8, 23, 30), 10);
    const early = bar(nyWall(2024, 1, 9, 0, 30), 11);
    const daily = resampleBars([late, early], "1D", { session });
    expect(daily).toHaveLength(2);
    expect(daily[0]?.t).toBe(late.t);
    expect(daily[1]?.t).toBe(early.t);
  });

  it("handles DST transitions without shifting session anchors", () => {
    const winter = nyWall(2024, 1, 8, 9, 30);
    const spring = nyWall(2024, 3, 11, 9, 30);
    const summer = nyWall(2024, 7, 8, 9, 30);
    const fall = nyWall(2024, 11, 4, 9, 30);
    expect(winter).toBe(Date.UTC(2024, 0, 8, 14, 30));
    expect(spring).toBe(Date.UTC(2024, 2, 11, 13, 30));
    expect(summer).toBe(Date.UTC(2024, 6, 8, 13, 30));
    expect(fall).toBe(Date.UTC(2024, 10, 4, 14, 30));
    for (const start of [winter, spring, summer, fall]) {
      const hourly = resampleBars([bar(start, 100), bar(start + 30 * 60_000, 101)], "1h", { session });
      expect(hourly).toHaveLength(1);
      expect(hourly[0]?.t).toBe(start);
    }
  });

  it("groups every intraday interval from a 390-minute session", () => {
    const bars = Array.from({ length: 390 }, (_, index) => {
      const price = 100 + index * 0.01;
      return bar(open + index * 60_000, price + 0.1, {
        o: price,
        h: price + 0.5,
        l: price - 0.5,
        v: 1,
      });
    });
    const expectations: Array<[Timeframe, number]> = [
      ["1m", 390],
      ["3m", 130],
      ["5m", 78],
      ["15m", 26],
      ["30m", 13],
      ["1h", 7],
      ["2h", 4],
      ["4h", 2],
    ];
    for (const [timeframe, count] of expectations) {
      const resampled = resampleBars(bars, timeframe, { session });
      expect(resampled, formatTimeframe(timeframe)).toHaveLength(count);
      expect(resampled[0]?.t).toBe(open);
    }
    const five = resampleBars(bars, "5m", { session });
    expect(five[0]).toMatchObject({ t: open, o: 100, h: 100.54, l: 99.5, c: 100.14, v: 5 });
    const fourHour = resampleBars(bars, "4h", { session });
    expect(fourHour.map((item) => item.t)).toEqual([open, open + 4 * 3_600_000]);
  });

  it("groups seconds into 5s, 15s and 30s bars", () => {
    const start = nyWall(2024, 1, 8, 9, 30);
    const bars = Array.from({ length: 30 }, (_, index) =>
      bar(start + index * 1000, index, {
        o: index,
        h: index + 1,
        l: index - 1,
        v: 1,
      }),
    );
    const five = resampleBars(bars, "5s", { session });
    expect(five).toHaveLength(6);
    expect(five[0]).toEqual({ t: start, o: 0, h: 5, l: -1, c: 4, v: 5 });
    expect(five[5]?.t).toBe(start + 25_000);
    expect(resampleBars(bars, "15s", { session })).toHaveLength(2);
    expect(resampleBars(bars, "30s", { session })).toHaveLength(1);
  });

  it("groups weekly, monthly, quarterly and yearly calendar buckets", () => {
    const bars = [
      bar(Date.UTC(2024, 0, 15), 10, { o: 10, h: 12, l: 9, v: 1 }),
      bar(Date.UTC(2024, 0, 19), 11, { o: 11, h: 13, l: 10, v: 2 }),
      bar(Date.UTC(2024, 0, 22), 12, { o: 12, h: 14, l: 11, v: 3 }),
      bar(Date.UTC(2024, 1, 15), 13, { o: 13, h: 15, l: 12, v: 4 }),
      bar(Date.UTC(2024, 3, 15), 14, { o: 14, h: 16, l: 13, v: 5 }),
      bar(Date.UTC(2024, 6, 15), 15, { o: 15, h: 17, l: 14, v: 6 }),
      bar(Date.UTC(2025, 0, 15), 16, { o: 16, h: 18, l: 15, v: 7 }),
    ];
    const weekly = resampleBars(bars, "1W");
    expect(weekly).toHaveLength(6);
    expect(weekly[0]).toMatchObject({ t: Date.UTC(2024, 0, 15), o: 10, h: 13, l: 9, c: 11, v: 3 });
    expect(resampleBars(bars, "1M")).toHaveLength(5);
    expect(resampleBars(bars, "3M")).toHaveLength(4);
    expect(resampleBars(bars, "12M")).toHaveLength(2);
  });

  it("sorts out-of-order input and tolerates null/missing bars", () => {
    const a = bar(open, 10, { o: 10, h: 12, l: 9, v: 1 });
    const b = bar(open + 60_000, 11, { o: 11, h: 13, l: 10, v: 2 });
    const c = bar(open + 2 * 60_000, 12, { o: 12, h: 14, l: 11, v: 3 });
    const sorted = resampleBars([a, b, c], "5m", { session });
    const shuffled = resampleBars([c, null, a, undefined, b] as unknown as Bar[], "5m", { session });
    expect(shuffled).toEqual(sorted);
    expect(shuffled).toHaveLength(1);
    expect(shuffled[0]).toMatchObject({ t: open, o: 10, h: 14, l: 9, c: 12, v: 6 });
  });

  it("keeps daily/weekly/monthly legacy behavior for daily input", () => {
    const daily = [
      bar(Date.UTC(2024, 0, 1), 10, { o: 10, h: 11, l: 9, v: 1 }),
      bar(Date.UTC(2024, 0, 2), 11, { o: 11, h: 12, l: 10, v: 2 }),
    ];
    expect(resampleBars(daily, "1D")).toEqual(daily);
  });

  it("rejects custom definitions without a trade stream", () => {
    expect(() => resampleBars([bar(open, 10)], "tick:100")).toThrow(/trade stream/i);
  });
});

describe("tick/volume/range bars", () => {
  it("builds tick bars with an exact trade count and a partial remainder", () => {
    const trades = Array.from({ length: 10 }, (_, index) => trade(1000 + index, 100 + index, 1));
    const bars = buildTradeBars(trades, "tick:4");
    expect(bars).toHaveLength(3);
    expect(bars[0]).toMatchObject({ t: 1000, o: 100, h: 103, l: 100, c: 103, v: 4 });
    expect(bars[1]).toMatchObject({ t: 1004, o: 104, c: 107, v: 4 });
    expect(bars[2]).toMatchObject({ t: 1008, o: 108, c: 109, v: 2 });
  });

  it("closes volume bars on the crossing trade and keeps the remainder", () => {
    const trades = [
      trade(1000, 100, 6),
      trade(1001, 101, 6),
      trade(1002, 102, 4),
      trade(1003, 103, 4),
    ];
    const bars = buildTradeBars(trades, "volume:10");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({ t: 1000, o: 100, h: 101, l: 100, c: 101, v: 12 });
    expect(bars[1]).toMatchObject({ t: 1002, o: 102, h: 103, l: 102, c: 103, v: 8 });
  });

  it("closes range bars when high-low reaches the threshold", () => {
    const trades = [
      trade(1000, 100),
      trade(1001, 101),
      trade(1002, 103),
      trade(1003, 104),
      trade(1004, 106),
    ];
    const bars = buildTradeBars(trades, "range:2");
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({ t: 1000, o: 100, h: 103, l: 100, c: 103, v: 3 });
    expect(bars[1]).toMatchObject({ t: 1003, o: 104, h: 106, l: 104, c: 106, v: 2 });
  });

  it("sorts out-of-order trades deterministically and keeps a partial final bar", () => {
    const trades = [
      trade(1003, 103),
      trade(1000, 100),
      trade(1002, 102),
      trade(1001, 101),
    ];
    const sorted = buildTradeBars(trades, "tick:2");
    const ordered = buildTradeBars([...trades].sort((a, b) => a.t - b.t), "tick:2");
    expect(sorted).toEqual(ordered);
    expect(sorted).toHaveLength(2);
    expect(sorted[1]).toMatchObject({ t: 1002, o: 102, c: 103, v: 2 });
  });

  it("rejects time-based timeframes", () => {
    expect(() => buildTradeBars([trade(1, 100)], "5m")).toThrow(/not a custom/i);
  });
});

describe("arbitrary time interval resampling", () => {
  const open = nyWall(2024, 1, 8, 9, 30);
  const minuteBars = Array.from({ length: 390 }, (_, index) => {
    const price = 100 + index * 0.01;
    return bar(open + index * 60_000, price + 0.1, {
      o: price,
      h: price + 0.5,
      l: price - 0.5,
      v: 1,
    });
  });

  it("resamples 7m, 45m and 3h intervals from the session open", () => {
    const seven = resampleBars(minuteBars, "7m", { session });
    expect(seven).toHaveLength(56);
    expect(seven[0]?.t).toBe(open);
    expect(seven[1]?.t).toBe(open + 7 * 60_000);
    expect(seven[0]).toMatchObject({ o: 100, h: 100.56, l: 99.5, c: 100.16, v: 7 });

    const fortyFive = resampleBars(minuteBars, "45m", { session });
    expect(fortyFive).toHaveLength(9);
    expect(fortyFive[1]?.t).toBe(open + 45 * 60_000);
    expect(fortyFive[8]?.t).toBe(open + 8 * 45 * 60_000);

    const threeHour = resampleBars(minuteBars, "3h", { session });
    expect(threeHour).toHaveLength(3);
    expect(threeHour.map((item) => item.t)).toEqual([
      open,
      open + 3 * 3_600_000,
      open + 6 * 3_600_000,
    ]);
  });

  it("resamples 90s intervals from a 1s source", () => {
    const start = nyWall(2024, 1, 8, 9, 30);
    const seconds = Array.from({ length: 180 }, (_, index) =>
      bar(start + index * 1000, 100 + index, { o: 100 + index, h: 101 + index, l: 99 + index, v: 1 }),
    );
    const ninety = resampleBars(seconds, "90s", { session });
    expect(ninety).toHaveLength(2);
    expect(ninety[0]).toMatchObject({ t: start, o: 100, h: 190, l: 99, c: 189, v: 90 });
    expect(ninety[1]?.t).toBe(start + 90_000);
  });

  it("resamples 2D, 2W and 6M calendar intervals", () => {
    const twoDayBars = [
      bar(Date.UTC(2024, 0, 8), 10, { o: 10, h: 12, l: 9, v: 1 }),
      bar(Date.UTC(2024, 0, 9), 11, { o: 11, h: 13, l: 10, v: 2 }),
      bar(Date.UTC(2024, 0, 10), 12, { o: 12, h: 14, l: 11, v: 3 }),
      bar(Date.UTC(2024, 0, 11), 13, { o: 13, h: 15, l: 12, v: 4 }),
    ];
    const twoDay = resampleBars(twoDayBars, "2D");
    expect(twoDay).toHaveLength(2);
    expect(twoDay[0]).toMatchObject({ t: Date.UTC(2024, 0, 8), o: 10, h: 13, l: 9, c: 11, v: 3 });
    expect(twoDay[1]).toMatchObject({ t: Date.UTC(2024, 0, 10), o: 12, c: 13, v: 7 });

    const weeklyBars = [
      bar(Date.UTC(2024, 0, 1), 10),
      bar(Date.UTC(2024, 0, 8), 11),
      bar(Date.UTC(2024, 0, 15), 12),
      bar(Date.UTC(2024, 0, 22), 13),
    ];
    const twoWeek = resampleBars(weeklyBars, "2W");
    expect(twoWeek).toHaveLength(3);
    expect(twoWeek[0]?.t).toBe(Date.UTC(2024, 0, 1));
    expect(twoWeek[1]?.t).toBe(Date.UTC(2024, 0, 8));
    expect(twoWeek[2]?.t).toBe(Date.UTC(2024, 0, 22));

    const monthlyBars = [
      bar(Date.UTC(2024, 0, 15), 10, { o: 10, h: 12, l: 9, v: 1 }),
      bar(Date.UTC(2024, 5, 15), 11, { o: 11, h: 13, l: 10, v: 2 }),
      bar(Date.UTC(2024, 6, 15), 12, { o: 12, h: 14, l: 11, v: 3 }),
      bar(Date.UTC(2024, 11, 15), 13, { o: 13, h: 15, l: 12, v: 4 }),
    ];
    const sixMonth = resampleBars(monthlyBars, "6M");
    expect(sixMonth).toHaveLength(2);
    expect(sixMonth[0]).toMatchObject({ t: Date.UTC(2024, 0, 15), o: 10, h: 13, l: 9, c: 11, v: 3 });
    expect(sixMonth[1]).toMatchObject({ t: Date.UTC(2024, 6, 15), o: 12, c: 13, v: 7 });
  });

  it("keeps arbitrary intervals session-anchored across DST", () => {
    const spring = nyWall(2024, 3, 11, 9, 30);
    const fall = nyWall(2024, 11, 4, 9, 30);
    for (const start of [spring, fall]) {
      const bars = Array.from({ length: 14 }, (_, index) => bar(start + index * 60_000, 100 + index));
      const seven = resampleBars(bars, "7m", { session });
      expect(seven).toHaveLength(2);
      expect(seven[0]?.t).toBe(start);
      expect(seven[1]?.t).toBe(start + 7 * 60_000);
    }
  });
});
