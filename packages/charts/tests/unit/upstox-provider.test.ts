import { gzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  UpstoxProvider,
  formatUpstoxIstDate,
  maxUpstoxSpanDays,
  resolveUpstoxTimeframePlan,
} from "../../src/providers/upstox.js";

type Candle = [string, number, number, number, number, number, number];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function candles(body: Candle[]): Response {
  return json({ status: "success", data: { candles: body } });
}

function bar(day: string, close = 100): Candle {
  return [`${day}T00:00:00+05:30`, close - 1, close + 1, close - 2, close, 1000, 0];
}

function requestUrl(input: unknown): URL {
  return new URL(String(input));
}

function spanDays(toDate: string, fromDate: string): number {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("upstox timeframe mapping", () => {
  it("maps native and unsupported intervals", () => {
    expect(resolveUpstoxTimeframePlan("1m")).toEqual({ kind: "intraday", unit: "minutes", interval: 1 });
    expect(resolveUpstoxTimeframePlan("45m")).toEqual({ kind: "intraday", unit: "minutes", interval: 45 });
    expect(resolveUpstoxTimeframePlan("4h")).toEqual({ kind: "intraday", unit: "hours", interval: 4 });
    expect(resolveUpstoxTimeframePlan("1D")).toEqual({ kind: "daily", unit: "days", interval: 1 });
    expect(resolveUpstoxTimeframePlan("1W")).toEqual({ kind: "weekly", unit: "weeks", interval: 1 });
    expect(resolveUpstoxTimeframePlan("1M")).toEqual({ kind: "monthly", unit: "months", interval: 1 });
    expect(resolveUpstoxTimeframePlan("6h")).toBeNull();
    expect(resolveUpstoxTimeframePlan("1s")).toBeNull();
    expect(maxUpstoxSpanDays("minutes", 1)).toBe(30);
    expect(maxUpstoxSpanDays("minutes", 30)).toBe(90);
    expect(maxUpstoxSpanDays("days", 1)).toBe(3650);
  });
});

describe("upstox provider history", () => {
  it("uses encoded instrument keys, a one-day-ahead boundary, and live daily merging", async () => {
    const now = Date.UTC(2026, 9, 27, 12);
    const requests: Array<{ url: URL; auth: string | null }> = [];
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = requestUrl(input);
      const headers = new Headers(init?.headers);
      requests.push({ url, auth: headers.get("authorization") });
      if (url.pathname.endsWith("/v2/market/holidays")) return json({ status: "success", data: [] });
      if (url.pathname.includes("/intraday/")) return candles([bar("2026-10-27", 106)]);
      return candles([bar("2026-10-26", 105), bar("2026-10-23", 103)]);
    });
    const provider = new UpstoxProvider({
      fetch: fetchMock as unknown as typeof fetch,
      accessToken: "test-token",
      now: () => now,
    });

    const bars = await provider.getBars("NSE_EQ|INE002A01018", "1D", { limit: 5 });

    expect(bars.map((entry) => entry.t)).toEqual([
      Date.UTC(2026, 9, 23),
      Date.UTC(2026, 9, 26),
      Date.UTC(2026, 9, 27),
    ]);
    expect(bars.at(-1)?.c).toBe(106);
    expect(requests[0]?.url.pathname).toContain("/NSE_EQ%7CINE002A01018/days/1/2026-10-28/");
    expect(requests[0]?.auth).toBe("Bearer test-token");
  });

  it("compounds the active daily bar into the current weekly candle", async () => {
    const now = Date.UTC(2026, 9, 27, 12);
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = requestUrl(input);
      if (url.pathname.endsWith("/v2/market/holidays")) return json({ status: "success", data: [] });
      if (url.pathname.includes("/intraday/")) return candles([bar("2026-10-27", 110)]);
      return candles([bar("2026-10-19", 100)]);
    });
    const provider = new UpstoxProvider({ fetch: fetchMock as unknown as typeof fetch, now: () => now });

    const bars = await provider.getBars("NSE_EQ|INE002A01018", "1W", { limit: 5 });

    expect(bars).toHaveLength(2);
    expect(bars.at(-1)).toMatchObject({
      t: Date.UTC(2026, 9, 26),
      o: 109,
      h: 111,
      l: 108,
      c: 110,
      v: 1000,
    });
  });

  it("chunks minute history into Upstox-sized date windows", async () => {
    const from = Date.UTC(2026, 7, 1);
    const to = Date.UTC(2026, 8, 20);
    const requests: URL[] = [];
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = requestUrl(input);
      requests.push(url);
      const parts = url.pathname.split("/");
      const toDate = parts.at(-2) ?? "2026-08-01";
      return candles([bar(toDate, 100)]);
    });
    const provider = new UpstoxProvider({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => Date.UTC(2026, 9, 27, 12),
    });

    await provider.getBars("NSE_EQ|INE002A01018", "1m", { from, to, limit: 5000 });

    expect(requests.length).toBeGreaterThanOrEqual(2);
    for (const url of requests) {
      const parts = url.pathname.split("/");
      const toDate = parts.at(-2) ?? "";
      const fromDate = parts.at(-1) ?? "";
      expect(spanDays(toDate, fromDate)).toBeLessThanOrEqual(30);
    }
  });

  it("loads gzipped NSE instruments and resolves a bare ticker", async () => {
    const instruments = [
      {
        segment: "NSE_EQ",
        name: "Reliance Industries Limited",
        exchange: "NSE",
        isin: "INE002A01018",
        instrument_type: "EQ",
        instrument_key: "NSE_EQ|INE002A01018",
        tick_size: 0.1,
        trading_symbol: "RELIANCE",
      },
      {
        segment: "NSE_INDEX",
        name: "Nifty 50",
        exchange: "NSE",
        instrument_type: "INDEX",
        instrument_key: "NSE_INDEX|Nifty 50",
        tick_size: 0.05,
        trading_symbol: "NIFTY 50",
      },
      {
        segment: "NSE_FO",
        name: "Ignored option",
        exchange: "NSE",
        instrument_type: "CE",
        instrument_key: "NSE_FO|1",
        trading_symbol: "NIFTY 25000 CE",
      },
    ];
    const compressed = gzipSync(JSON.stringify(instruments));
    const requests: URL[] = [];
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = requestUrl(input);
      requests.push(url);
      if (url.hostname === "assets.upstox.com") {
        return new Response(compressed, { status: 200, headers: { "content-type": "application/gzip" } });
      }
      if (url.pathname.endsWith("/v2/market/holidays")) return json({ status: "success", data: [] });
      return candles([bar("2026-10-23", 100)]);
    });
    const provider = new UpstoxProvider({
      fetch: fetchMock as unknown as typeof fetch,
      instrumentUrls: ["https://assets.upstox.com/NSE.json.gz"],
      exchanges: ["NSE"],
      now: () => Date.UTC(2026, 9, 27, 12),
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual(["NIFTY 50", "RELIANCE"]);
    expect(symbols.find((symbol) => symbol.ticker === "RELIANCE")).toMatchObject({
      prefix: "NSE",
      exchange: "NSE",
      currency: "INR",
      minTick: 0.1,
      priceScale: 1,
      session: { timezone: "Asia/Kolkata" },
    });

    await provider.getBars("RELIANCE", "1D", { to: Date.UTC(2026, 9, 24), limit: 1 });
    const historical = requests.find((url) => url.pathname.includes("/historical-candle/") && !url.pathname.includes("/intraday/"));
    expect(historical?.pathname).toContain("/NSE_EQ%7CINE002A01018/");
  });

  it("prefers NSE, suppresses options and debt, and classifies derivatives and ETFs", async () => {
    const instruments = [
      {
        segment: "BSE_EQ",
        name: "Reliance BSE",
        exchange: "BSE",
        instrument_key: "BSE_EQ|INE002A01018",
        instrument_type: "A",
        trading_symbol: "RELIANCE",
        tick_size: 5,
      },
      {
        segment: "BSE_EQ",
        name: "IRFC bond",
        exchange: "BSE",
        instrument_key: "BSE_EQ|INE053F08270",
        instrument_type: "F",
        trading_symbol: "775IRFC33",
        tick_size: 1,
      },
      {
        segment: "BSE_EQ",
        name: "Nippon India Mutual Fund",
        exchange: "BSE",
        isin: "INF204KB17R6",
        instrument_key: "BSE_EQ|INF204KB17R6",
        instrument_type: "B",
        trading_symbol: "08ABB",
        tick_size: 1,
      },
      {
        segment: "BSE_EQ",
        name: "Union Gold ETF",
        exchange: "BSE",
        instrument_key: "BSE_EQ|INF582M01KS4",
        instrument_type: "E",
        trading_symbol: "UNIONGOLD",
        tick_size: 1,
      },
      {
        segment: "NSE_EQ",
        name: "Reliance NSE",
        exchange: "NSE",
        instrument_key: "NSE_EQ|INE002A01018",
        instrument_type: "EQ",
        trading_symbol: "RELIANCE",
        tick_size: 0.1,
      },
      {
        segment: "NSE_EQ",
        name: "Nippon Nifty 50 ETF",
        exchange: "NSE",
        isin: "INF204KB14I2",
        instrument_key: "NSE_EQ|INF204KB14I2",
        instrument_type: "EQ",
        trading_symbol: "NIFTYBEES",
        tick_size: 0.01,
      },
      {
        segment: "NSE_EQ",
        name: "DSPAMC - DSPGOLD",
        exchange: "NSE",
        isin: "INF740KA1ZP2",
        instrument_key: "NSE_EQ|INF740KA1ZP2",
        instrument_type: "EQ",
        trading_symbol: "GOLDADD",
        tick_size: 0.01,
      },
      {
        segment: "NSE_FO",
        name: "Reliance Industries Limited",
        exchange: "NSE",
        asset_symbol: "RELIANCE",
        underlying_symbol: "RELIANCE",
        instrument_key: "NSE_FO|59150",
        instrument_type: "FUT",
        trading_symbol: "RELIANCE FUT 29 DEC 26",
        tick_size: 5,
      },
      {
        segment: "NSE_FO",
        name: "Reliance Industries Limited",
        exchange: "NSE",
        underlying_symbol: "RELIANCE",
        instrument_key: "NSE_FO|59151",
        instrument_type: "CE",
        trading_symbol: "RELIANCE 3000 CE 29 DEC 26",
        tick_size: 5,
      },
      {
        segment: "MCX_FO",
        name: "Aluminium",
        exchange: "MCX",
        instrument_key: "MCX_FO|123",
        instrument_type: "FUT",
        trading_symbol: "ALUMINI FUT 29 JAN 27",
        tick_size: 5,
      },
      {
        segment: "MCX_FO",
        name: "Aluminium option",
        exchange: "MCX",
        instrument_key: "MCX_FO|124",
        instrument_type: "CE",
        trading_symbol: "ALUMINI 250 CE",
        tick_size: 5,
      },
    ];
    const fetchMock = vi.fn(async () => new Response(gzipSync(JSON.stringify(instruments)), {
      status: 200,
      headers: { "content-type": "application/gzip" },
    }));
    const provider = new UpstoxProvider({
      fetch: fetchMock as unknown as typeof fetch,
      instrumentUrls: ["https://assets.upstox.com/complete.json.gz"],
    });

    const symbols = await provider.listSymbols();
    expect(symbols.find((symbol) => symbol.ticker === "RELIANCE")).toMatchObject({ exchange: "NSE", prefix: "NSE", minTick: 0.1 });
    expect(symbols.find((symbol) => symbol.ticker === "NIFTYBEES")).toMatchObject({ type: "etf" });
    expect(symbols.find((symbol) => symbol.ticker === "GOLDADD")).toMatchObject({ type: "etf" });
    expect(symbols.find((symbol) => symbol.ticker === "UNIONGOLD")).toMatchObject({ type: "etf" });
    expect(symbols.find((symbol) => symbol.ticker === "RELIANCE FUT 29 DEC 26")).toMatchObject({
      type: "future",
      group: "RELIANCE",
    });
    expect(symbols.find((symbol) => symbol.ticker === "ALUMINI FUT 29 JAN 27")).toMatchObject({ exchange: "MCX", type: "commodity" });
    expect(symbols.some((symbol) => symbol.ticker === "775IRFC33")).toBe(false);
    expect(symbols.some((symbol) => symbol.ticker === "08ABB")).toBe(false);
    expect(symbols.some((symbol) => symbol.ticker === "RELIANCE 3000 CE 29 DEC 26")).toBe(false);
    expect(symbols.some((symbol) => symbol.ticker === "ALUMINI 250 CE")).toBe(false);
  });

  it("polls the provider on a configurable interval", async () => {
    vi.useFakeTimers();
    const provider = new UpstoxProvider({
      fetch: vi.fn() as unknown as typeof fetch,
      pollIntervalMs: 1000,
    });
    const live = { t: 1, o: 1, h: 2, l: 0, c: 1.5, v: 10 };
    const getBars = vi.spyOn(provider, "getBars").mockResolvedValue([live]);
    const onBar = vi.fn();
    const stop = provider.subscribe("NSE_EQ|INE002A01018", "1D", onBar);
    await vi.advanceTimersByTimeAsync(0);
    expect(getBars).toHaveBeenCalledTimes(1);
    expect(onBar).toHaveBeenCalledWith(live);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getBars).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(getBars).toHaveBeenCalledTimes(2);
  });

  it("does not call intraday when the current session is a holiday", async () => {
    let intradayCalled = false;
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = requestUrl(input);
      if (url.pathname.endsWith("/v2/market/holidays")) {
        return json({
          status: "success",
          data: [{
            date: "2026-10-27",
            description: "Trading holiday",
            holiday_type: "TRADING_HOLIDAY",
            closed_exchanges: ["NSE", "BSE"],
            open_exchanges: [],
          }],
        });
      }
      if (url.pathname.includes("/intraday/")) {
        intradayCalled = true;
        return candles([]);
      }
      return candles([bar("2026-10-23", 100)]);
    });
    const provider = new UpstoxProvider({
      fetch: fetchMock as unknown as typeof fetch,
      now: () => Date.UTC(2026, 9, 27, 12),
    });

    await provider.getBars("NSE_EQ|INE002A01018", "1D", { limit: 5 });
    expect(intradayCalled).toBe(false);
  });

  it("formats IST calendar dates", () => {
    expect(formatUpstoxIstDate(new Date(Date.UTC(2026, 9, 26, 18, 30)))).toBe("2026-10-27");
  });
});
