import { describe, expect, it, vi } from "vitest";
import { NativeProvider } from "../provider.js";
import type { SymbolCatalog } from "../catalog-source.js";
import { buildNativeCatalog } from "../catalog-source.js";
import type { NativeCatalogCache, NativeCatalogSnapshot } from "../catalog-cache.js";
import type { Bar, LoadedBars, NativeSymbol, TimeframePlan } from "../types.js";
import { parseTimeframe } from "../timeframe.js";
import type { CandleEngine } from "../candle-engine.js";
import type { UpstoxV3Adapter } from "../upstox/adapter.js";

const CATALOG: SymbolCatalog = {
  exchanges: {
    NSE: { name: "NSE", timezone: "Asia/Kolkata", currency: "INR" },
    BSE: { name: "BSE", timezone: "Asia/Kolkata", currency: "INR" },
  },
  symbols: [
    {
      s: "NSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance Industries Limited",
      type: "stock",
      exch: "NSE",
      isin: "INE002A01018",
      pricescale: 100,
      minmov: 5,
    },
    {
      s: "NSE:INFY",
      n: "INFY",
      d: "Infosys Limited",
      type: "stock",
      exch: "NSE",
      isin: "INE009A01021",
      pricescale: 100,
      minmov: 5,
    },
    {
      s: "NSE:NIFTY",
      n: "NIFTY 50",
      d: "Nifty 50 Index",
      type: "index",
      exch: "NSE",
      pricescale: 100,
      minmov: 5,
    },
    {
      s: "BSE:SENSEX",
      n: "SENSEX",
      d: "BSE Sensex",
      type: "index",
      exch: "BSE",
      pricescale: 100,
      minmov: 5,
    },
    {
      s: "BSE:RELIANCE",
      n: "RELIANCE",
      d: "Reliance Industries Limited",
      type: "stock",
      exch: "BSE",
      isin: "INE002A01018",
      pricescale: 100,
      minmov: 5,
    },
    {
      s: "NASDAQ:AAPL",
      n: "AAPL",
      d: "Apple Inc.",
      type: "stock",
      exch: "NASDAQ",
      pricescale: 100,
      minmov: 1,
    },
  ],
};

const adapter = {} as UpstoxV3Adapter;

function engineFor(bars: Bar[], loadedPlan: TimeframePlan | null): CandleEngine {
  return {
    load: vi.fn(async (_symbol: NativeSymbol, timeframe: string) => {
      const plan = loadedPlan ?? parseTimeframe(timeframe);
      if (!plan) throw new Error("bad timeframe");
      const loaded: LoadedBars = {
        plan,
        sourceBars: [...bars],
        bars: [...bars],
      };
      return loaded;
    }),
  } as unknown as CandleEngine;
}

function cachedSnapshot(
  exchange: string,
  updatedAt = Date.now(),
): NativeCatalogSnapshot {
  const built = buildNativeCatalog(CATALOG, exchange);
  return {
    version: 2,
    updatedAt,
    descriptors: built.descriptors,
    symbols: built.symbols,
  };
}

function memoryCatalogCache(snapshot: NativeCatalogSnapshot | null): NativeCatalogCache {
  let current = snapshot;
  return {
    load: async () => current,
    save: async (next) => {
      current = next;
    },
  };
}

describe("NativeProvider catalog source", () => {
  it("uses the app catalog for NSE symbols and derives Upstox keys", async () => {
    const provider = new NativeProvider({
      name: "native",
      exchange: "NSE",
      token: "token",
      catalogLoader: async () => CATALOG,
      adapter,
      engine: engineFor([], null),
      catalogCache: null,
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual([
      "INFY",
      "NIFTY",
      "RELIANCE",
    ]);
    const info = await provider.getSymbolInfo("NSE:RELIANCE");
    expect(info).toMatchObject({
      ticker: "RELIANCE",
      name: "RELIANCE",
      description: "Reliance Industries Limited",
      prefix: "NSE",
      exchange: "NSE",
      minTick: 0.05,
      priceScale: 2,
    });
  });

  it("builds BSE-specific symbols and keys without NSE collisions", async () => {
    const provider = new NativeProvider({
      name: "native-bse",
      exchange: "BSE",
      catalogLoader: async () => CATALOG,
      adapter,
      engine: engineFor([], null),
      catalogCache: null,
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual([
      "RELIANCE",
      "SENSEX",
    ]);
  });

  it("passes the catalog's instrument key to the engine", async () => {
    const bars: Bar[] = [
      { time: 1_000, open: 100, high: 102, low: 99, close: 101, volume: 10 },
    ];
    const engine = engineFor(bars, null);
    const provider = new NativeProvider({
      name: "native",
      exchange: "NSE",
      catalogLoader: async () => CATALOG,
      adapter,
      engine,
      catalogCache: null,
    });

    const loaded = await provider.getBars("NSE:RELIANCE", "5m", { limit: 10 });
    expect(loaded).toEqual([
      { time: 1_000, open: 100, high: 102, low: 99, close: 101, volume: 10 },
    ]);
    expect(engine.load).toHaveBeenCalledWith(
      {
        symbol: "NSE:RELIANCE",
        ticker: "RELIANCE",
        exchange: "NSE",
        instrumentKey: "NSE_EQ|INE002A01018",
      },
      "5m",
      { from: undefined, to: undefined, limit: 10 },
    );
  });
});

describe("NativeProvider combined catalog", () => {
  it("includes BSE unique tickers in the single provider", async () => {
    const engine = engineFor([], null);
    const provider = new NativeProvider({
      name: "native",
      catalogLoader: async () => CATALOG,
      adapter,
      engine,
      catalogCache: null,
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual([
      "INFY",
      "NIFTY",
      "RELIANCE",
      "SENSEX",
    ]);

    await provider.getBars("BSE:SENSEX", "1D", { limit: 5 });
    expect(engine.load).toHaveBeenCalledWith(
      {
        symbol: "BSE:SENSEX",
        ticker: "SENSEX",
        exchange: "BSE",
        instrumentKey: "BSE_INDEX|SENSEX",
      },
      "1D",
      { from: undefined, to: undefined, limit: 5 },
    );
  });
});

describe("NativeProvider catalog cache", () => {
  it("boots from a fresh cached catalog without touching /api/symbols", async () => {
    const catalogLoader = vi.fn(async () => {
      throw new Error("must not fetch");
    });
    const provider = new NativeProvider({
      name: "native",
      exchange: "NSE",
      catalogLoader,
      adapter,
      engine: engineFor([], null),
      catalogCache: memoryCatalogCache(cachedSnapshot("NSE")),
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual([
      "INFY",
      "NIFTY",
      "RELIANCE",
    ]);
    expect(catalogLoader).not.toHaveBeenCalled();
  });

  it("falls back to a stale cache when /api/symbols is unavailable", async () => {
    const provider = new NativeProvider({
      name: "native",
      exchange: "NSE",
      catalogLoader: async () => {
        throw new Error("offline");
      },
      adapter,
      engine: engineFor([], null),
      catalogCache: memoryCatalogCache(cachedSnapshot("NSE", 0)),
    });

    const symbols = await provider.listSymbols();
    expect(symbols.map((symbol) => symbol.ticker)).toEqual([
      "INFY",
      "NIFTY",
      "RELIANCE",
    ]);
  });
});
