import { describe, it, expect } from "vitest";
import { useSymbolStore, SymbolSearchIndex } from "../symbol-store.js";

describe("useSymbolStore (Global Zustand Symbol State)", () => {
  it("initializes globally and synchronously with seed symbols", () => {
    const state = useSymbolStore.getState();
    expect(state.symbols.length).toBeGreaterThan(0);
    expect(state.isLoaded).toBe(true);

    const nifty = state.getSymbol("NSE:NIFTY");
    expect(nifty).toBeDefined();
    expect(nifty?.n).toBe("NIFTY 50");
    expect(nifty?.exch).toBe("NSE");

    const exch = state.getExchange("NSE");
    expect(exch).toBeDefined();
    expect(exch?.timezone).toBe("Asia/Kolkata");
  });

  it("performs instantaneous Trie search for tickers and descriptions", () => {
    const state = useSymbolStore.getState();

    const relMatches = state.search("RELIANCE");
    expect(relMatches.length).toBeGreaterThan(0);
    expect(relMatches[0]?.n).toBe("RELIANCE");

    const tcsMatches = state.search("TCS");
    expect(tcsMatches.length).toBeGreaterThan(0);
    expect(tcsMatches[0]?.n).toBe("TCS");

    const bankMatches = state.search("BANK");
    expect(bankMatches.length).toBeGreaterThan(0);
  });

  it("supports exchange filtering in search", () => {
    const state = useSymbolStore.getState();
    const bseMatches = state.search("SENSEX", "BSE");
    expect(bseMatches.length).toBeGreaterThan(0);
    expect(bseMatches[0]?.exch).toBe("BSE");
  });

  it("allows setting fresh catalog and updates Trie index reactively", () => {
    const customCatalog = {
      exchanges: {
        NSE: { name: "NSE India", timezone: "Asia/Kolkata", currency: "INR" },
      },
      symbols: [
        {
          s: "NSE:CUSTOMTEST",
          n: "CUSTOM",
          d: "Custom Test Company",
          type: "stock",
          exch: "NSE",
        },
      ],
    };

    useSymbolStore.getState().setCatalog(customCatalog);

    const updatedState = useSymbolStore.getState();
    expect(updatedState.symbols.length).toBe(1);

    const results = updatedState.search("CUSTOM");
    expect(results.length).toBe(1);
    expect(results[0]?.s).toBe("NSE:CUSTOMTEST");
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
