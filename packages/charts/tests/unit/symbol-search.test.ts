import { describe, expect, it } from "vitest";

import type { SymbolDescriptor } from "../../src/core/provider.js";
import {
  createSymbolSearchIndex,
  normalizeSymbolType,
  rankSymbolSearchResults,
} from "../../src/core/symbol-search.js";

const SYMBOLS: SymbolDescriptor[] = [
  { ticker: "BTCUSDT", name: "Bitcoin / TetherUS", type: "crypto", exchange: "BINANCE", prefix: "BINANCE" },
  { ticker: "NIFTY 50", name: "Nifty 50", type: "index", exchange: "NSE", prefix: "NSE" },
  { ticker: "NIFTYBEES", name: "Nippon Nifty 50 ETF", type: "etf", exchange: "NSE", prefix: "NSE" },
  {
    ticker: "RELIANCE",
    name: "Reliance Industries Limited",
    type: "equity",
    exchange: "NSE",
    prefix: "NSE",
  },
  {
    ticker: "RELIANCE FUT 29 DEC 26",
    name: "Reliance Industries Limited",
    type: "future",
    group: "RELIANCE",
    exchange: "NSE",
    prefix: "NSE",
  },
  {
    ticker: "GOLD FUT 05 DEC 26",
    name: "Gold",
    type: "commodity",
    group: "GOLD",
    exchange: "MCX",
    prefix: "MCX",
  },
  {
    ticker: "EURUSD",
    name: "Euro / US Dollar",
    type: "forex",
    exchange: "FX",
    prefix: "FX",
  },
];

describe("feed symbol search", () => {
  it("normalizes type aliases", () => {
    expect(normalizeSymbolType("stock")).toBe("equity");
    expect(normalizeSymbolType("ETFs")).toBe("etf");
    expect(normalizeSymbolType("indices")).toBe("index");
    expect(normalizeSymbolType("futures")).toBe("future");
    expect(normalizeSymbolType("commodity futures")).toBe("commodity");
    expect(normalizeSymbolType("")).toBe("");
  });

  it("indexes exact, prefix, compact, substring, keyword, and multi-token queries", () => {
    const index = createSymbolSearchIndex(SYMBOLS);

    expect(index.search("reliance")[0]?.symbol.ticker).toBe("RELIANCE");
    expect(index.search("rel")[0]?.symbol.ticker).toBe("RELIANCE");
    expect(index.search("liance").map((result) => result.symbol.ticker)).toContain("RELIANCE");
    expect(index.search("btcusdt")[0]?.symbol.ticker).toBe("BTCUSDT");
    expect(index.search("nifty bees")[0]?.symbol.ticker).toBe("NIFTYBEES");
    expect(index.search("gold fut")[0]?.symbol.ticker).toBe("GOLD FUT 05 DEC 26");
    expect(index.search("zzzz")).toEqual([]);
  });

  it("returns all matches in catalog order for an empty query", () => {
    const index = createSymbolSearchIndex(SYMBOLS);
    expect(index.search("").map((result) => result.symbol.ticker)).toEqual([
      "BTCUSDT",
      "NIFTY 50",
      "NIFTYBEES",
      "RELIANCE",
      "RELIANCE FUT 29 DEC 26",
      "GOLD FUT 05 DEC 26",
      "EURUSD",
    ]);
  });

  it("ranks equal-score matches by type priority and applies the result limit", () => {
    const page = rankSymbolSearchResults(
      SYMBOLS.map((symbol) => ({ symbol, score: 0 })),
      { limit: 4 },
    );

    expect(page.total).toBe(SYMBOLS.length);
    expect(page.results.map((result) => result.symbol.ticker)).toEqual([
      "RELIANCE",
      "NIFTYBEES",
      "BTCUSDT",
      "NIFTY 50",
    ]);
  });

  it("honors custom type priority and a zero limit", () => {
    const ranked = rankSymbolSearchResults(
      SYMBOLS.map((symbol) => ({ symbol, score: 0 })),
      { typePriority: ["commodity", "equity"], limit: 2 },
    );
    expect(ranked.results.map((result) => result.symbol.ticker)).toEqual([
      "GOLD FUT 05 DEC 26",
      "RELIANCE",
    ]);
    expect(ranked.total).toBe(SYMBOLS.length);

    const none = rankSymbolSearchResults(
      SYMBOLS.map((symbol) => ({ symbol, score: 0 })),
      { limit: 0 },
    );
    expect(none.results).toEqual([]);
    expect(none.total).toBe(SYMBOLS.length);
  });
});
