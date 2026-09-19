import { describe, it, expect, beforeEach } from "vitest";
import { symbolCache } from "../symbol-cache.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";

const testCatalog = {
  exchanges: {
    NSE: { name: "NSE India", timezone: "Asia/Kolkata", currency: "INR" },
    BSE: { name: "BSE India", timezone: "Asia/Kolkata", currency: "INR" },
  },
  symbols: [
    {
      s: "NSE:NIFTY",
      n: "NIFTY 50",
      d: "Nifty 50 Index",
      type: "index",
      exch: "NSE",
    },
    {
      s: "NSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance Industries Limited",
      type: "stock",
      exch: "NSE",
    },
    {
      s: "NSE:BANKNIFTY",
      n: "BANK NIFTY",
      d: "Nifty Bank Index",
      type: "index",
      exch: "NSE",
    },
    {
      s: "BSE:SENSEX",
      n: "SENSEX",
      d: "BSE SENSEX Index",
      type: "index",
      exch: "BSE",
    },
    {
      s: "NSE:TCS",
      n: "TCS",
      d: "Tata Consultancy Services Limited",
      type: "stock",
      exch: "NSE",
    },
  ],
};

describe("SymbolCache & SymbolSearchIndex", () => {
  beforeEach(() => {
    useSymbolStore.getState().setCatalog(testCatalog);
  });

  it("provides loaded symbols and lookups", () => {
    const symbols = symbolCache.getAllSymbols();
    expect(symbols.length).toBe(5);

    const nifty = symbolCache.getSymbol("NSE:NIFTY");
    expect(nifty).toBeDefined();
    expect(nifty?.n).toBe("NIFTY 50");
    expect(nifty?.exch).toBe("NSE");

    const reliance = symbolCache.getSymbol("NSE:RELIANCE");
    expect(reliance).toBeDefined();
    expect(reliance?.n).toBe("RELIANCE");
  });

  it("performs fast prefix search on tickers without network requests", () => {
    const matches = symbolCache.searchSymbols("REL");
    expect(matches.length).toBeGreaterThan(0);
    const first = matches[0];
    expect(first?.n).toBe("RELIANCE");
  });

  it("performs prefix search on descriptions", () => {
    const matches = symbolCache.searchSymbols("Bank");
    expect(matches.length).toBeGreaterThan(0);
    const bankSymbol = matches.find((s) => s.s === "NSE:BANKNIFTY" || s.d.includes("Bank"));
    expect(bankSymbol).toBeDefined();
  });

  it("filters search results by exchange", () => {
    const bseMatches = symbolCache.searchSymbols("SEN", "BSE");
    expect(bseMatches.length).toBeGreaterThan(0);
    const sensex = bseMatches[0];
    expect(sensex?.exch).toBe("BSE");
  });

  it("instantiates and searches symbols with instant response", () => {
    const results = symbolCache.searchSymbols("TCS");
    expect(results.length).toBeGreaterThan(0);
    const tcs = results[0];
    expect(tcs?.n).toBe("TCS");
  });
});
