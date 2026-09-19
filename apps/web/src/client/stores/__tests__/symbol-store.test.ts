import { describe, it, expect, beforeEach } from "vitest";
import { useSymbolStore, SymbolSearchIndex } from "../symbol-store.js";

const sampleCatalog = {
  exchanges: {
    NSE: {
      name: "National Stock Exchange of India",
      timezone: "Asia/Kolkata",
      currency: "INR",
    },
    BSE: {
      name: "Bombay Stock Exchange",
      timezone: "Asia/Kolkata",
      currency: "INR",
    },
    NASDAQ: {
      name: "NASDAQ",
      timezone: "America/New_York",
      currency: "USD",
    },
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
      s: "NSE:TCS",
      n: "TCS",
      d: "Tata Consultancy Services Limited",
      type: "stock",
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
      s: "NASDAQ:AAPL",
      n: "AAPL",
      d: "Apple Inc.",
      type: "stock",
      exch: "NASDAQ",
    },
  ],
};

describe("useSymbolStore (Global Zustand Symbol State)", () => {
  it("initializes globally with exchange configuration", () => {
    const state = useSymbolStore.getState();
    expect(state.isLoaded).toBe(true);

    const exch = state.getExchange("NSE");
    expect(exch).toBeDefined();
    expect(exch?.timezone).toBe("Asia/Kolkata");
  });

  it("loads fresh catalog and updates Trie index reactively", () => {
    useSymbolStore.getState().setCatalog(sampleCatalog);

    const state = useSymbolStore.getState();
    expect(state.symbols.length).toBe(5);

    const nifty = state.getSymbol("NSE:NIFTY");
    expect(nifty).toBeDefined();
    expect(nifty?.n).toBe("NIFTY 50");
    expect(nifty?.exch).toBe("NSE");

    const apple = state.getSymbol("NASDAQ:AAPL");
    expect(apple).toBeDefined();
    expect(apple?.n).toBe("AAPL");
    expect(apple?.exch).toBe("NASDAQ");
  });

  it("performs instantaneous Trie search for tickers and descriptions", () => {
    useSymbolStore.getState().setCatalog(sampleCatalog);
    const state = useSymbolStore.getState();

    const relMatches = state.search("RELIANCE");
    expect(relMatches.length).toBeGreaterThan(0);
    expect(relMatches[0]?.n).toBe("RELIANCE");

    const tcsMatches = state.search("TCS");
    expect(tcsMatches.length).toBeGreaterThan(0);
    expect(tcsMatches[0]?.n).toBe("TCS");

    const niftyMatches = state.search("NIFTY");
    expect(niftyMatches.length).toBeGreaterThan(0);
    expect(niftyMatches[0]?.s).toBe("NSE:NIFTY");
  });

  it("supports exchange filtering in search", () => {
    useSymbolStore.getState().setCatalog(sampleCatalog);
    const state = useSymbolStore.getState();

    const bseMatches = state.search("SENSEX", "BSE");
    expect(bseMatches.length).toBeGreaterThan(0);
    expect(bseMatches[0]?.exch).toBe("BSE");

    const nasdaqMatches = state.search("AAPL", "NASDAQ");
    expect(nasdaqMatches.length).toBe(1);
    expect(nasdaqMatches[0]?.exch).toBe("NASDAQ");
  });
});

describe("SymbolSearchIndex (Prefix Trie)", () => {
  it("indexes and retrieves multiple candidate tokens", () => {
    const trie = new SymbolSearchIndex([
      {
        s: "NSE:INFY",
        n: "INFY",
        d: "Infosys Limited",
        type: "stock",
        exch: "NSE",
      },
      {
        s: "NSE:WIPRO",
        n: "WIPRO",
        d: "Wipro Limited",
        type: "stock",
        exch: "NSE",
      },
    ]);

    const res = trie.search("INF");
    expect(res.length).toBe(1);
    expect(res[0]?.n).toBe("INFY");

    const descRes = trie.search("Limited");
    expect(descRes.length).toBe(2);
  });
});
