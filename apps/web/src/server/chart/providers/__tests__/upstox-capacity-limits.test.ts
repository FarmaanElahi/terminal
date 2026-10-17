import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateLookbackDate,
  getUpstoxV3MaxSpanDays,
  resolveV3TimeframePlan,
  UpstoxDataProvider,
} from "../upstox-provider.js";
import { parseTicker } from "../registry.js";
import type { Env } from "../../../env.js";

describe("Upstox V3 Single-Request Capacity & Limits", () => {
  it("returns exact official Upstox V3 single-request maximum calendar spans", () => {
    // Minutes <= 15: 1 month (30 calendar days)
    expect(getUpstoxV3MaxSpanDays("minutes", 1)).toBe(30);
    expect(getUpstoxV3MaxSpanDays("minutes", 3)).toBe(30);
    expect(getUpstoxV3MaxSpanDays("minutes", 5)).toBe(30);
    expect(getUpstoxV3MaxSpanDays("minutes", 10)).toBe(30);
    expect(getUpstoxV3MaxSpanDays("minutes", 15)).toBe(30);

    // Minutes > 15: 1 quarter (90 calendar days)
    expect(getUpstoxV3MaxSpanDays("minutes", 30)).toBe(90);
    expect(getUpstoxV3MaxSpanDays("minutes", 45)).toBe(90);
    expect(getUpstoxV3MaxSpanDays("minutes", 60)).toBe(90);
    expect(getUpstoxV3MaxSpanDays("minutes", 120)).toBe(90);

    // Hours (1..5): 1 quarter (90 calendar days)
    expect(getUpstoxV3MaxSpanDays("hours", 1)).toBe(90);
    expect(getUpstoxV3MaxSpanDays("hours", 2)).toBe(90);
    expect(getUpstoxV3MaxSpanDays("hours", 4)).toBe(90);

    // Days: 1 decade (10 years / 3650 calendar days)
    expect(getUpstoxV3MaxSpanDays("days", 1)).toBe(3650);

    // Weeks & Months: 7,300 calendar days (20 years)
    expect(getUpstoxV3MaxSpanDays("weeks", 1)).toBe(7300);
    expect(getUpstoxV3MaxSpanDays("months", 1)).toBe(7300);
  });

  it("calculates lookback dates that maximize single-request capacity without wasteful small requests", () => {
    const toDateStr = "2026-10-15";

    // 15m with small limit (e.g. 5 or 20 candles): utilizes full 30-day single request capacity
    const plan15m = resolveV3TimeframePlan("15m");
    const from15m = calculateLookbackDate(toDateStr, plan15m, 20);
    const diff15m = Math.round((new Date(toDateStr).getTime() - new Date(from15m).getTime()) / 86_400_000);
    expect(diff15m).toBeGreaterThanOrEqual(30);

    // 30m with small limit: utilizes full 90-day single request capacity
    const plan30m = resolveV3TimeframePlan("30m");
    const from30m = calculateLookbackDate(toDateStr, plan30m, 20);
    const diff30m = Math.round((new Date(toDateStr).getTime() - new Date(from30m).getTime()) / 86_400_000);
    expect(diff30m).toBeGreaterThanOrEqual(90);

    // 1h with small limit: utilizes full 90-day single request capacity
    const plan1h = resolveV3TimeframePlan("1h");
    const from1h = calculateLookbackDate(toDateStr, plan1h, 20);
    const diff1h = Math.round((new Date(toDateStr).getTime() - new Date(from1h).getTime()) / 86_400_000);
    expect(diff1h).toBeGreaterThanOrEqual(90);

    // 1D with limit 500: utilizes full 10-year (3650 days) single request capacity
    const plan1D = resolveV3TimeframePlan("1D");
    const from1D_500 = calculateLookbackDate(toDateStr, plan1D, 500);
    const diff1D_500 = Math.round((new Date(toDateStr).getTime() - new Date(from1D_500).getTime()) / 86_400_000);
    expect(diff1D_500).toBeGreaterThanOrEqual(3650);

    // 1D with limit 2000: utilizes full 10-year (3650 days) single request capacity
    const from1D_2000 = calculateLookbackDate(toDateStr, plan1D, 2000);
    const diff1D_2000 = Math.round((new Date(toDateStr).getTime() - new Date(from1D_2000).getTime()) / 86_400_000);
    expect(diff1D_2000).toBeGreaterThanOrEqual(3650);

    // 1D with very large limit (e.g. 5000 candles = ~20 years): expands lookback beyond 10 years for multi-chunk retrieval
    const from1D_5000 = calculateLookbackDate(toDateStr, plan1D, 5000);
    const diff1D_5000 = Math.round((new Date(toDateStr).getTime() - new Date(from1D_5000).getTime()) / 86_400_000);
    expect(diff1D_5000).toBeGreaterThanOrEqual(8000);
  });
});

describe("UpstoxDataProvider Multi-Request Minimization & Full Capacity Retrieval", () => {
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

  it("fulfills a 2,000 daily bar request in a single 10-year Upstox API call when candles are present", async () => {
    // Generate 2000 mock daily candles spanning ~8 years covering today
    const mockDailyCandles: Array<[string, number, number, number, number, number, number]> = [];
    const todayIstStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const baseDate = new Date(`${todayIstStr}T09:15:00+05:30`);
    for (let i = 0; i < 2200; i++) {
      const d = new Date(baseDate.getTime() - i * 86_400_000);
      const dateStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
      mockDailyCandles.push([`${dateStr}T00:00:00+05:30`, 100 + (i % 20), 105, 95, 102, 1000, 0]);
    }

    let intradayCalled = false;
    const requestedUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        intradayCalled = true;
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      requestedUrls.push(urlStr);
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: { candles: mockDailyCandles },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    const bars = await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 2000 });

    // Returns the entire data from the single 10-year Upstox fetch without truncation
    expect(bars.length).toBeGreaterThanOrEqual(2000);
    // Verified: Exactly ONE historical API call made to Upstox spanning 10 years (3650 days)!
    expect(requestedUrls.length).toBe(1);
    // Verified: Intraday call skipped because historical data covers today
    expect(intradayCalled).toBe(false);

    const firstUrl = requestedUrls[0] ?? "";
    const parts = firstUrl.split("/");
    const fromDate = parts[parts.length - 1] ?? "";
    const toDate = parts[parts.length - 2] ?? "";
    const diffDays = Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86_400_000);
    expect(diffDays).toBeGreaterThanOrEqual(3650);

    fetchSpy.mockRestore();
  });

  it("fulfills an hourly request using full 90-day single request capacity", async () => {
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
              ["2026-10-15T09:15:00+05:30", 100, 105, 95, 102, 1000, 0],
              ["2026-10-15T10:15:00+05:30", 102, 106, 101, 105, 1200, 0],
            ],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    await provider.getBars(parseTicker("NSE:RELIANCE"), "1h", { limit: 10 });

    expect(requestedUrl).toBeTruthy();
    const parts = requestedUrl.split("/");
    const fromDate = parts[parts.length - 1] ?? "";
    const toDate = parts[parts.length - 2] ?? "";
    const diffDays = Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / 86_400_000);

    // Verified: Request span is at least 90 days (1 quarter)
    expect(diffDays).toBeGreaterThanOrEqual(90);

    fetchSpy.mockRestore();
  });

  it("chunks requests larger than 10 years into 3650-day slices for Daily", async () => {
    const sliceCalls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      sliceCalls.push(urlStr);
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [
              ["2026-10-15T00:00:00+05:30", 100, 105, 95, 102, 1000, 0],
            ],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    // Explicit range spanning 15 years (from 2011 to 2026)
    const fromMs = new Date("2011-01-01T00:00:00+05:30").getTime();
    const toMs = new Date("2026-10-15T00:00:00+05:30").getTime();

    await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", {
      from: fromMs,
      to: toMs,
      limit: 5000,
    });

    // 15 years exceeds 3650 days, so multiple 3650-day chunked requests were made
    expect(sliceCalls.length).toBeGreaterThanOrEqual(2);
    for (const u of sliceCalls) {
      const parts = u.split("/");
      const fromStr = parts[parts.length - 1] ?? "";
      const toStr = parts[parts.length - 2] ?? "";
      const span = Math.round((new Date(toStr).getTime() - new Date(fromStr).getTime()) / 86_400_000);
      expect(span).toBeLessThanOrEqual(3650);
    }

    fetchSpy.mockRestore();
  });

  it("skips intraday fetch on weekends and when historical data already covers today", async () => {
    // 1. On weekend (Saturday)
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-17T10:00:00+05:30"));

    let intradayCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        intradayCount++;
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [
              ["2026-10-16T09:15:00+05:30", 100, 105, 95, 102, 1000, 0],
            ],
          },
        }),
      } as any;
    });

    const provider = new UpstoxDataProvider({ env: mockEnv, token: "test_token" });
    await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 10 });
    expect(intradayCount).toBe(0);

    // 2. On weekday when historical data already covers today
    vi.setSystemTime(new Date("2026-10-15T16:00:00+05:30"));
    fetchSpy.mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/v3/historical-candle/intraday/")) {
        intradayCount++;
        return { ok: true, json: async () => ({ status: "success", data: { candles: [] } }) } as any;
      }
      return {
        ok: true,
        json: async () => ({
          status: "success",
          data: {
            candles: [
              ["2026-10-15T00:00:00+05:30", 100, 105, 95, 102, 1000, 0],
            ],
          },
        }),
      } as any;
    });

    await provider.getBars(parseTicker("NSE:RELIANCE"), "1D", { limit: 10 });
    expect(intradayCount).toBe(0);

    fetchSpy.mockRestore();
    vi.useRealTimers();
  });
});
