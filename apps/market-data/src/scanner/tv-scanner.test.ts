import { describe, expect, it, vi } from "vitest";
import { harvestAllSymbols } from "./tv-scanner";

describe("TradingView Scanner Ingestion", () => {
  it("generates backendCatalog, clientCatalog, and compactLookup with correct schemas", async () => {
    const mockIndiaResponse = {
      totalCount: 1,
      data: [
        {
          s: "NSE:RELIANCE",
          d: ["RELIANCE", "Reliance Industries Limited", "reliance", "stock", ["common"], 1250, 1000000, 16000000000, "INE002A01018", "NSE"],
        },
      ],
    };

    const mockAmericaResponse = {
      totalCount: 1,
      data: [
        {
          s: "NASDAQ:AAPL",
          d: ["AAPL", "Apple Inc.", "apple", "stock", ["common"], 220, 2000000, 30000000000, "US0378331005", "NASDAQ"],
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("/india/scan")) {
        return new Response(JSON.stringify(mockIndiaResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (urlStr.includes("/america/scan")) {
        return new Response(JSON.stringify(mockAmericaResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not found", { status: 404 });
    });

    try {
      const { backendCatalog, clientCatalog, compactLookup } = await harvestAllSymbols();

      // 1. Curated indices are present
      const nifty = clientCatalog.symbols.find((s) => s.s === "NSE:NIFTY");
      expect(nifty).toBeDefined();
      expect(nifty?.type).toBe("index");

      // 2. Scanned stocks are present
      const reliance = clientCatalog.symbols.find((s) => s.s === "NSE:RELIANCE");
      expect(reliance).toBeDefined();
      expect(reliance?.isin).toBe("INE002A01018");
      // Verify clientCatalog strips provider mappings
      expect((reliance as any).providers).toBeUndefined();

      // 3. Backend catalog does NOT pre-populate providers — UpstoxProvider
      //    resolves NSE_EQ|<isin> / BSE_EQ|<isin> from the isin field at fetch-time.
      const backendReliance = backendCatalog.symbols.find((s) => s.s === "NSE:RELIANCE");
      expect(backendReliance?.isin).toBe("INE002A01018");
      expect(backendReliance?.providers).toBeUndefined(); // providers not stored by scanner

      // 4. US equities are present
      const aapl = clientCatalog.symbols.find((s) => s.s === "NASDAQ:AAPL");
      expect(aapl).toBeDefined();
      expect(aapl?.exch).toBe("NASDAQ");
      expect(aapl?.session).toBe("0930-1600");

      // 5. Compact lookup is streamlined for Durable Object memory
      const compactAapl = compactLookup.find((c) => c.s === "NASDAQ:AAPL");
      expect(compactAapl).toBeDefined();
      expect(compactAapl?.s).toBe("NASDAQ:AAPL");
      expect(compactAapl?.exch).toBe("NASDAQ");
      expect((compactAapl as any).d).toBeUndefined(); // descriptions omitted
      expect((compactAapl as any).logoid).toBeUndefined(); // logos omitted
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("syncSymbolsToR2 stores all 3 artifacts in R2 and notifies ChartHubDO", async () => {
    const r2Store = new Map<string, string>();
    const mockR2Bucket: any = {
      put: vi.fn(async (key: string, value: string) => {
        r2Store.set(key, value);
      }),
      get: vi.fn(async (key: string) => {
        const val = r2Store.get(key);
        if (!val) return null;
        return {
          text: async () => val,
          httpEtag: "test-etag",
        };
      }),
    };

    const mockStub = {
      fetch: vi.fn().mockResolvedValue(new Response("ok")),
    };
    const mockEnv: any = {
      SYMBOLS_BUCKET: mockR2Bucket,
      CHART_HUB: {
        idFromName: vi.fn().mockReturnValue("hub-id"),
        get: vi.fn().mockReturnValue(mockStub),
      },
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes("internal/reload-symbols")) {
        return new Response("ok", { status: 200 });
      }
      return new Response(
        JSON.stringify({
          totalCount: 1,
          data: [{ s: "NSE:TEST", d: ["TEST", "Test Co", "test", "stock", ["common"], 100, 10, 1000, "INE123", "NSE"] }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    try {
      const { syncSymbolsToR2 } = await import("../index");
      const result = await syncSymbolsToR2(mockEnv);

      expect(result.count).toBeGreaterThan(0);
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols.json", expect.any(String), expect.any(Object));
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols-backend.json", expect.any(String), expect.any(Object));
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols-compact.json", expect.any(String), expect.any(Object));
      expect(mockStub.fetch).toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
