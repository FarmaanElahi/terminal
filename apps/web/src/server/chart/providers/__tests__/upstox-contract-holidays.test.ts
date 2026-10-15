import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aggregateDailyToMonthly,
  aggregateDailyToWeekly,
  UpstoxDataProvider,
} from "../upstox-provider.js";
import { parseTicker } from "../registry.js";
import type { Env } from "../../../env.js";
import type { OHLCV } from "../types.js";

/**
 * Generates synthetic trading session daily bars (Monday to Friday, excluding given holiday dates).
 */
function generateTradingDays(
  startIso: string,
  endIso: string,
  holidays: string[] = [],
  basePrice = 100,
): OHLCV[] {
  const bars: OHLCV[] = [];
  const holidaySet = new Set(holidays);
  const cur = new Date(`${startIso}T00:00:00+05:30`);
  const end = new Date(`${endIso}T23:59:59+05:30`);

  let p = basePrice;
  while (cur.getTime() <= end.getTime()) {
    const dayOfWeek = cur.getUTCDay(); // Sunday = 0, Saturday = 6 in UTC (IST is +5:30)
    // Format YYYY-MM-DD in IST
    const dateStr = cur.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const istDayOfWeek = new Date(`${dateStr}T12:00:00+05:30`).getDay(); // 0 = Sun, 6 = Sat

    if (istDayOfWeek !== 0 && istDayOfWeek !== 6 && !holidaySet.has(dateStr)) {
      const time = new Date(`${dateStr}T00:00:00+05:30`).getTime();
      p += 0.5;
      bars.push({
        time,
        open: p,
        high: p + 2,
        low: p - 1,
        close: p + 1,
        volume: 10000,
      });
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return bars;
}

/**
 * Generates synthetic intraday 15-minute bars for trading days (09:15 to 15:30 IST, 25 bars per day).
 */
function generateIntraday15mBars(
  startIso: string,
  endIso: string,
  holidays: string[] = [],
  basePrice = 100,
): OHLCV[] {
  const bars: OHLCV[] = [];
  const daily = generateTradingDays(startIso, endIso, holidays, basePrice);

  for (const day of daily) {
    const dateStr = new Date(day.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    let p = day.open;
    for (let barIdx = 0; barIdx < 25; barIdx++) {
      const totalMinutes = 9 * 60 + 15 + barIdx * 15;
      const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
      const mm = String(totalMinutes % 60).padStart(2, "0");
      const time = new Date(`${dateStr}T${hh}:${mm}:00+05:30`).getTime();
      p += 0.1;
      bars.push({
        time,
        open: p,
        high: p + 0.5,
        low: p - 0.2,
        close: p + 0.2,
        volume: 500,
      });
    }
  }
  return bars;
}

describe("Upstox Provider Contract & Holiday Resilience", () => {
  let mockEnv: Env;
  let mockBucket: any;

  beforeEach(() => {
    mockBucket = {
      get: vi.fn().mockResolvedValue({
        json: async () => ({
          "NSE:RELIANCE": "NSE_EQ|INE002A01018",
          "NSE:FCL": "NSE_EQ|INE045J01034",
        }),
      }),
    };
    mockEnv = {
      SYMBOLS_BUCKET: mockBucket,
      UPSTOX_SECRET: "mock_token",
    } as unknown as Env;
  });

  // ── 1. Weekend Query: to lands on Sunday ─────────────────────────────────
  it("fills the requested limit when 'to' lands on a Sunday / weekend", async () => {
    // 2 years of daily data from 2024-01-01 to 2026-10-16 (Friday)
    const masterDaily = generateTradingDays("2024-01-01", "2026-10-16", ["2026-10-02"]);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      // Return filtered slice from master data matching URL range
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2024-01-01";
      const toStr = parts[parts.length - 2] ?? "2026-10-18";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);

      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Request with Sunday 2026-10-18 as 'to', asking for limit: 50
    const sundayMs = new Date("2026-10-18T18:00:00+05:30").getTime();
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: sundayMs,
      limit: 50,
    });

    // Contract: MUST return exactly 50 candles, ending on the last trading session before Sunday (Friday Oct 16)
    expect(bars.length).toBe(50);
    const lastBar = bars[bars.length - 1];
    expect(lastBar).toBeDefined();
    if (lastBar) {
      const lastBarDate = new Date(lastBar.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      expect(lastBarDate).toBe("2026-10-16"); // Friday
    }

    fetchSpy.mockRestore();
  });

  // ── 2. Holiday Query: to lands on an Exchange Holiday ───────────────────
  it("fills the requested limit when 'to' lands on an exchange holiday (e.g. Gandhi Jayanti)", async () => {
    // Oct 2 is Gandhi Jayanti (holiday). Previous trading day is Thursday Oct 1.
    const masterDaily = generateTradingDays("2024-01-01", "2026-10-01", ["2026-10-02"]);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2024-01-01";
      const toStr = parts[parts.length - 2] ?? "2026-10-02";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);

      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Request with Holiday Friday Oct 2 as 'to', asking for limit: 30
    const holidayFridayMs = new Date("2026-10-02T12:00:00+05:30").getTime();
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: holidayFridayMs,
      limit: 30,
    });

    expect(bars.length).toBe(30);
    const lastBar = bars[bars.length - 1];
    expect(lastBar).toBeDefined();
    if (lastBar) {
      const lastBarDate = new Date(lastBar.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      expect(lastBarDate).toBe("2026-10-01"); // Thursday (day before holiday)
    }

    fetchSpy.mockRestore();
  });

  // ── 3. Bounded Range: from & to across a long weekend / holiday ─────────
  it("correctly delivers trading day bars across a multi-day holiday gap without dropping days", async () => {
    // Thursday 2026-10-01 to Tuesday 2026-10-06.
    // Friday Oct 2 is holiday. Saturday & Sunday closed.
    // Trading sessions: Oct 1 (Thu), Oct 5 (Mon), Oct 6 (Tue).
    const masterDaily = generateTradingDays("2026-09-01", "2026-10-15", ["2026-10-02"]);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2026-09-01";
      const toStr = parts[parts.length - 2] ?? "2026-10-15";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);

      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    const fromMs = new Date("2026-10-01T00:00:00+05:30").getTime();
    const toMs = new Date("2026-10-06T23:59:59+05:30").getTime();

    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      from: fromMs,
      to: toMs,
    });

    expect(bars.length).toBe(3);
    const dates = bars.map((b) => new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
    expect(dates).toEqual(["2026-10-01", "2026-10-05", "2026-10-06"]);

    fetchSpy.mockRestore();
  });

  // ── 4. Various Timeframes: 15m, 30m, 1D, 1W, 1M, 3M ───────────────────
  it("delivers full limits across different timeframes (15m, 30m, 1D, 1W, 1M, 3M)", async () => {
    // 2 years master data for daily/weekly/monthly
    const masterDaily = generateTradingDays("2024-01-01", "2026-10-15", ["2026-10-02"]);
    // 60 days master data for 15m intraday
    const master15m = generateIntraday15mBars("2026-08-01", "2026-10-15", ["2026-10-02"]);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2024-01-01";
      const toStr = parts[parts.length - 2] ?? "2026-10-15";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      if (urlStr.includes("/minutes/15")) {
        const matched = master15m
          .filter((b) => b.time >= fromMs && b.time <= toMs)
          .map((b) => [
            new Date(b.time).toISOString(),
            b.open,
            b.high,
            b.low,
            b.close,
            b.volume,
            0,
          ]);
        return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
      }

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // 15m timeframe: request 100 bars across weekend
    const bars15m = await provider.getBars(parseTicker("NSE:RELIANCE"), "15m", { limit: 100 });
    expect(bars15m.length).toBe(100);

    // 1D timeframe: request 150 daily bars
    const bars1D = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 150 });
    expect(bars1D.length).toBe(150);

    // 1W timeframe: request 20 weekly bars
    const bars1W = await provider.getBars(parseTicker("NSE:RELIANCE"), "1W", { limit: 20 });
    expect(bars1W.length).toBe(20);

    // 1M timeframe: request 12 monthly bars
    const bars1M = await provider.getBars(parseTicker("NSE:RELIANCE"), "1M", { limit: 12 });
    expect(bars1M.length).toBe(12);

    // 3M timeframe: request 4 quarterly bars
    const bars3M = await provider.getBars(parseTicker("NSE:RELIANCE"), "3M", { limit: 4 });
    expect(bars3M.length).toBe(4);

    fetchSpy.mockRestore();
  });

  // ── 5. Left-Scroll Pagination (Vela / TradingView Contract) ─────────────
  it("seamlessly paginates backward without creating gaps or duplicate candles", async () => {
    // 500 trading days
    const masterDaily = generateTradingDays("2024-01-01", "2026-10-15");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2024-01-01";
      const toStr = parts[parts.length - 2] ?? "2026-10-15";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Page 1: Initial load (most recent 50 candles)
    const page1 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 50 });
    expect(page1.length).toBe(50);

    const oldestPage1 = page1[0];
    expect(oldestPage1).toBeDefined();
    if (!oldestPage1) return;

    // Page 2: User scrolls left. Chart asks for 50 candles before oldestPage1.time
    const page2 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: oldestPage1.time - 1,
      limit: 50,
    });
    expect(page2.length).toBe(50);

    const newestPage2 = page2[page2.length - 1];
    expect(newestPage2).toBeDefined();
    if (!newestPage2) return;

    // Verify continuity: newest candle of page2 must immediately precede oldest candle of page1
    expect(newestPage2.time).toBeLessThan(oldestPage1.time);
    // Gap between the two consecutive trading sessions must be small (<= 4 calendar days for weekend)
    const gapDays = (oldestPage1.time - newestPage2.time) / 86_400_000;
    expect(gapDays).toBeLessThanOrEqual(4);

    fetchSpy.mockRestore();
  });

  // ── 6. Partial Data: Never return partial data unless genesis reached ──
  it("never returns partial data when history exists, but cleanly terminates at symbol genesis", async () => {
    // Symbol only has 5 trading days in its entire history (new IPO)
    const ipoDaily = generateTradingDays("2026-10-10", "2026-10-15");
    expect(ipoDaily.length).toBeLessThanOrEqual(5);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2026-10-10";
      const toStr = parts[parts.length - 2] ?? "2026-10-15";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = ipoDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Request 100 bars for IPO stock
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 100 });

    // Only the available bars are returned, and execution does not hang or error
    expect(bars.length).toBe(ipoDaily.length);

    fetchSpy.mockRestore();
  });

  // ── 7. Daily / Weekly / Monthly Timestamp Normalization ─────────────────
  it("normalizes daily bar timestamps to 00:00:00.000 UTC of the trading date", async () => {
    const rawDailyCandles: Array<[string, number, number, number, number, number, number]> = [
      ["2026-10-14T00:00:00+05:30", 50, 52, 49, 51, 1000, 0],
      ["2026-10-13T00:00:00+05:30", 48, 51, 48, 50, 1200, 0],
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      return { ok: true, json: async () => ({ status: "success", data: { candles: rawDailyCandles } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 2 });

    expect(bars.length).toBe(2);
    // 2026-10-13: Date.UTC(2026, 9, 13) === 1791849600000
    const expectedOct13 = Date.UTC(2026, 9, 13);
    const expectedOct14 = Date.UTC(2026, 9, 14);

    expect(bars[0]?.time).toBe(expectedOct13);
    expect(bars[1]?.time).toBe(expectedOct14);
    // Must be perfectly divisible by 86,400,000 (00:00:00.000 UTC)
    expect(bars[0]?.time ? bars[0].time % 86_400_000 : -1).toBe(0);
    expect(bars[1]?.time ? bars[1].time % 86_400_000 : -1).toBe(0);

    fetchSpy.mockRestore();
  });

  it("normalizes Weekly bars to Monday 00:00:00.000 UTC and Monthly to 1st of Month 00:00:00.000 UTC", async () => {
    // 60 trading days from Aug 1, 2026 to Oct 15, 2026
    const masterDaily = generateTradingDays("2026-08-01", "2026-10-15");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      if (urlStr.includes("/weeks/1/")) {
        const weekly = aggregateDailyToWeekly(masterDaily);
        const matched = weekly.map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
        return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
      }
      if (urlStr.includes("/months/1/")) {
        const monthly = aggregateDailyToMonthly(masterDaily);
        const matched = monthly.map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
        return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
      }
      const matched = masterDaily.map((b) => [
        new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
        b.open,
        b.high,
        b.low,
        b.close,
        b.volume,
        0,
      ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Weekly bars
    const weeklyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1W", { limit: 5 });
    expect(weeklyBars.length).toBe(5);
    for (const wBar of weeklyBars) {
      // Must be a Monday (day 1 of UTC week) and aligned to 00:00:00 UTC
      const d = new Date(wBar.time);
      expect(d.getUTCDay()).toBe(1); // Monday
      expect(wBar.time % 86_400_000).toBe(0);
    }

    // Monthly bars
    const monthlyBars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1M", { limit: 2 });
    expect(monthlyBars.length).toBe(2);
    for (const mBar of monthlyBars) {
      // Must be 1st of month and aligned to 00:00:00 UTC
      const d = new Date(mBar.time);
      expect(d.getUTCDate()).toBe(1);
      expect(mBar.time % 86_400_000).toBe(0);
    }

    fetchSpy.mockRestore();
  });

  // ── 8. Rate Limit / 429 Resilience ─────────────────────────────────────
  it("does not permanently mark genesisReached on HTTP 429 rate limit or temporary network failure", async () => {
    let callCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      callCount++;
      if (callCount === 1) {
        // First call fails with 429 Rate Limit
        return {
          ok: false,
          status: 429,
          text: async () => "Rate limit exceeded (1015)",
        } as any;
      }
      // Subsequent call succeeds
      const masterDaily = generateTradingDays("2026-09-01", "2026-10-15");
      const matched = masterDaily.map((b) => [
        new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
        b.open,
        b.high,
        b.low,
        b.close,
        b.volume,
        0,
      ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Call 1: fails with 429 -> returns empty bars or cached, does NOT mark genesis
    const bars1 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 20 });
    expect(bars1.length).toBe(0);

    // Fast-forward cooldown (15s)
    (provider as any).rateLimitedUntil = 0;

    // Call 2: Retry must fetch from Upstox and NOT assume genesis was reached!
    const bars2 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 20 });
    expect(bars2.length).toBe(20);

    fetchSpy.mockRestore();
  });

  // ── 9. Left-scroll gap prevention across multi-year history ─────────────
  it("prevents any 1-year missing hole when user scrolls left into past history", async () => {
    // 3 years of daily trading sessions from 2023-10-15 to 2026-10-15 (750 sessions)
    const masterDaily = generateTradingDays("2023-10-15", "2026-10-15");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      const parts = urlStr.split("/");
      const fromStr = parts[parts.length - 1] ?? "2023-10-15";
      const toStr = parts[parts.length - 2] ?? "2026-10-15";
      const fromMs = new Date(`${fromStr}T00:00:00+05:30`).getTime();
      const toMs = new Date(`${toStr}T23:59:59+05:30`).getTime();

      const matched = masterDaily
        .filter((b) => b.time >= fromMs && b.time <= toMs)
        .map((b) => [
          new Date(b.time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30",
          b.open,
          b.high,
          b.low,
          b.close,
          b.volume,
          0,
        ]);
      return { ok: true, json: async () => ({ status: "success", data: { candles: matched } }) } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });

    // Step 1: Initial load (Page 1)
    const page1 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 30 });
    expect(page1.length).toBe(30);
    const oldestPage1 = page1[0];
    expect(oldestPage1).toBeDefined();
    if (!oldestPage1) return;

    // Step 2: Scroll left (Page 2 immediately before Page 1)
    const page2 = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      to: oldestPage1.time,
      limit: 31,
    });
    expect(page2.length).toBeGreaterThanOrEqual(30);

    // Verify there is NO 1-year gap:
    // Sorted candles in page2 must be strictly older than oldestPage1, and the newest in page2
    // must be within <= 4 calendar days (weekend) of oldestPage1.
    const head = page2.filter((b) => b.time < oldestPage1.time);
    expect(head.length).toBeGreaterThan(0);
    const nearestOlderBar = head[head.length - 1];
    expect(nearestOlderBar).toBeDefined();
    if (nearestOlderBar) {
      const gapDays = (oldestPage1.time - nearestOlderBar.time) / 86_400_000;
      expect(gapDays).toBeLessThanOrEqual(4); // max weekend gap
    }

    fetchSpy.mockRestore();
  });
});

