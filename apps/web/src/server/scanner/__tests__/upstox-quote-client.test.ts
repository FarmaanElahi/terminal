import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  parseUpstoxRowToBar,
  fetchUpstoxBatch,
  fetchUpstoxV3Quotes,
  UpstoxRateLimitError,
  type UpstoxV3QuoteRow,
} from "../upstox-quote-client.js";

describe("upstox-quote-client", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("parseUpstoxRowToBar", () => {
    it("parses full Upstox V3 quote row into SnapshotBar", () => {
      const row: UpstoxV3QuoteRow = {
        ohlc: {
          open: 100.5,
          high: 105.0,
          low: 99.0,
          close: 102.0,
          volume: 50000,
          ts: 1757000100000,
        },
        last_price: 103.5, // live LTP overrides ohlc.close
        volume: 52000,
        last_trade_time: "1757000551000",
        instrument_token: "NSE_EQ|INE002A01018",
        symbol: "RELIANCE",
      };

      const bar = parseUpstoxRowToBar(row);
      expect(bar.open).toBe(100.5);
      expect(bar.high).toBe(105.0);
      expect(bar.low).toBe(99.0);
      expect(bar.close).toBe(103.5);
      expect(bar.volume).toBe(52000);
      expect(bar.timestamp).toBe(1757000551);
    });

    it("falls back to ohlc.close when last_price is missing", () => {
      const row: UpstoxV3QuoteRow = {
        ohlc: {
          open: 50.0,
          high: 52.0,
          low: 49.0,
          close: 51.5,
        },
      };

      const bar = parseUpstoxRowToBar(row);
      expect(bar.close).toBe(51.5);
      expect(bar.volume).toBe(0);
    });

    it("parses LTP V3 response format with top-level last_price, volume, and cp", () => {
      const row: UpstoxV3QuoteRow = {
        last_price: 2540.25,
        volume: 1250000,
        cp: 2510.0,
        last_trade_time: "1757000800000",
        instrument_token: "NSE_EQ|INE002A01018",
      };

      const bar = parseUpstoxRowToBar(row, "NSE:RELIANCE");
      expect(bar.symbol).toBe("NSE:RELIANCE");
      expect(bar.close).toBe(2540.25);
      expect(bar.volume).toBe(1250000);
      expect(bar.prevClose).toBe(2510.0);
      expect(bar.timestamp).toBe(1757000800);
    });

    it("handles completely empty row gracefully with NaNs", () => {
      const bar = parseUpstoxRowToBar({});
      expect(Number.isNaN(bar.open)).toBe(true);
      expect(Number.isNaN(bar.high)).toBe(true);
      expect(Number.isNaN(bar.low)).toBe(true);
      expect(Number.isNaN(bar.close)).toBe(true);
      expect(bar.volume).toBe(0);
      expect(bar.timestamp).toBeGreaterThan(0);
    });
  });

  describe("fetchUpstoxBatch & Bisection Error Isolation", () => {
    it("fetches quotes successfully on 200 OK", async () => {
      const mockResponse = {
        status: "success",
        data: {
          "NSE_EQ:RELIANCE": {
            ohlc: { open: 100, high: 105, low: 98, close: 102, volume: 1000 },
            last_price: 102.5,
            instrument_token: "NSE_EQ|INE002A01018",
            symbol: "RELIANCE",
          },
        },
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockResponse,
      });

      const res = await fetchUpstoxBatch(["NSE_EQ|INE002A01018"], "mock-token");
      expect(res.size).toBe(1);
      const bar = res.get("NSE_EQ|INE002A01018");
      expect(bar).toBeDefined();
      expect(bar?.close).toBe(102.5);
    });

    it("discards single key on HTTP 400 without crashing", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => "Invalid instrument key",
      });

      const res = await fetchUpstoxBatch(["NSE_EQ|INVALID_KEY"], "mock-token");
      expect(res.size).toBe(0);
    });

    it("bisects batch on HTTP 400 and isolates the invalid key while keeping the valid key", async () => {
      // First call (both keys) fails with 400
      // Second call (left key = VALID) succeeds with 200
      // Third call (right key = BAD) fails with 400
      globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("VALID_KEY") && url.includes("BAD_KEY")) {
          return { ok: false, status: 400, text: async () => "Invalid key in batch" };
        }
        if (url.includes("VALID_KEY")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: "success",
              data: {
                "NSE_EQ:VALID": {
                  last_price: 500,
                  instrument_token: "NSE_EQ|VALID_KEY",
                },
              },
            }),
          };
        }
        // BAD_KEY alone fails with 400
        return { ok: false, status: 400, text: async () => "Invalid key" };
      });

      const res = await fetchUpstoxBatch(["NSE_EQ|VALID_KEY", "NSE_EQ|BAD_KEY"], "mock-token");
      expect(res.size).toBe(1);
      expect(res.get("NSE_EQ|VALID_KEY")?.close).toBe(500);
      expect(res.has("NSE_EQ|BAD_KEY")).toBe(false);
    });

    it("throws UpstoxRateLimitError on HTTP 429", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () =>
          JSON.stringify({
            status: "error",
            errors: [{ errorCode: "UDAPI10005", message: "Too Many Request Sent" }],
          }),
      });

      await expect(
        fetchUpstoxBatch(["NSE_EQ|INE002A01018"], "mock-token"),
      ).rejects.toThrow(UpstoxRateLimitError);
    });
  });

  describe("fetchUpstoxV3Quotes", () => {
    it("returns empty map when keys or token are empty", async () => {
      expect((await fetchUpstoxV3Quotes([], "token")).size).toBe(0);
      expect((await fetchUpstoxV3Quotes(["NSE_EQ|INE002A01018"], "")).size).toBe(0);
    });

    it("aggregates multiple batches into a single combined map", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          status: "success",
          data: {
            "NSE_EQ:STOCK": {
              last_price: 250,
              instrument_token: "NSE_EQ|INE111A01011",
            },
          },
        }),
      });

      const res = await fetchUpstoxV3Quotes(["NSE_EQ|INE111A01011"], "mock-token");
      expect(res.size).toBe(1);
      expect(res.get("NSE_EQ|INE111A01011")?.close).toBe(250);
    });

    it("bubbles UpstoxRateLimitError when any batch hits HTTP 429", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () =>
          JSON.stringify({
            status: "error",
            errors: [{ errorCode: "UDAPI10005", message: "Too Many Request Sent" }],
          }),
      });

      await expect(
        fetchUpstoxV3Quotes(["NSE_EQ|INE002A01018"], "mock-token"),
      ).rejects.toThrow(UpstoxRateLimitError);
    });
  });
});
