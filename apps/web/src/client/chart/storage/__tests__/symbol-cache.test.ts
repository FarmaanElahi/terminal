import { describe, it, expect } from "vitest";
import { symbolCache, SymbolCache } from "../symbol-cache.js";

describe("SymbolCache & SymbolSearchIndex", () => {
  it("initializes synchronously with seed symbols", () => {
    const symbols = symbolCache.getAllSymbols();
    expect(symbols.length).toBeGreaterThan(0);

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

  it("instantiates fresh cache with instant search capability", () => {
    const fresh = new SymbolCache();
    const results = fresh.searchSymbols("TCS");
    expect(results.length).toBeGreaterThan(0);
    const tcs = results[0];
    expect(tcs?.n).toBe("TCS");
  });
});
