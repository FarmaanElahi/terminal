import { describe, expect, it, vi } from "vitest";
import {
  CURATED_KITE_INDEX_SYMBOLS,
  fetchKiteInstrumentsMap,
  parseKiteCsv,
  resolveKiteSymbol,
} from "../kite-instrument-mapper";

describe("Kite Instrument Mapper (apps/web)", () => {
  const sampleKiteCsv = `instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
738561,2885,RELIANCE,"RELIANCE INDUSTRIES",0,,0,0.1,1,EQ,NSE,NSE
128083204,500325,RELIANCE,"RELIANCE INDUSTRIES",0,,0,0.05,1,EQ,BSE,BSE
4267265,16669,BAJAJ-AUTO,"BAJAJ AUTO",0,,0,1,1,EQ,NSE,NSE
519937,2031,M&M,"MAHINDRA & MAHINDRA",0,,0,0.1,1,EQ,NSE,NSE
2384129,9313,STLTECH-BE,"STERLITE TECHNOLOGIES",0,,0,0.05,1,EQ,NSE,NSE
3845889,15023,EMBASSY-RR,"EMBASSY OFFICE PARKS REIT",0,,0,0.05,1,EQ,NSE,NSE
256265,1001,NIFTY 50,"NIFTY 50",0,,0,0,0,EQ,INDICES,NSE
265,1,SENSEX,"SENSEX",0,,0,0,0,EQ,INDICES,BSE
999999,8888,NIFTY26SEPFUT,"NIFTY",0,2026-09-25,0,0.05,50,FUT,NFO-FUT,NFO`;

  describe("parseKiteCsv", () => {
    it("returns empty map on empty or invalid CSV", () => {
      expect(parseKiteCsv("").size).toBe(0);
      expect(parseKiteCsv(undefined as any).size).toBe(0);
    });

    it("extracts NSE and BSE equities and indices as composite <EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>", () => {
      const map = parseKiteCsv(sampleKiteCsv);

      expect(map.get("NSE:RELIANCE")).toBe("NSE:RELIANCE:738561");
      expect(map.get("BSE:RELIANCE")).toBe("BSE:RELIANCE:128083204");
      expect(map.get("NSE:BAJAJ-AUTO")).toBe("NSE:BAJAJ-AUTO:4267265");
      expect(map.get("NSE:M&M")).toBe("NSE:M&M:519937");
      expect(map.get("NSE:STLTECH-BE")).toBe("NSE:STLTECH-BE:2384129");
      expect(map.get("NSE:EMBASSY-RR")).toBe("NSE:EMBASSY-RR:3845889");
      expect(map.get("NSE:NIFTY 50")).toBe("NSE:NIFTY 50:256265");
      expect(map.get("BSE:SENSEX")).toBe("BSE:SENSEX:265");

      // Derivative (NFO-FUT) must not be in map
      expect(map.has("NFO:NIFTY26SEPFUT")).toBe(false);
    });
  });

  describe("resolveKiteSymbol", () => {
    const map = parseKiteCsv(sampleKiteCsv);

    it("resolves curated index symbols directly without requiring CSV entry", () => {
      expect(resolveKiteSymbol("NSE:NIFTY", "NSE", "NIFTY 50", new Map())).toBe(
        CURATED_KITE_INDEX_SYMBOLS["NSE:NIFTY"],
      );
      expect(resolveKiteSymbol("NSE:BANKNIFTY", "NSE", "BANK NIFTY", new Map())).toBe(
        CURATED_KITE_INDEX_SYMBOLS["NSE:BANKNIFTY"],
      );
      expect(resolveKiteSymbol("BSE:SENSEX", "BSE", "SENSEX", new Map())).toBe(
        CURATED_KITE_INDEX_SYMBOLS["BSE:SENSEX"],
      );
    });

    it("resolves direct equity match in <EXCHANGE>:<TRADING_SYMBOL>:<TOKEN> format", () => {
      expect(resolveKiteSymbol("NSE:RELIANCE", "NSE", "RELIANCE", map)).toBe("NSE:RELIANCE:738561");
      expect(resolveKiteSymbol("BSE:RELIANCE", "BSE", "RELIANCE", map)).toBe("BSE:RELIANCE:128083204");
    });

    it("normalizes underscore to hyphen (e.g. BAJAJ_AUTO -> NSE:BAJAJ-AUTO:4267265)", () => {
      expect(resolveKiteSymbol("NSE:BAJAJ_AUTO", "NSE", "BAJAJ_AUTO", map)).toBe("NSE:BAJAJ-AUTO:4267265");
    });

    it("normalizes underscore to ampersand (e.g. M_M -> NSE:M&M:519937)", () => {
      expect(resolveKiteSymbol("NSE:M_M", "NSE", "M_M", map)).toBe("NSE:M&M:519937");
    });

    it("normalizes dot to hyphen (e.g. EMBASSY.RR -> NSE:EMBASSY-RR:3845889)", () => {
      expect(resolveKiteSymbol("NSE:EMBASSY.RR", "NSE", "EMBASSY.RR", map)).toBe("NSE:EMBASSY-RR:3845889");
    });

    it("resolves trade-for-trade series suffix (e.g. STLTECH -> NSE:STLTECH-BE:2384129)", () => {
      expect(resolveKiteSymbol("NSE:STLTECH", "NSE", "STLTECH", map)).toBe("NSE:STLTECH-BE:2384129");
    });

    it("returns undefined for unknown or US symbols", () => {
      expect(resolveKiteSymbol("NASDAQ:AAPL", "NASDAQ", "AAPL", map)).toBeUndefined();
      expect(resolveKiteSymbol("NSE:NONEXISTENT", "NSE", "NONEXISTENT", map)).toBeUndefined();
    });
  });

  describe("fetchKiteInstrumentsMap", () => {
    it("fetches and parses CSV over HTTP", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(sampleKiteCsv, {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        }),
      );

      try {
        const result = await fetchKiteInstrumentsMap("https://mock.kite.trade/instruments");
        expect(result.get("NSE:RELIANCE")).toBe("NSE:RELIANCE:738561");
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("returns empty map on HTTP error without throwing", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response("Server Error", { status: 500 }),
      );

      try {
        const result = await fetchKiteInstrumentsMap("https://mock.kite.trade/instruments");
        expect(result.size).toBe(0);
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("returns empty map on network failure without throwing", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
        new Error("Network connection lost"),
      );

      try {
        const result = await fetchKiteInstrumentsMap("https://mock.kite.trade/instruments");
        expect(result.size).toBe(0);
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });
});
