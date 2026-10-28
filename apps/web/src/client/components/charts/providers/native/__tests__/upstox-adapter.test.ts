import { describe, expect, it } from "vitest";
import type { NativeSymbol } from "../types.js";
import { parseTimeframe } from "../timeframe.js";
import {
  UpstoxV3Adapter,
  normalizeUpstoxTick,
} from "../upstox/adapter.js";

const SYMBOL: NativeSymbol = {
  symbol: "NSE:RELIANCE",
  ticker: "RELIANCE",
  exchange: "NSE",
  instrumentKey: "NSE_EQ|INE002A01018",
};

const NOW = Date.UTC(2026, 9, 28, 4, 0); // 09:30 IST

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function intradayBody(): unknown {
  return {
    status: "success",
    data: {
      candles: [
        ["2026-10-28T09:15:00+05:30", 100, 102, 99, 101, 10, 0],
        ["2026-10-28T09:20:00+05:30", 101, 103, 100, 102, 20, 0],
        ["2026-10-28T09:25:00+05:30", 102, 104, 101, 103, 30, 0],
      ],
    },
  };
}

describe("UpstoxV3Adapter historical", () => {
  it("uses V3 historical URLs, sends the bearer token, and parses bars", async () => {
    const calls: Array<{ url: string; authorization: string | null }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authorization: headers.get("Authorization") });
      return response({
        status: "success",
        data: {
          candles: [
            ["2026-10-28T09:15:00+05:30", 100, 102, 99, 101, 10, 0],
            ["2026-10-28T09:20:00+05:30", 101, 103, 100, 102, 20, 0],
          ],
        },
      });
    }) as typeof fetch;

    const adapter = new UpstoxV3Adapter({
      token: "test-token",
      fetchImpl,
      now: () => NOW,
    });
    const plan = parseTimeframe("5m");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const bars = await adapter.fetchHistorical(SYMBOL, plan, { limit: 10 });
    expect(bars).toHaveLength(2);
    expect(bars[0]?.time).toBe(Date.parse("2026-10-28T03:45:00Z"));
    expect(bars[1]?.time).toBe(Date.parse("2026-10-28T03:50:00Z"));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.authorization).toBe("Bearer test-token");
    expect(calls[0]?.url).toContain(
      "/v3/historical-candle/NSE_EQ%7CINE002A01018/minutes/5/2026-10-29/",
    );
  });

  it("normalizes daily candles to UTC date timestamps", async () => {
    const fetchImpl = (async () =>
      response({
        status: "success",
        data: {
          candles: [
            ["2026-10-28T00:00:00+05:30", 100, 105, 99, 104, 1000, 0],
          ],
        },
      })) as typeof fetch;

    const adapter = new UpstoxV3Adapter({
      fetchImpl,
      now: () => NOW,
    });
    const plan = parseTimeframe("1D");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const bars = await adapter.fetchHistorical(SYMBOL, plan, { limit: 5 });
    expect(bars).toHaveLength(1);
    expect(bars[0]?.time).toBe(Date.UTC(2026, 9, 28));
  });
});

describe("normalizeUpstoxTick", () => {
  it("normalizes seconds and milliseconds trade timestamps", () => {
    expect(
      normalizeUpstoxTick(SYMBOL, {
        instrumentKey: "NSE_EQ|INE002A01018",
        ltp: 100.5,
        ltt: 1_793_000_000,
        ltq: 25,
        cp: 99,
      }),
    ).toEqual({
      symbol: "NSE:RELIANCE",
      time: 1_793_000_000_000,
      price: 100.5,
      lastQty: 25,
    });

    expect(
      normalizeUpstoxTick(SYMBOL, {
        instrumentKey: "NSE_EQ|INE002A01018",
        ltp: 100.5,
        ltt: 1_793_000_000_000,
        ltq: 25,
        cp: 99,
      }).time,
    ).toBe(1_793_000_000_000);
  });

  it("falls back to the supplied clock when the feed has no trade time", () => {
    expect(
      normalizeUpstoxTick(
        SYMBOL,
        {
          instrumentKey: "NSE_EQ|INE002A01018",
          ltp: 100.5,
          ltt: 0,
          ltq: 25,
          cp: 99,
        },
        1234,
      ).time,
    ).toBe(1234);
  });
});

describe("UpstoxV3Adapter intraday", () => {
  it("fetches current-session bars and returns the latest for live reconciliation", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return response(intradayBody());
    }) as typeof fetch;

    const adapter = new UpstoxV3Adapter({ fetchImpl, now: () => NOW });
    const plan = parseTimeframe("5m");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const bars = await adapter.fetchIntraday(SYMBOL, plan);
    expect(bars).toHaveLength(3);
    expect(bars.at(-1)?.time).toBe(Date.parse("2026-10-28T03:55:00Z"));

    const live = await adapter.fetchLiveBar(SYMBOL, plan);
    expect(live?.close).toBe(103);
    expect(urls.every((url) => url.endsWith("/minutes/5"))).toBe(true);
  });

  it("builds today's daily bar from 1m candles when intraday days/1 is empty", async () => {
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      if (call === 1) {
        return response({ status: "success", data: { candles: [] } });
      }
      return response({
        status: "success",
        data: {
          candles: [
            ["2026-10-28T09:15:00+05:30", 100, 102, 99, 101, 10, 0],
            ["2026-10-28T09:16:00+05:30", 101, 105, 100, 104, 20, 0],
          ],
        },
      });
    }) as typeof fetch;

    const adapter = new UpstoxV3Adapter({ fetchImpl, now: () => NOW });
    const plan = parseTimeframe("1D");
    expect(plan).not.toBeNull();
    if (!plan) return;

    const bars = await adapter.fetchIntraday(SYMBOL, plan);
    expect(bars).toEqual([
      {
        time: Date.UTC(2026, 9, 28),
        open: 100,
        high: 105,
        low: 99,
        close: 104,
        volume: 30,
      },
    ]);
    expect(call).toBe(2);
  });
});
