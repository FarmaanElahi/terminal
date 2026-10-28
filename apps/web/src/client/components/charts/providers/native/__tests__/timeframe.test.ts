import { describe, expect, it } from "vitest";
import type { Bar } from "../types.js";
import {
  aggregateBars,
  mergeBars,
  normalizeBars,
  parseTimeframe,
} from "../timeframe.js";

function bar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
): Bar {
  return { time, open, high, low, close, volume };
}

describe("parseTimeframe", () => {
  it("maps native intraday intervals", () => {
    expect(parseTimeframe("5m")).toMatchObject({
      kind: "intraday",
      sourceUnit: "minutes",
      sourceInterval: 5,
      aggregation: "none",
    });
    expect(parseTimeframe("1h")).toMatchObject({
      kind: "intraday",
      sourceUnit: "hours",
      sourceInterval: 1,
      aggregation: "none",
    });
  });

  it("maps custom intervals to a 1m/1h source plus aggregation", () => {
    expect(parseTimeframe("400m")).toMatchObject({
      sourceUnit: "minutes",
      sourceInterval: 1,
      aggregation: "intraday",
      targetMs: 400 * 60_000,
    });
    expect(parseTimeframe("6h")).toMatchObject({
      sourceUnit: "hours",
      sourceInterval: 1,
      aggregation: "intraday",
      targetMs: 6 * 3_600_000,
    });
  });

  it("maps daily, weekly and monthly targets to daily sources", () => {
    expect(parseTimeframe("1D")).toMatchObject({
      kind: "daily",
      sourceUnit: "days",
      sourceInterval: 1,
      aggregation: "none",
    });
    expect(parseTimeframe("2W")).toMatchObject({
      kind: "weekly",
      sourceUnit: "days",
      sourceInterval: 1,
      aggregation: "daily-to-week",
      multiplier: 2,
    });
    expect(parseTimeframe("3M")).toMatchObject({
      kind: "monthly",
      sourceUnit: "days",
      sourceInterval: 1,
      aggregation: "daily-to-month",
      multiplier: 3,
    });
  });

  it("maps Vela numeric canonical timeframes", () => {
    expect(parseTimeframe("1440")?.kind).toBe("daily");
    expect(parseTimeframe("10080")?.kind).toBe("weekly");
    expect(parseTimeframe("43200")?.kind).toBe("monthly");
  });

  it("rejects unknown values", () => {
    expect(parseTimeframe("")).toBeNull();
    expect(parseTimeframe("abc")).toBeNull();
    expect(parseTimeframe("0m")).toBeNull();
  });
});

describe("mergeBars", () => {
  it("deduplicates by open time and lets intraday win", () => {
    const historical = [bar(1, 10, 12, 9, 11, 100), bar(2, 11, 13, 10, 12, 200)];
    const intraday = [bar(2, 11, 15, 10, 14, 250)];
    expect(mergeBars(historical, intraday)).toEqual([
      bar(1, 10, 12, 9, 11, 100),
      bar(2, 11, 15, 10, 14, 250),
    ]);
  });

  it("repairs OHLC invariants and drops invalid bars", () => {
    const normalized = normalizeBars([
      bar(1, 10, 9, 11, 12, 5),
      bar(Number.NaN, 10, 10, 10, 10, 1),
      bar(2, 10, 10, 10, 10, Number.NaN),
    ]);
    expect(normalized).toEqual([
      bar(1, 10, 12, 10, 12, 5),
      bar(2, 10, 10, 10, 10, 0),
    ]);
  });
});

describe("aggregateBars", () => {
  it("builds a weekly bar from daily bars including today", () => {
    const plan = parseTimeframe("1W");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const daily = [
      bar(Date.UTC(2026, 9, 26), 100, 105, 99, 103, 10),
      bar(Date.UTC(2026, 9, 27), 103, 108, 102, 107, 20),
      bar(Date.UTC(2026, 9, 28), 107, 110, 104, 109, 30),
    ];
    expect(aggregateBars(daily, plan)).toEqual([
      bar(Date.UTC(2026, 9, 26), 100, 110, 99, 109, 60),
    ]);
  });

  it("anchors 2W buckets to a fixed Monday epoch", () => {
    const plan = parseTimeframe("2W");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const daily = [
      bar(Date.UTC(2026, 9, 26), 110, 111, 109, 110, 2),
      bar(Date.UTC(2026, 10, 2), 120, 121, 119, 120, 3),
    ];
    const result = aggregateBars(daily, plan);
    expect(result).toHaveLength(1);
    expect(result[0]?.time).toBe(Date.UTC(2026, 9, 26));
    expect(result[0]?.open).toBe(110);
    expect(result[0]?.close).toBe(120);
    expect(result[0]?.volume).toBe(5);
  });

  it("builds calendar-quarter 3M bars", () => {
    const plan = parseTimeframe("3M");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const daily = [
      bar(Date.UTC(2026, 0, 15), 100, 110, 99, 105, 1),
      bar(Date.UTC(2026, 2, 31), 105, 120, 104, 118, 2),
      bar(Date.UTC(2026, 3, 1), 118, 125, 117, 124, 3),
    ];
    const result = aggregateBars(daily, plan);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(bar(Date.UTC(2026, 0, 1), 100, 120, 99, 118, 3));
    expect(result[1]?.time).toBe(Date.UTC(2026, 3, 1));
  });

  it("aggregates 1m bars into 5m bars anchored to the session open", () => {
    const plan = parseTimeframe("5m");
    expect(plan).not.toBeNull();
    if (!plan) return;
    const custom = {
      ...plan,
      sourceInterval: 1,
      targetMs: 5 * 60_000,
      aggregation: "intraday" as const,
    };

    const sessionOpen = Date.UTC(2026, 9, 28, 3, 45);
    const minute = 60_000;
    const bars = Array.from({ length: 7 }, (_, index) =>
      bar(
        sessionOpen + index * minute,
        100 + index,
        101 + index,
        99 + index,
        100.5 + index,
        10,
      ),
    );

    const result = aggregateBars(bars, custom);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      time: sessionOpen,
      open: 100,
      close: 104.5,
      volume: 50,
    });
    expect(result[1]?.time).toBe(sessionOpen + 5 * minute);
    expect(result[1]?.volume).toBe(20);
  });

  it("aggregates 1m bars into 10m bars without UTC-floor drift", () => {
    const plan = parseTimeframe("10m");
    expect(plan).not.toBeNull();
    if (!plan) return;
    const custom = {
      ...plan,
      sourceInterval: 1,
      targetMs: 10 * 60_000,
      aggregation: "intraday" as const,
    };
    const sessionOpen = Date.UTC(2026, 9, 28, 3, 45);
    const minute = 60_000;
    const bars = Array.from({ length: 10 }, (_, index) =>
      bar(
        sessionOpen + index * minute,
        100 + index,
        101 + index,
        99 + index,
        100.5 + index,
        1,
      ),
    );
    const result = aggregateBars(bars, custom);
    expect(result).toHaveLength(1);
    expect(result[0]?.time).toBe(sessionOpen);
    expect(result[0]?.volume).toBe(10);
  });
});
