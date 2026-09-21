import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeBars } from "../candle-packer.js";
import { MatrixStore } from "../matrix-store.js";
import { SnapshotCache } from "../snapshot-cache.js";
import { fetchTradingViewSnapshot } from "../tv-snapshot-client.js";

describe("TradingView Screener Delta Refresh", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe("fetchTradingViewSnapshot", () => {
    it("constructs full snapshot request without sinceTs and parses maxUpdateTs", async () => {
      let interceptedBody: string | null = null;

      globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        interceptedBody = typeof init?.body === "string" ? init.body : null;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            totalCount: 2,
            data: [
              {
                s: "NSE:RELIANCE",
                d: [1200, 1250, 1190, 1245, 1500000, 1790000100],
              },
              {
                s: "NSE:TCS",
                d: [3500, 3550, 3480, 3520, 800000, 1790000150],
              },
            ],
          }),
        } as unknown as Response;
      });

      const result = await fetchTradingViewSnapshot("india", ["NSE"]);

      expect(interceptedBody).not.toBeNull();
      const bodyStr = typeof interceptedBody === "string" ? interceptedBody : "{}";
      const parsedBody = JSON.parse(bodyStr) as {
        filter: Array<{ left: string; operation: string; right: unknown }>;
        columns: string[];
      };

      // Columns must contain last_bar_update_time
      expect(parsedBody.columns).toContain("last_bar_update_time");

      // Filter must NOT contain last_bar_update_time filter when sinceTs is omitted
      const hasTimeFilter = parsedBody.filter.some((f) => f.left === "last_bar_update_time");
      expect(hasTimeFilter).toBe(false);

      // Result validation
      expect(result.bars.size).toBe(2);
      expect(result.bars.get("NSE:RELIANCE")?.close).toBe(1245);
      expect(result.bars.get("NSE:RELIANCE")?.lastBarUpdateTime).toBe(1790000100);
      expect(result.bars.get("NSE:TCS")?.lastBarUpdateTime).toBe(1790000150);
      expect(result.maxUpdateTs).toBe(1790000150);
    });

    it("injects strict last_bar_update_time > sinceTs filter when sinceTs is provided", async () => {
      let interceptedBody: string | null = null;

      globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        interceptedBody = typeof init?.body === "string" ? init.body : null;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            totalCount: 1,
            data: [
              {
                s: "NSE:INFY",
                d: [1800, 1820, 1790, 1815, 600000, 1790000200],
              },
            ],
          }),
        } as unknown as Response;
      });

      const result = await fetchTradingViewSnapshot("india", ["NSE"], 1790000150);

      expect(interceptedBody).not.toBeNull();
      const bodyStr = typeof interceptedBody === "string" ? interceptedBody : "{}";
      const parsedBody = JSON.parse(bodyStr) as {
        filter: Array<{ left: string; operation: string; right: unknown }>;
        columns: string[];
      };

      const timeFilter = parsedBody.filter.find((f) => f.left === "last_bar_update_time");
      expect(timeFilter).toBeDefined();
      expect(timeFilter?.operation).toBe("greater");
      expect(timeFilter?.right).toBe(1790000150);

      expect(result.bars.size).toBe(1);
      expect(result.maxUpdateTs).toBe(1790000200);
    });
  });

  describe("SnapshotCache delta lifecycle", () => {
    it("manages cold start, delta updates, zero-update skip, and watermark reset", async () => {
      // Setup matrix with 2 symbols
      const matrix = new MatrixStore(10);
      matrix.allocateOrGetIndex("NSE:RELIANCE");
      matrix.allocateOrGetIndex("NSE:TCS");

      let callCount = 0;
      let requestedSinceTs: number | undefined = undefined;

      globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        callCount++;
        const parsed = JSON.parse(init?.body as string) as {
          filter: Array<{ left: string; operation: string; right: unknown }>;
        };
        const timeFilter = parsed.filter.find((f) => f.left === "last_bar_update_time");
        requestedSinceTs = timeFilter ? (timeFilter.right as number) : undefined;

        if (callCount === 1) {
          // Cold start: full baseline
          return {
            ok: true,
            status: 200,
            json: async () => ({
              totalCount: 2,
              data: [
                { s: "NSE:RELIANCE", d: [1200, 1250, 1190, 1245, 1000, 1790000100] },
                { s: "NSE:TCS", d: [3500, 3550, 3480, 3520, 2000, 1790000110] },
              ],
            }),
          } as unknown as Response;
        }

        if (callCount === 2) {
          // Delta poll 1: 0 updates (market quiet)
          return {
            ok: true,
            status: 200,
            json: async () => ({
              totalCount: 0,
              data: [],
            }),
          } as unknown as Response;
        }

        // Delta poll 2: 1 update
        return {
          ok: true,
          status: 200,
          json: async () => ({
            totalCount: 1,
            data: [{ s: "NSE:RELIANCE", d: [1200, 1260, 1190, 1258, 1500, 1790000180] }],
          }),
        } as unknown as Response;
      });

      const cache = new SnapshotCache(0); // 0ms TTL for testing

      // 1. Initial Cold Start
      expect(cache.watermarkTs).toBeNull();
      const v1 = await cache.ensureFresh(matrix, "india");
      expect(v1).toBe(2); // Bumped from 1 to 2
      expect(requestedSinceTs).toBeUndefined(); // Full query
      expect(cache.watermarkTs).toBe(1790000110); // Highest timestamp

      // Verify bar 499 in matrix for RELIANCE
      const relBuf = matrix.exportStockBuffer("NSE:RELIANCE");
      expect(relBuf).not.toBeNull();
      const decoded1 = decodeBars(relBuf as ArrayBuffer);
      expect(decoded1[499]?.c).toBe(1245);

      // 2. Delta Query with 0 Updates (Quiet Market)
      const v2 = await cache.ensureFresh(matrix, "india");
      expect(requestedSinceTs).toBe(1790000110); // Polled with watermark
      expect(v2).toBe(2); // VERSION UNCHANGED! No false bump!
      expect(cache.watermarkTs).toBe(1790000110); // Watermark preserved

      // 3. Delta Query with 1 Update
      const v3 = await cache.ensureFresh(matrix, "india");
      expect(requestedSinceTs).toBe(1790000110);
      expect(v3).toBe(3); // VERSION BUMPED!
      expect(cache.watermarkTs).toBe(1790000180); // Watermark advanced to 1790000180
      const relBufUpdated = matrix.exportStockBuffer("NSE:RELIANCE");
      expect(relBufUpdated).not.toBeNull();
      const decoded2 = decodeBars(relBufUpdated as ArrayBuffer);
      expect(decoded2[499]?.c).toBe(1258);

      // 4. Reset Watermark (e.g. EOD Roll or Manual Bootstrap)
      cache.resetWatermark();
      expect(cache.watermarkTs).toBeNull();

      // Next call will perform full sync again
      await cache.ensureFresh(matrix, "india");
      expect(requestedSinceTs).toBeUndefined();
    });
  });
});
