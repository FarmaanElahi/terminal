import { describe, expect, it } from "vitest";
import { SymbolItem, SymbolSearchIndex } from "./symbol-cache.js";

describe("SymbolSearchIndex", () => {
  const sampleSymbols: SymbolItem[] = [
    {
      s: "NSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance Industries Limited",
      type: "stock",
      exch: "NSE",
    },
    {
      s: "BSE:500325",
      n: "RELIANCE",
      d: "Reliance Industries Limited",
      type: "stock",
      exch: "BSE",
    },
    {
      s: "NSE:RELCHEMQ",
      n: "RELCHEMQ",
      d: "Reliance Chemotex Industries Ltd",
      type: "stock",
      exch: "NSE",
    },
    {
      s: "NSE:TCS",
      n: "TCS",
      d: "Tata Consultancy Services Limited",
      type: "stock",
      exch: "NSE",
    },
    {
      s: "NSE:TATAMOTORS",
      n: "TATAMOTORS",
      d: "Tata Motors Limited",
      type: "stock",
      exch: "NSE",
    },
    {
      s: "NSE:NIFTY",
      n: "NIFTY",
      d: "Nifty 50 Index",
      type: "index",
      exch: "NSE",
    },
    {
      s: "NASDAQ:AAPL",
      n: "AAPL",
      d: "Apple Inc.",
      type: "stock",
      exch: "NASDAQ",
    },
  ];

  it("ranks exact ticker matches first", () => {
    const index = new SymbolSearchIndex(sampleSymbols);
    const results = index.search("RELIANCE");
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results[0].n).toBe("RELIANCE");
    expect(results[1].n).toBe("RELIANCE");
  });

  it("finds symbols by prefix and description words", () => {
    const index = new SymbolSearchIndex(sampleSymbols);
    const results = index.search("TATA");
    expect(results.length).toBe(2);
    // TATAMOTORS starts with TATA -> ranked first
    expect(results[0].s).toBe("NSE:TATAMOTORS");
    // TCS description has word "Tata" -> ranked second
    expect(results[1].s).toBe("NSE:TCS");
  });

  it("filters by exchange correctly", () => {
    const index = new SymbolSearchIndex(sampleSymbols);
    const results = index.search("RELIANCE", "BSE");
    expect(results.length).toBe(1);
    expect(results[0].s).toBe("BSE:500325");
    expect(results[0].exch).toBe("BSE");
  });

  it("filters by symbol type correctly", () => {
    const index = new SymbolSearchIndex(sampleSymbols);
    const results = index.search("NIFTY", "", "index");
    expect(results.length).toBe(1);
    expect(results[0].s).toBe("NSE:NIFTY");
    expect(results[0].type).toBe("index");
  });

  it("respects limit parameter and executes in microseconds", () => {
    // Generate 10,000 synthetic items
    const largeList: SymbolItem[] = [];
    for (let i = 0; i < 10000; i++) {
      largeList.push({
        s: `NSE:SYM_${i}`,
        n: `SYM_${i}`,
        d: `Company ${i} Technologies Limited`,
        exch: "NSE",
        type: "stock",
      });
    }

    const index = new SymbolSearchIndex(largeList);
    const start = performance.now();
    const results = index.search("SYM", "", "", 20);
    const duration = performance.now() - start;

    expect(results.length).toBe(20);
    // Search must take less than 5ms even with 10k items
    expect(duration).toBeLessThan(5);
  });
});
