import { describe, expect, it, vi } from "vitest";
import { harvestAllSymbols } from "../tv-scanner";
import { syncSymbolsToR2 } from "../sync-symbols";

describe("TradingView Scanner Ingestion (apps/web)", () => {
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
      if (urlStr.includes("api.kite.trade/instruments")) {
        const mockCsv = `instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
738561,2885,RELIANCE,"RELIANCE INDUSTRIES",0,,0,0.1,1,EQ,NSE,NSE`;
        return new Response(mockCsv, {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }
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

      // 1. Curated indices are present with Kite symbols
      const nifty = clientCatalog.symbols.find((s) => s.s === "NSE:NIFTY");
      expect(nifty).toBeDefined();
      expect(nifty?.type).toBe("index");
      expect(nifty?.external_kite_symbol).toBe("NSE:NIFTY 50:256265");
      expect(typeof nifty?.external_kite_symbol).toBe("string");

      // 2. Scanned stocks are present with mapped external_kite_symbol
      const reliance = clientCatalog.symbols.find((s) => s.s === "NSE:RELIANCE");
      expect(reliance).toBeDefined();
      expect(reliance?.isin).toBe("INE002A01018");
      expect(reliance?.external_kite_symbol).toBe("NSE:RELIANCE:738561");
      expect(typeof reliance?.external_kite_symbol).toBe("string");
      expect(reliance?.providers?.upstox).toBe("NSE_EQ|INE002A01018");

      // 3. US equities are present without Kite tokens/symbols
      const aapl = clientCatalog.symbols.find((s) => s.s === "NASDAQ:AAPL");
      expect(aapl).toBeDefined();
      expect(aapl?.exch).toBe("NASDAQ");
      expect(aapl?.session).toBe("0930-1600");
      expect(aapl?.external_kite_symbol).toBeUndefined();

      // 4. Compact lookup is streamlined for fast routing
      const compactAapl = compactLookup.find((c) => c.s === "NASDAQ:AAPL");
      expect(compactAapl).toBeDefined();
      expect(compactAapl?.s).toBe("NASDAQ:AAPL");
      expect(compactAapl?.exch).toBe("NASDAQ");
      expect((compactAapl as any).d).toBeUndefined();
      expect((compactAapl as any).logoid).toBeUndefined();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("syncSymbolsToR2 stores all 3 artifacts in R2", async () => {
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

    const mockEnv: any = {
      SYMBOLS_BUCKET: mockR2Bucket,
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          totalCount: 1,
          data: [{ s: "NSE:TEST", d: ["TEST", "Test Co", "test", "stock", ["common"], 100, 10, 1000, "INE123", "NSE"] }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    try {
      const result = await syncSymbolsToR2(mockEnv);

      expect(result.count).toBeGreaterThan(0);
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols.json", expect.any(String), expect.any(Object));
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols-backend.json", expect.any(String), expect.any(Object));
      expect(mockR2Bucket.put).toHaveBeenCalledWith("symbols-compact.json", expect.any(String), expect.any(Object));
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
