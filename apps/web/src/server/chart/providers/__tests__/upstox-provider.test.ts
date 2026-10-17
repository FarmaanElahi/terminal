import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aggregateDailyToMonthly,
  aggregateDailyToWeekly,
  aggregateToCustomInterval,
  calculateLookbackDate,
  formatIstDate,
  getIsoWeekKey,
  getMonthKey,
  getStartOfTodayIstMs,
  hasCandleForToday,
  isWeekendIst,
  mergeCandles,
  mergeLiveDailyIntoMonthly,
  mergeLiveDailyIntoWeekly,
  resolveV3TimeframePlan,
  stepDateBack,
  UPSTOX_GENESIS_DATE,
  UpstoxDataProvider,
} from "../upstox-provider.js";
import { parseTicker } from "../registry.js";
import type { Env } from "../../../env.js";
import type { OHLCV } from "../types.js";

describe("Upstox V3 Timeframe Planner (No Timeframe Limits)", () => {
  it("resolves arbitrary minute timeframes natively or via aggregation", () => {
    expect(resolveV3TimeframePlan("1m")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("5m")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 5,
    });

    expect(resolveV3TimeframePlan("7m")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 7,
    });

    expect(resolveV3TimeframePlan("15m")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 15,
    });

    expect(resolveV3TimeframePlan("45m")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 45,
    });

    // Pure numeric string (TradingView convention)
    expect(resolveV3TimeframePlan("30")).toEqual({
      kind: "intraday",
      v3Unit: "minutes",
      v3Interval: 30,
    });
  });

  it("resolves hourly timeframes", () => {
    expect(resolveV3TimeframePlan("1h")).toEqual({
      kind: "intraday",
      v3Unit: "hours",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("2h")).toEqual({
      kind: "intraday",
      v3Unit: "hours",
      v3Interval: 2,
    });

    expect(resolveV3TimeframePlan("4h")).toEqual({
      kind: "intraday",
      v3Unit: "hours",
      v3Interval: 4,
    });
  });

  it("resolves daily and multi-day timeframes", () => {
    expect(resolveV3TimeframePlan("1D")).toEqual({
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("D")).toEqual({
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("3D")).toEqual({
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
      aggregateIntervalMs: 3 * 86_400_000,
    });
  });

  it("resolves weekly and multi-week timeframes", () => {
    expect(resolveV3TimeframePlan("1W")).toEqual({
      kind: "weekly",
      v3Unit: "weeks",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("W")).toEqual({
      kind: "weekly",
      v3Unit: "weeks",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("2W")).toEqual({
      kind: "weekly",
      v3Unit: "weeks",
      v3Interval: 1,
      multiplier: 2,
    });
  });

  it("resolves monthly and multi-month timeframes", () => {
    expect(resolveV3TimeframePlan("1M")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("M")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
    });

    expect(resolveV3TimeframePlan("3M")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
      multiplier: 3,
    });
  });

  it("resolves Vela canonical minute numbers for 1D, 1W, 1M, and multi-periods", () => {
    // 1440 = 1D, 2880 = 2D
    expect(resolveV3TimeframePlan("1440")).toEqual({
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
    });
    expect(resolveV3TimeframePlan("2880")).toEqual({
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
      multiplier: 2,
    });

    // 10080 = 1W, 20160 = 2W
    expect(resolveV3TimeframePlan("10080")).toEqual({
      kind: "weekly",
      v3Unit: "weeks",
      v3Interval: 1,
    });
    expect(resolveV3TimeframePlan("20160")).toEqual({
      kind: "weekly",
      v3Unit: "weeks",
      v3Interval: 1,
      multiplier: 2,
    });

    // 43200 = 1M, 86400 = 2M, 129600 = 3M
    expect(resolveV3TimeframePlan("43200")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
    });
    expect(resolveV3TimeframePlan("86400")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
      multiplier: 2,
    });
    expect(resolveV3TimeframePlan("129600")).toEqual({
      kind: "monthly",
      v3Unit: "months",
      v3Interval: 1,
      multiplier: 3,
    });
  });
});

describe("Candle Merging & Multi-Timeframe Conversion", () => {
  it("merges past historical sessions with active intraday session", () => {
    const historical: OHLCV[] = [
      { time: 1710000000000, open: 100, high: 105, low: 98, close: 104, volume: 1000 },
      { time: 1710000060000, open: 104, high: 106, low: 103, close: 105, volume: 1500 },
    ];

    const intraday: OHLCV[] = [
      // Overlapping bar with updated real-time close and volume
      { time: 1710000060000, open: 104, high: 107, low: 103, close: 106.5, volume: 1800 },
      // New ongoing forming bar
      { time: 1710000120000, open: 106.5, high: 108, low: 106, close: 107.5, volume: 800 },
    ];

    const merged = mergeCandles(historical, intraday);
    expect(merged.length).toBe(3);
    // Overlapping bar took intraday value
    expect(merged[1]?.close).toBe(106.5);
    expect(merged[1]?.high).toBe(107);
    expect(merged[1]?.volume).toBe(1800);
    // New bar appended
    expect(merged[2]?.time).toBe(1710000120000);
    expect(merged[2]?.close).toBe(107.5);
  });

  it("converts daily bars into standard ISO Weekly candles (Monday to Sunday)", () => {
    // Week 1: Mon 2026-03-09 to Fri 2026-03-13
    // Week 2: Mon 2026-03-16 to Tue 2026-03-17 (active ongoing week)
    const monW1 = Date.UTC(2026, 2, 9, 0, 0, 0); // 00:00:00 UTC
    const wedW1 = Date.UTC(2026, 2, 11, 0, 0, 0);
    const friW1 = Date.UTC(2026, 2, 13, 0, 0, 0);

    const monW2 = Date.UTC(2026, 2, 16, 0, 0, 0);
    const tueW2 = Date.UTC(2026, 2, 17, 0, 0, 0); // today's live intraday daily bar

    const dailyBars: OHLCV[] = [
      { time: monW1, open: 100, high: 105, low: 95, close: 102, volume: 1000 },
      { time: wedW1, open: 102, high: 110, low: 101, close: 108, volume: 1200 },
      { time: friW1, open: 108, high: 109, low: 104, close: 105, volume: 1500 },
      // Next week
      { time: monW2, open: 105, high: 112, low: 103, close: 110, volume: 2000 },
      { time: tueW2, open: 110, high: 115, low: 109, close: 114, volume: 2500 },
    ];

    const weekly = aggregateDailyToWeekly(dailyBars);
    expect(weekly.length).toBe(2);

    // Week 1 verification:
    expect(weekly[0]?.time).toBe(monW1);
    expect(weekly[0]?.open).toBe(100);
    expect(weekly[0]?.high).toBe(110);
    expect(weekly[0]?.low).toBe(95);
    expect(weekly[0]?.close).toBe(105);
    expect(weekly[0]?.volume).toBe(3700);

    // Week 2 (active ongoing week) verification:
    expect(weekly[1]?.time).toBe(monW2);
    expect(weekly[1]?.open).toBe(105);
    expect(weekly[1]?.high).toBe(115);
    expect(weekly[1]?.low).toBe(103);
    expect(weekly[1]?.close).toBe(114); // reflects today's live close
    expect(weekly[1]?.volume).toBe(4500); // reflects today's live volume
  });

  it("converts daily bars into Calendar Monthly candles (including ongoing month)", () => {
    // January bars
    const jan1 = Date.UTC(2026, 0, 2, 3, 45, 0);
    const jan30 = Date.UTC(2026, 0, 30, 3, 45, 0);
    // February ongoing month bars
    const feb2 = Date.UTC(2026, 1, 2, 3, 45, 0);
    const feb15 = Date.UTC(2026, 1, 15, 3, 45, 0); // today's live bar

    const dailyBars: OHLCV[] = [
      { time: jan1, open: 200, high: 210, low: 195, close: 205, volume: 5000 },
      { time: jan30, open: 205, high: 220, low: 200, close: 215, volume: 6000 },
      { time: feb2, open: 215, high: 225, low: 210, close: 222, volume: 4000 },
      { time: feb15, open: 222, high: 235, low: 220, close: 230, volume: 7000 },
    ];

    const monthly = aggregateDailyToMonthly(dailyBars);
    expect(monthly.length).toBe(2);

    // Month 1 (January):
    expect(monthly[0]?.open).toBe(200);
    expect(monthly[0]?.high).toBe(220);
    expect(monthly[0]?.low).toBe(195);
    expect(monthly[0]?.close).toBe(215);
    expect(monthly[0]?.volume).toBe(11000);

    // Month 2 (February - ongoing):
    expect(monthly[1]?.open).toBe(215);
    expect(monthly[1]?.high).toBe(235);
    expect(monthly[1]?.low).toBe(210);
    expect(monthly[1]?.close).toBe(230); // includes today's live close
    expect(monthly[1]?.volume).toBe(11000);
  });
});

describe("UpstoxDataProvider V3 Integration", () => {
  let mockEnv: Env;
  let mockBucket: any;

  beforeEach(() => {
    mockBucket = {
      get: vi.fn().mockResolvedValue({
        json: async () => ({
          "NSE:RELIANCE": "NSE_EQ|INE002A01018",
          "NSE:TCS": "NSE_EQ|INE467B01029",
        }),
      }),
    };

    mockEnv = {
      SYMBOLS_BUCKET: mockBucket,
      UPSTOX_SECRET: "mock_upstox_token_123",
    } as unknown as Env;
  });

  it("fetches V3 historical and V3 intraday and merges them for 15m timeframe", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-03-01T15:00:00+05:30"));
    const historicalBars = [
      ["2024-02-29T09:15:00+05:30", 2490, 2500, 2485, 2500, 150, 0],
    ];
    const intradayBars = [
      ["2024-03-01T09:30:00+05:30", 2500, 2515, 2495, 2510, 200, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: intradayBars } }),
        } as any;
      }
      if (urlStr.includes("/v3/historical-candle/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: historicalBars } }),
        } as any;
      }
      return { ok: true, json: async () => ({}) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", {});

    expect(bars.length).toBe(2);
    expect(bars[0]?.close).toBe(2500);
    expect(bars[1]?.close).toBe(2510);

    // Verify V3 URL structure was called
    const calls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("/v3/historical-candle/NSE_EQ%7CINE002A01018/minutes/15"))).toBe(true);
    expect(calls.some((u) => u.includes("/v3/historical-candle/intraday/NSE_EQ%7CINE002A01018/minutes/15"))).toBe(true);

    fetchSpy.mockRestore();
    vi.useRealTimers();
  });

  it("handles weekly timeframe by fetching native weekly bars and merging today's live daily candle", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-11T15:00:00+05:30"));
    // Upstox native weekly bar for this week (covering Monday-Tuesday)
    const histWeekly = [
      ["2026-03-09T00:00:00+05:30", 100, 110, 95, 108, 2500, 0],
    ];
    // Today's live daily bar from intraday (Wednesday)
    const intraDaily = [
      ["2026-03-11T09:15:00+05:30", 108, 115, 107, 112, 2000, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: intraDaily } }),
        } as any;
      }
      if (urlStr.includes("/weeks/1/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: histWeekly } }),
        } as any;
      }
      return { ok: true, json: async () => ({}) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const weeklyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1W", {});

    expect(weeklyBars.length).toBe(1);
    // Weekly bar encapsulates the week + today (open = Mon open, high = max high, low = min low, close = today close, volume = sum)
    expect(weeklyBars[0]?.open).toBe(100);
    expect(weeklyBars[0]?.high).toBe(115);
    expect(weeklyBars[0]?.low).toBe(95);
    expect(weeklyBars[0]?.close).toBe(112);
    expect(weeklyBars[0]?.volume).toBe(4500);

    // Verify V3 native weeks endpoint was called
    const calls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("/v3/historical-candle/NSE_EQ%7CINE002A01018/weeks/1"))).toBe(true);

    fetchSpy.mockRestore();
    vi.useRealTimers();
  });

  it("supports arbitrary non-standard timeframes (e.g. 7m) with zero timeframe limits", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-03-01T15:00:00+05:30"));
    const historicalBars = [
      ["2024-02-29T09:15:00+05:30", 100, 102, 99, 101, 100, 0],
    ];
    const intradayBars = [
      ["2024-03-01T09:22:00+05:30", 101, 105, 101, 104, 150, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: intradayBars } }),
        } as any;
      }
      if (urlStr.includes("/v3/historical-candle/")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: historicalBars } }),
        } as any;
      }
      return { ok: true, json: async () => ({}) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "7m", {});

    expect(bars.length).toBe(2);
    const calls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("/v3/historical-candle/NSE_EQ%7CINE002A01018/minutes/7"))).toBe(true);

    fetchSpy.mockRestore();
    vi.useRealTimers();
  });

  it("calculates lookback dates dynamically based on target limit and timeframe", () => {
    const toDateStr = "2026-10-15";

    // Daily: 500 bars -> at least 800 calendar days
    const daily500Plan = resolveV3TimeframePlan("1D");
    const daily500From = calculateLookbackDate(toDateStr, daily500Plan, 500);
    const diffDaysDaily500 = Math.round((new Date(toDateStr).getTime() - new Date(daily500From).getTime()) / 86_400_000);
    expect(diffDaysDaily500).toBeGreaterThanOrEqual(800);

    // Daily: 1000 bars -> at least 1600 calendar days
    const daily1000From = calculateLookbackDate(toDateStr, daily500Plan, 1000);
    const diffDaysDaily1000 = Math.round((new Date(toDateStr).getTime() - new Date(daily1000From).getTime()) / 86_400_000);
    expect(diffDaysDaily1000).toBeGreaterThanOrEqual(1600);

    // Intraday: 1m 500 bars (375 bars/day -> 2 trading days -> ~11 calendar days)
    const intra1mPlan = resolveV3TimeframePlan("1m");
    const intra1mFrom = calculateLookbackDate(toDateStr, intra1mPlan, 500);
    const diffDaysIntra1m = Math.round((new Date(toDateStr).getTime() - new Date(intra1mFrom).getTime()) / 86_400_000);
    expect(diffDaysIntra1m).toBeGreaterThanOrEqual(10);

    // Intraday: 15m 500 bars (25 bars/day -> 20 trading days -> ~38 calendar days)
    const intra15mPlan = resolveV3TimeframePlan("15m");
    const intra15mFrom = calculateLookbackDate(toDateStr, intra15mPlan, 500);
    const diffDaysIntra15m = Math.round((new Date(toDateStr).getTime() - new Date(intra15mFrom).getTime()) / 86_400_000);
    expect(diffDaysIntra15m).toBeGreaterThanOrEqual(35);
  });

  it("bridges holiday/weekend gaps when initial range has zero candles older than range.to", async () => {
    // Sunday 2026-10-11 at 12:00:00 IST
    const sundayMs = new Date("2026-10-11T12:00:00+05:30").getTime();
    // Friday 2026-10-09 daily candle
    const fridayDaily = [
      ["2026-10-09T09:15:00+05:30", 2500, 2520, 2490, 2515, 100000, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      // If query is strictly Sat-Sun, return empty candles (market closed)
      if (urlStr.includes("2026-10-11/2026-10-10") || urlStr.includes("2026-10-11/2026-10-11")) {
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: [] } }),
        } as any;
      }
      // Gap-bridge fetch extending backward across the weekend
      return {
        ok: true,
        json: async () => ({ status: "success", data: { candles: fridayDaily } }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Request with range.to landing on Sunday
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: sundayMs,
      limit: 10,
    });

    // Should have bridged the weekend gap and returned the Friday candle
    expect(bars.length).toBeGreaterThan(0);
    expect(bars[0]?.close).toBe(2515);
    expect(bars[0]?.time).toBeLessThan(sundayMs);

    fetchSpy.mockRestore();
  });

  it("does not pollute past historical queries with today's live candle", async () => {
    // Past historical query in year 2024
    const pastToMs = new Date("2024-03-01T15:30:00+05:30").getTime();
    const pastDaily = [
      ["2024-03-01T09:15:00+05:30", 1200, 1220, 1195, 1210, 50000, 0],
    ];
    // Today's live candle in 2026
    const todayLive = [
      ["2026-10-15T09:15:00+05:30", 2600, 2650, 2590, 2640, 80000, 0],
    ];

    let intradayCalled = false;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        intradayCalled = true;
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: todayLive } }),
        } as any;
      }
      return {
        ok: true,
        json: async () => ({ status: "success", data: { candles: pastDaily } }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: pastToMs,
      limit: 50,
    });

    expect(intradayCalled).toBe(false);
    expect(bars.length).toBe(1);
    expect(bars[0]?.time).toBeLessThan(new Date("2025-01-01").getTime());
    expect(bars[0]?.close).toBe(1210);

    fetchSpy.mockRestore();
  });

  it("chunks wide intraday queries (> 25 days) into <= 25-day slices to prevent UDAPI1148", async () => {
    const slice1 = [
      ["2026-10-15T09:15:00+05:30", 200, 205, 198, 202, 1000, 0],
    ];
    const slice2 = [
      ["2026-09-15T09:15:00+05:30", 195, 201, 194, 200, 1200, 0],
    ];

    const sliceCalls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      sliceCalls.push(urlStr);
      if (sliceCalls.length === 1) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: slice1 } }) } as any;
      }
      return { ok: true, json: async () => ({ status: "success", data: { candles: slice2 } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Range spanning ~45 days (exceeds Upstox 30-day limit)
    const fromMs = new Date("2026-09-01T09:15:00+05:30").getTime();
    const toMs = new Date("2026-10-15T15:30:00+05:30").getTime();

    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1m", {
      from: fromMs,
      to: toMs,
      limit: 5000,
    });

    expect(bars.length).toBe(2);
    // Verified that multiple chunked historical calls were made
    expect(sliceCalls.length).toBeGreaterThanOrEqual(2);

    fetchSpy.mockRestore();
  });

  it("clamps historical requests to UPSTOX_GENESIS_DATE (2000-01-01) to prevent UDAPI1148", async () => {
    const historicalCalls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      historicalCalls.push(urlStr);
      return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Left-scroll query in year 2005 for weekly candles (lookback 7300 days = 20 years would normally go to 1985)
    const toMs = new Date("2005-01-15T00:00:00+05:30").getTime();
    await provider.getBars(parseTicker("NSE:RELIANCE"), "1W", {
      to: toMs,
      limit: 100,
    });

    expect(historicalCalls.length).toBeGreaterThan(0);
    for (const call of historicalCalls) {
      // Must never request dates earlier than 2000-01-01
      const parts = call.split("/");
      const fromDate = parts[parts.length - 1];
      const toDate = parts[parts.length - 2];
      expect(fromDate != null && fromDate >= UPSTOX_GENESIS_DATE).toBe(true);
      expect(toDate != null && toDate >= UPSTOX_GENESIS_DATE).toBe(true);
    }

    fetchSpy.mockRestore();
  });

  it("always sends requests for 1-day ahead to prevent boundary truncation", async () => {
    const requestedUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      requestedUrls.push(urlStr);
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [
              ["2026-10-15T00:00:00+05:30", 100, 105, 95, 102, 1000, 0],
              ["2026-10-14T00:00:00+05:30", 98, 101, 96, 99, 1000, 0],
            ],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Requested toDate is 2026-10-15
    const toMs = new Date("2026-10-15T15:30:00+05:30").getTime();
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: toMs,
      limit: 10,
    });

    // Initial historical request for 2026-10-15 must be 1-day ahead (2026-10-16)
    expect(requestedUrls[0]).toContain("/days/1/2026-10-16/");
    // Post-filtering by range.to preserves candles <= toMs
    expect(bars.length).toBe(2);
    expect(bars[bars.length - 1]?.close).toBe(102);

    fetchSpy.mockRestore();
  });
});

describe("Overfetching & In-Memory Candle Caching to Prevent Rate Limits", () => {
  let mockEnv: Env;
  let mockBucket: any;

  beforeEach(() => {
    mockBucket = {
      get: vi.fn().mockResolvedValue({
        json: async () => ({
          "NSE:RELIANCE": "NSE_EQ|INE002A01018",
        }),
      }),
    };
    mockEnv = {
      SYMBOLS_BUCKET: mockBucket,
      UPSTOX_ACCESS_TOKEN: "mock_token",
    } as unknown as Env;
  });

  it("pre-fetches at least 25 calendar days for small intraday requests (e.g. 5 candles)", async () => {
    let requestedUrl = "";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      requestedUrl = urlStr;
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [
              ["2026-10-15T09:15:00+05:30", 100, 105, 99, 102, 1000, 0],
              ["2026-10-15T09:30:00+05:30", 102, 106, 101, 105, 1200, 0],
            ],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // User or chart asks for just 5 candles on 15m
    await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 5 });

    expect(requestedUrl).toBeTruthy();
    // Parse toDate and fromDate from URL: /v3/historical-candle/{key}/{unit}/{interval}/{toDate}/{fromDate}
    const parts = requestedUrl.split("/");
    const fromDate = parts[parts.length - 1] ?? "";
    const toDate = parts[parts.length - 2] ?? "";
    const diffDays = Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86_400_000);

    // Verified: Upstox request span is at least 25 calendar days even though only 5 candles were requested!
    expect(diffDays).toBeGreaterThanOrEqual(25);

    fetchSpy.mockRestore();
  });

  it("executes pass-through requests directly without in-memory cache retention", async () => {
    const historicalBars = [
      ["2026-10-10T09:15:00+05:30", 100, 105, 99, 102, 1000, 0],
      ["2026-10-11T09:15:00+05:30", 102, 106, 101, 104, 1100, 0],
      ["2026-10-12T09:15:00+05:30", 104, 108, 103, 107, 1200, 0],
      ["2026-10-13T09:15:00+05:30", 107, 110, 105, 109, 1300, 0],
      ["2026-10-14T09:15:00+05:30", 109, 112, 108, 111, 1400, 0],
    ];

    let fetchCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      fetchCount++;
      return {
        ok: true,
        json: async () => ({ status: "success", data: { candles: historicalBars } }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Request 1: Initial load
    const bars1 = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 2 });
    expect(bars1.length).toBeGreaterThanOrEqual(2);
    expect(fetchCount).toBe(1);

    // Request 2: Pass-through executes direct Upstox call with zero cache dependency
    const bars2 = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 3 });
    expect(bars2.length).toBeGreaterThanOrEqual(3);
    expect(fetchCount).toBe(2);

    // Request 3: Pass-through executes direct Upstox call
    const bars3 = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 4 });
    expect(bars3.length).toBeGreaterThanOrEqual(4);
    expect(fetchCount).toBe(3);

    fetchSpy.mockRestore();
  });

  it("passes through requests for 1D, 1W, and 1M directly to Upstox", async () => {
    const dailyCandles = Array.from({ length: 30 }, (_, i) => {
      const day = String(i + 1).padStart(2, "0");
      return [`2026-03-${day}T09:15:00+05:30`, 100 + i, 105 + i, 95 + i, 102 + i, 1000, 0];
    });

    let fetchCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      fetchCount++;
      return {
        ok: true,
        json: async () => ({ status: "success", data: { candles: dailyCandles } }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // 1. Query Daily
    const dailyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 3 });
    expect(dailyBars.length).toBeGreaterThanOrEqual(3);
    expect(fetchCount).toBe(1);

    // 2. Query Weekly — passes through to Upstox and aggregates
    const weeklyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1W", { limit: 1 });
    expect(weeklyBars.length).toBeGreaterThanOrEqual(1);
    expect(fetchCount).toBe(2);

    // 3. Query Monthly — passes through to Upstox and aggregates
    const monthlyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1M", { limit: 1 });
    expect(monthlyBars.length).toBeGreaterThanOrEqual(1);
    expect(fetchCount).toBe(3);


    fetchSpy.mockRestore();
  });

  it("handles concurrent pass-through requests cleanly without race conditions", async () => {
    let fetchCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      fetchCount++;
      // Simulate network latency
      await new Promise((r) => setTimeout(r, 20));
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [["2026-10-15T09:15:00+05:30", 500, 510, 495, 505, 1000, 0]],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Fire 3 concurrent requests simultaneously
    const [res1, res2, res3] = await Promise.all([
      provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 1 }),
      provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 1 }),
      provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 1 }),
    ]);

    expect(res1.length).toBe(1);
    expect(res2.length).toBe(1);
    expect(res3.length).toBe(1);
    expect(fetchCount).toBe(3);

    fetchSpy.mockRestore();
  });

  it("backs off and enters cooldown when Upstox responds with HTTP 429 Too Many Requests", async () => {
    let callCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      callCount++;
      return {
        ok: false,
        status: 429,
        text: async () => "Rate limit exceeded",
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // First call triggers 429
    const bars1 = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", {});
    expect(bars1.length).toBe(0);
    expect(callCount).toBe(1);

    // Second call immediately afterwards should be blocked by cooldown, not hammering Upstox
    const bars2 = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", {});
    expect(bars2.length).toBe(0);
    expect(callCount).toBe(1); // Did not make a second request to Upstox!

    fetchSpy.mockRestore();
  });

  it("actively fetches older chunks backwards to fill up target limit when initial chunk is insufficient", async () => {
    // Two distinct historical chunks
    const chunk1 = [
      ["2026-10-15T09:15:00+05:30", 104, 108, 103, 107, 1000, 0],
      ["2026-10-15T09:30:00+05:30", 107, 110, 106, 109, 1200, 0],
    ];
    const chunk2 = [
      ["2026-09-10T09:15:00+05:30", 98, 102, 97, 100, 800, 0],
      ["2026-09-10T09:30:00+05:30", 100, 105, 99, 104, 900, 0],
    ];

    let fetchCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      fetchCount++;
      if (fetchCount === 1) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: chunk1 } }) } as any;
      }
      return { ok: true, json: async () => ({ status: "success", data: { candles: chunk2 } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // User or chart explicitly requests limit: 4
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 4 });

    // Both chunks were retrieved to fill the requested 4 candles
    expect(bars.length).toBe(4);
    expect(fetchCount).toBe(2);
    expect(bars[0]?.time).toBeLessThan(bars[bars.length - 1]?.time ?? 0);

    fetchSpy.mockRestore();
  });

  it("stops backward limit-filling immediately when genesis is reached without hammering Upstox", async () => {
    const chunk1 = [
      ["2026-10-15T09:15:00+05:30", 104, 108, 103, 107, 1000, 0],
    ];

    let fetchCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      fetchCount++;
      if (fetchCount === 1) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: chunk1 } }) } as any;
      }
      // Upstream has no older candles (empty data)
      return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Caller requests 100 candles, but symbol only has 1 candle ever
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 100 });

    expect(bars.length).toBe(1);
    // Did not loop 10 times — terminated as soon as genesis was reached
    expect(fetchCount).toBeLessThanOrEqual(2);

    fetchSpy.mockRestore();
  });

  describe("Smart Conditional Intraday Calls", () => {
    it("identifies weekend days in IST timezone correctly", () => {
      // Saturday in IST: 2026-10-17 10:00 IST
      expect(isWeekendIst(new Date("2026-10-17T10:00:00+05:30"))).toBe(true);
      // Sunday in IST: 2026-10-18 10:00 IST
      expect(isWeekendIst(new Date("2026-10-18T10:00:00+05:30"))).toBe(true);
      // Monday in IST: 2026-10-19 10:00 IST
      expect(isWeekendIst(new Date("2026-10-19T10:00:00+05:30"))).toBe(false);
      // Thursday in IST: 2026-10-15 10:00 IST
      expect(isWeekendIst(new Date("2026-10-15T10:00:00+05:30"))).toBe(false);
      // Friday in IST: 2026-10-16 15:30 IST
      expect(isWeekendIst(new Date("2026-10-16T15:30:00+05:30"))).toBe(false);

      // Cross-midnight UTC timezone edge cases:
      // Friday 20:00 UTC = Saturday 01:30 IST (+5:30) -> Saturday (weekend)
      expect(isWeekendIst(new Date("2026-10-16T20:00:00Z"))).toBe(true);
      // Sunday 20:00 UTC = Monday 01:30 IST (+5:30) -> Monday (weekday)
      expect(isWeekendIst(new Date("2026-10-18T20:00:00Z"))).toBe(false);
    });

    it("detects whether candles already cover today's session in IST", () => {
      const todayStr = "2026-10-15";

      // Empty candle list
      expect(hasCandleForToday([], todayStr)).toBe(false);

      // Most recent candle is yesterday (2026-10-14)
      const yesterdayCandle: OHLCV = {
        time: Date.UTC(2026, 9, 14),
        open: 100,
        high: 105,
        low: 95,
        close: 102,
        volume: 1000,
      };
      expect(hasCandleForToday([yesterdayCandle], todayStr)).toBe(false);

      // Most recent candle is today (2026-10-15 daily bar: Date.UTC(2026, 9, 15))
      const todayDailyCandle: OHLCV = {
        time: Date.UTC(2026, 9, 15),
        open: 102,
        high: 108,
        low: 101,
        close: 106,
        volume: 1500,
      };
      expect(hasCandleForToday([yesterdayCandle, todayDailyCandle], todayStr)).toBe(true);

      // Most recent candle is today (2026-10-15 intraday bar)
      const todayIntraCandle: OHLCV = {
        time: new Date("2026-10-15T14:30:00+05:30").getTime(),
        open: 106,
        high: 107,
        low: 105,
        close: 106.5,
        volume: 200,
      };
      expect(hasCandleForToday([yesterdayCandle, todayIntraCandle], todayStr)).toBe(true);
    });

    it("skips intraday API call on weekends (Saturday / Sunday)", async () => {
      // Mock system time to Saturday 2026-10-17 11:00:00 IST
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-17T11:00:00+05:30"));

      const histBars = [
        ["2026-10-16T00:00:00+05:30", 2500, 2520, 2490, 2515, 100000, 0], // Friday candle
      ];

      let intradayCalled = false;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v3/historical-candle/intraday/")) {
          intradayCalled = true;
          return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
        }
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: histBars } }),
        } as any;
      });

      const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
      const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 10 });

      expect(bars.length).toBe(1);
      expect(bars[0]?.close).toBe(2515);
      // Intraday API call MUST be skipped on weekends
      expect(intradayCalled).toBe(false);

      fetchSpy.mockRestore();
      vi.useRealTimers();
    });

    it("skips intraday API call on Sunday", async () => {
      // Mock system time to Sunday 2026-10-18 14:00:00 IST
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-18T14:00:00+05:30"));

      const histBars = [
        ["2026-10-16T09:15:00+05:30", 2500, 2520, 2490, 2515, 100000, 0],
      ];

      let intradayCalled = false;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v3/historical-candle/intraday/")) {
          intradayCalled = true;
          return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
        }
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: histBars } }),
        } as any;
      });

      const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
      const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 10 });

      expect(bars.length).toBe(1);
      expect(intradayCalled).toBe(false);

      fetchSpy.mockRestore();
      vi.useRealTimers();
    });

    it("skips intraday API call when historical data already covers today's date", async () => {
      // Mock system time to Thursday 2026-10-15 17:30:00 IST (after market hours, data archived)
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-15T17:30:00+05:30"));

      // Historical response already includes today's candle (2026-10-15)
      const histBars = [
        ["2026-10-14T00:00:00+05:30", 2480, 2500, 2470, 2495, 80000, 0],
        ["2026-10-15T00:00:00+05:30", 2500, 2530, 2495, 2525, 95000, 0],
      ];

      let intradayCalled = false;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v3/historical-candle/intraday/")) {
          intradayCalled = true;
          return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
        }
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: histBars } }),
        } as any;
      });

      const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
      const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 10 });

      expect(bars.length).toBe(2);
      expect(bars[1]?.close).toBe(2525);
      // Intraday API call MUST be skipped because historical data already covers today
      expect(intradayCalled).toBe(false);

      fetchSpy.mockRestore();
      vi.useRealTimers();
    });

    it("calls intraday API on a weekday when historical data does NOT cover today", async () => {
      // Mock system time to Thursday 2026-10-15 11:30:00 IST (active market hours)
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-15T11:30:00+05:30"));

      // Historical only has yesterday and earlier (up to 2026-10-14)
      const histBars = [
        ["2026-10-14T09:15:00+05:30", 2480, 2500, 2470, 2495, 80000, 0],
      ];
      // Intraday has today's live session bar
      const liveBars = [
        ["2026-10-15T09:15:00+05:30", 2500, 2530, 2495, 2525, 95000, 0],
      ];

      let intradayCalled = false;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes("/v3/historical-candle/intraday/")) {
          intradayCalled = true;
          return { ok: true, json: async () => ({ status: "success", data: { candles: liveBars } }) } as any;
        }
        return {
          ok: true,
          json: async () => ({ status: "success", data: { candles: histBars } }),
        } as any;
      });

      const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
      const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 10 });

      expect(bars.length).toBe(2);
      // Intraday API MUST be called on weekday when today is not yet covered by historical
      expect(intradayCalled).toBe(true);

      fetchSpy.mockRestore();
      vi.useRealTimers();
    });
  });
});

describe("mergeLiveDailyIntoWeekly and mergeLiveDailyIntoMonthly", () => {
  it("merges active live daily bar into existing weekly candle", () => {
    // Existing weekly bar for week of Oct 12, 2026 (Mon-Wed)
    const mondayMs = Date.UTC(2026, 9, 12);
    const existingWeekly: OHLCV[] = [
      {
        time: mondayMs,
        open: 2500,
        high: 2550,
        low: 2480,
        close: 2530,
        volume: 300_000,
      },
    ];

    // Live daily bar for Thursday Oct 15, 2026
    const thursMs = Date.UTC(2026, 9, 15);
    const liveDaily: OHLCV = {
      time: thursMs,
      open: 2535,
      high: 2580, // New weekly high
      low: 2520,
      close: 2575, // New weekly close
      volume: 120_000,
    };

    const merged = mergeLiveDailyIntoWeekly(existingWeekly, liveDaily);
    expect(merged.length).toBe(1);
    expect(merged[0]?.time).toBe(mondayMs);
    expect(merged[0]?.open).toBe(2500); // Preserved from Monday open
    expect(merged[0]?.high).toBe(2580); // Updated to higher of existing and live
    expect(merged[0]?.low).toBe(2480); // Preserved lowest
    expect(merged[0]?.close).toBe(2575); // Updated to live close
    expect(merged[0]?.volume).toBe(420_000); // 300_000 + 120_000
  });

  it("handles holiday week where Upstox returned Tuesday timestamp for weekly bar", () => {
    // Monday was holiday, Upstox returned Tuesday Oct 13 as bar time
    const tuesdayMs = Date.UTC(2026, 9, 13);
    const existingWeekly: OHLCV[] = [
      {
        time: tuesdayMs,
        open: 2520,
        high: 2540,
        low: 2510,
        close: 2535,
        volume: 100_000,
      },
    ];

    // Live daily bar for Wednesday Oct 14
    const wedMs = Date.UTC(2026, 9, 14);
    const liveDaily: OHLCV = {
      time: wedMs,
      open: 2535,
      high: 2560,
      low: 2490, // New weekly low
      close: 2500,
      volume: 150_000,
    };

    const merged = mergeLiveDailyIntoWeekly(existingWeekly, liveDaily);
    expect(merged.length).toBe(1);
    // Normalized to Monday of that ISO week
    expect(merged[0]?.time).toBe(Date.UTC(2026, 9, 12));
    expect(merged[0]?.open).toBe(2520);
    expect(merged[0]?.high).toBe(2560);
    expect(merged[0]?.low).toBe(2490);
    expect(merged[0]?.close).toBe(2500);
    expect(merged[0]?.volume).toBe(250_000);
  });

  it("appends new forming weekly candle on Monday when none exists in historical data", () => {
    // Past weekly bar for previous week
    const lastWeekMondayMs = Date.UTC(2026, 9, 5);
    const pastWeekly: OHLCV[] = [
      {
        time: lastWeekMondayMs,
        open: 2450,
        high: 2510,
        low: 2440,
        close: 2495,
        volume: 500_000,
      },
    ];

    // Live daily bar for Monday Oct 12
    const currentMondayMs = Date.UTC(2026, 9, 12);
    const liveDaily: OHLCV = {
      time: currentMondayMs,
      open: 2500,
      high: 2530,
      low: 2490,
      close: 2525,
      volume: 80_000,
    };

    const merged = mergeLiveDailyIntoWeekly(pastWeekly, liveDaily);
    expect(merged.length).toBe(2);
    expect(merged[1]?.time).toBe(currentMondayMs);
    expect(merged[1]?.open).toBe(2500);
    expect(merged[1]?.high).toBe(2530);
    expect(merged[1]?.low).toBe(2490);
    expect(merged[1]?.close).toBe(2525);
    expect(merged[1]?.volume).toBe(80_000);
  });

  it("merges active live daily bar into existing monthly candle", () => {
    // Existing monthly bar for Oct 1, 2026
    const oct1Ms = Date.UTC(2026, 9, 1);
    const existingMonthly: OHLCV[] = [
      {
        time: oct1Ms,
        open: 2400,
        high: 2600,
        low: 2380,
        close: 2550,
        volume: 2_000_000,
      },
    ];

    // Live daily bar for Oct 15, 2026
    const oct15Ms = Date.UTC(2026, 9, 15);
    const liveDaily: OHLCV = {
      time: oct15Ms,
      open: 2560,
      high: 2650, // New monthly high
      low: 2540,
      close: 2620, // New monthly close
      volume: 300_000,
    };

    const merged = mergeLiveDailyIntoMonthly(existingMonthly, liveDaily);
    expect(merged.length).toBe(1);
    expect(merged[0]?.time).toBe(oct1Ms);
    expect(merged[0]?.open).toBe(2400); // Preserved from Oct 1 open
    expect(merged[0]?.high).toBe(2650); // Updated to higher
    expect(merged[0]?.low).toBe(2380); // Preserved lowest
    expect(merged[0]?.close).toBe(2620); // Updated to live close
    expect(merged[0]?.volume).toBe(2_300_000); // Summed
  });

  it("appends new forming monthly candle on 1st of month when none exists in historical data", () => {
    // Past monthly bar for September 2026
    const sep1Ms = Date.UTC(2026, 8, 1);
    const pastMonthly: OHLCV[] = [
      {
        time: sep1Ms,
        open: 2300,
        high: 2450,
        low: 2280,
        close: 2410,
        volume: 4_000_000,
      },
    ];

    // Live daily bar for Oct 1, 2026
    const oct1Ms = Date.UTC(2026, 9, 1);
    const liveDaily: OHLCV = {
      time: oct1Ms,
      open: 2420,
      high: 2460,
      low: 2410,
      close: 2455,
      volume: 150_000,
    };

    const merged = mergeLiveDailyIntoMonthly(pastMonthly, liveDaily);
    expect(merged.length).toBe(2);
    expect(merged[1]?.time).toBe(oct1Ms);
    expect(merged[1]?.open).toBe(2420);
    expect(merged[1]?.high).toBe(2460);
    expect(merged[1]?.low).toBe(2410);
    expect(merged[1]?.close).toBe(2455);
    expect(merged[1]?.volume).toBe(150_000);
  });
});
