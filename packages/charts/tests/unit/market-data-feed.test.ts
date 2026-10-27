import { describe, expect, it, vi } from "vitest";

import { MarketDataFeed } from "../../src/core/market-data-feed.js";
import { ProviderError } from "../../src/core/provider.js";
import type {
  MarketDataProvider,
  ProviderBarRange,
  ProviderInfo,
  ProviderSymbolInfo,
  SymbolDescriptor,
} from "../../src/core/provider.js";
import type { Bar } from "../../src/core/types.js";

function bar(t: number, c: number, patch: Partial<Bar> = {}): Bar {
  return { t, o: c, h: c + 1, l: c - 1, c, v: 10, ...patch };
}

function info(overrides: Partial<ProviderInfo> = {}): ProviderInfo {
  return {
    name: "fixture",
    displayName: "Fixture",
    supportedTimeframes: ["1m", "1h"],
    defaultTimeframe: "1h",
    dataStatus: "streaming",
    capabilities: { enumerate: true, stream: true, symbolInfo: true },
    ...overrides,
  };
}

function fixtureProvider(overrides: Partial<MarketDataProvider> = {}): MarketDataProvider {
  return {
    info: () => info(),
    getBars: vi.fn(async () => [bar(1, 10), bar(2, 20)]),
    listSymbols: vi.fn(async () => []),
    getSymbolInfo: vi.fn(async (ticker: string): Promise<ProviderSymbolInfo> => ({
      ticker,
      description: "Fixture / USD",
      exchange: "FIXTURE",
      minTick: 0.01,
      timezone: "UTC",
      supportedTimeframes: ["1m", "1h"],
    })),
    ...overrides,
  };
}

describe("market data feed", () => {
  it("exposes the union of provider timeframes and narrows by symbol", () => {
    const feed = new MarketDataFeed({
      providers: {
        first: fixtureProvider({
          info: () => info({ supportedTimeframes: ["1m", "1h"], defaultTimeframe: "1h" }),
          listSymbols: async () => [{ ticker: "ONE" }],
        }),
        second: fixtureProvider({
          info: () => info({ supportedTimeframes: ["1D"], defaultTimeframe: "1D" }),
          listSymbols: async () => [{ ticker: "TWO" }],
        }),
      },
    });

    expect(feed.timeframeConfig.supportedTimeframes).toEqual(["1m", "1h", "1D"]);
    expect(feed.timeframeConfigForSymbol("SECOND:TWO").supportedTimeframes).toEqual(["1D"]);
  });

  it("routes history through the provider with countBack as limit", async () => {
    const getBars = vi.fn(async () => [bar(1, 10)]);
    const feed = new MarketDataFeed({
      providers: { fixture: fixtureProvider({ getBars }) },
    });

    const page = await feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1h",
      from: 100,
      to: 500,
      countBack: 4,
      session: "regular",
      adjustments: "raw",
      fields: ["close"],
      firstDataRequest: true,
      requestId: 42,
    });

    expect(getBars).toHaveBeenCalledWith("ABC", "1h", expect.objectContaining({
      from: 100,
      to: 500,
      limit: 4,
      session: "regular",
      adjustments: "raw",
      fields: ["close"],
      signal: expect.any(AbortSignal),
    }));
    expect(page).toMatchObject({ requestId: 42, bars: [bar(1, 10)] });
  });

  it("normalizes provider bars and reports empty history", async () => {
    const feed = new MarketDataFeed({
      providers: {
        fixture: fixtureProvider({
          getBars: async () => [
            bar(3, 30),
            null as unknown as Bar,
            { t: 1, o: 10, h: 9, l: 12, c: 11, v: -3 },
            bar(3, 33),
          ] as Bar[],
        }),
      },
    });

    const page = await feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 1,
    });

    expect(page.bars).toEqual([
      { t: 1, o: 10, h: 11, l: 10, c: 11, v: 0 },
      { t: 3, o: 33, h: 34, l: 32, c: 33, v: 10 },
    ]);

    const empty = new MarketDataFeed({
      providers: { fixture: fixtureProvider({ getBars: async () => [] }) },
    });
    await expect(empty.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 2,
    })).resolves.toMatchObject({ metadata: { noData: true } });
  });

  it("reports malformed provider bar payloads instead of throwing a TypeError", async () => {
    const feed = new MarketDataFeed({
      providers: {
        fixture: fixtureProvider({
          getBars: async () => null as unknown as Bar[],
        }),
      },
    });

    await expect(feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 4,
    })).rejects.toMatchObject({ code: "parse" });
  });

  it("builds resolved symbol metadata from provider detail", async () => {
    const feed = new MarketDataFeed({
      providers: { fixture: fixtureProvider() },
    });

    await expect(feed.resolveSymbol("FIXTURE:ABC")).resolves.toMatchObject({
      symbol: "fixture:ABC",
      ticker: "ABC",
      name: "Fixture / USD",
      exchange: "FIXTURE",
      timezone: "UTC",
      priceFormat: { pricescale: 100, minmov: 1 },
      supportedTimeframes: ["1m", "1h"],
      dataStatus: "streaming",
      hasEmptyBars: false,
    });
  });

  it("supports bare-symbol routing through a provider index", async () => {
    const provider = fixtureProvider({
      listSymbols: async (): Promise<SymbolDescriptor[]> => [{ ticker: "BTCUSDT" }],
      getBars: async () => [bar(1, 10)],
    });
    const feed = new MarketDataFeed({ providers: { binance: provider } });

    await expect(feed.resolve("btcusdt")).resolves.toMatchObject({
      provider: "binance",
      ticker: "BTCUSDT",
    });
    await expect(feed.loadBars({
      symbol: "BTCUSDT",
      timeframe: "1h",
      firstDataRequest: true,
      requestId: 7,
    })).resolves.toMatchObject({ requestId: 7 });
    expect(feed.canonicalSymbol("btcusdt")).toBe("binance:BTCUSDT");
  });

  it("searches provider catalogs with type filters, priority, and limits", async () => {
    const provider = fixtureProvider({
      listSymbols: async (): Promise<SymbolDescriptor[]> => [
        { ticker: "BTCUSDT", name: "Bitcoin / TetherUS", type: "crypto", exchange: "BINANCE" },
        { ticker: "NIFTYBEES", name: "Nippon Nifty 50 ETF", type: "etf", exchange: "NSE", prefix: "NSE" },
        { ticker: "NIFTY 50", name: "Nifty 50", type: "index", exchange: "NSE", prefix: "NSE" },
        { ticker: "RELIANCE", name: "Reliance Industries", type: "equity", exchange: "NSE", prefix: "NSE" },
      ],
    });
    const feed = new MarketDataFeed({ providers: { fixture: provider } });

    const page = await feed.searchSymbols("", { limit: 2 });
    expect(page.total).toBe(4);
    expect(page.results.map((result) => result.symbol.ticker)).toEqual(["RELIANCE", "NIFTYBEES"]);
    expect(page.results[0]?.symbol.provider).toBe("fixture");

    const filtered = feed.searchSymbolsNow("", { types: ["crypto"], limit: 10 });
    expect(filtered.total).toBe(1);
    expect(filtered.results[0]?.symbol.ticker).toBe("BTCUSDT");

    const prefix = await feed.searchSymbols("nif", { limit: 10 });
    expect(prefix.results.map((result) => result.symbol.ticker)).toEqual(["NIFTYBEES", "NIFTY 50"]);

    const missing = await feed.searchSymbols("x", { provider: "missing" });
    expect(missing).toEqual({ results: [], total: 0 });
  });

  it("fails an unknown live symbol instead of parking when configured fail-fast", async () => {
    const feed = new MarketDataFeed({
      providers: { fixture: fixtureProvider({ listSymbols: async () => [] }) },
      parkUnresolved: false,
    });
    await feed.ready();

    await expect(feed.loadBars({
      symbol: "NVDA",
      timeframe: "1h",
      firstDataRequest: true,
      requestId: 1,
    })).rejects.toMatchObject({ code: "unknown-symbol" });
  });

  it("aborts in-flight history through cancelBars", async () => {
    let started = false;
    const provider = fixtureProvider({
      getBars: (_ticker, _timeframe, range: ProviderBarRange) => new Promise((_resolve, reject) => {
        started = true;
        range.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        }, { once: true });
      }),
    });
    const feed = new MarketDataFeed({ providers: { fixture: provider } });
    const pending = feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 9,
    });

    await vi.waitFor(() => expect(started).toBe(true));
    feed.cancelBars(9);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("aborts history through the caller signal and feed destroy", async () => {
    let started = 0;
    const provider = fixtureProvider({
      getBars: (_ticker, _timeframe, range: ProviderBarRange) => new Promise((_resolve, reject) => {
        started += 1;
        range.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        }, { once: true });
      }),
    });
    const feed = new MarketDataFeed({ providers: { fixture: provider } });
    const external = new AbortController();
    const first = feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 10,
      signal: external.signal,
    });
    await vi.waitFor(() => expect(started).toBe(1));
    external.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });

    const second = feed.loadBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 11,
    });
    await vi.waitFor(() => expect(started).toBe(2));
    feed.destroy();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps provider live subscriptions and normalizes their bars", () => {
    let emit: (bar: Bar) => void = () => {};
    const cleanup = vi.fn();
    const provider = fixtureProvider({
      subscribe: vi.fn((_ticker, _timeframe, onBar) => {
        emit = onBar;
        return cleanup;
      }),
    });
    const feed = new MarketDataFeed({ providers: { fixture: provider } });
    const onBar = vi.fn();

    const unsubscribe = feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar,
    });

    emit({ t: 3, o: 10, h: 9, l: 12, c: 11, v: -4 });
    expect(onBar).toHaveBeenCalledWith({
      t: 3,
      o: 10,
      h: 11,
      l: 10,
      c: 11,
      v: 0,
    });
    unsubscribe();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("polls a provider that has no live subscription", async () => {
    const getBars = vi.fn(async () => [bar(1, 10), bar(2, 20)]);
    const feed = new MarketDataFeed({
      pollIntervalMs: 5,
      providers: {
        fixture: fixtureProvider({
          getBars,
          subscribe: undefined,
        }),
      },
    });
    const onBar = vi.fn();
    const unsubscribe = feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar,
    });

    await vi.waitFor(() => expect(onBar).toHaveBeenCalled());
    expect(getBars.mock.calls.length).toBeGreaterThan(0);
    unsubscribe();
    const calls = getBars.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(getBars).toHaveBeenCalledTimes(calls);
  });

  it("rejects a symbol no provider serves when parking is disabled", async () => {
    const feed = new MarketDataFeed({ parkUnresolved: false });
    await expect(feed.loadBars({
      symbol: "NOPE",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 1,
    })).rejects.toBeInstanceOf(ProviderError);
  });

  it("parks an unresolved request until a provider is registered", async () => {
    const feed = new MarketDataFeed();
    let settled = false;
    const pending = feed.loadBars({
      symbol: "BINANCE:BTCUSDT",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 12,
    });
    void pending.finally(() => {
      settled = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    feed.registerProvider("binance", fixtureProvider({
      getBars: async () => [bar(1, 10)],
    }));
    await expect(pending).resolves.toMatchObject({
      requestId: 12,
      bars: [{ t: 1, c: 10 }],
    });
  });

  it("aggregates provider summaries and symbols", async () => {
    const feed = new MarketDataFeed({
      providers: {
        first: fixtureProvider({ listSymbols: async () => [{ ticker: "ONE" }] }),
        second: fixtureProvider({ listSymbols: async () => [{ ticker: "TWO" }] }),
      },
    });

    expect(feed.providers()).toHaveLength(2);
    await expect(feed.symbols()).resolves.toEqual([
      { ticker: "ONE", provider: "first" },
      { ticker: "TWO", provider: "second" },
    ]);
  });

  it("keeps colliding chart-local request ids isolated in a shared feed", async () => {
    const pending: Array<{
      resolve: (bars: Bar[]) => void;
      signal: AbortSignal;
    }> = [];
    const getBars = vi.fn((_ticker: string, _timeframe, range: ProviderBarRange) =>
      new Promise<Bar[]>((resolve) => {
        pending.push({ resolve, signal: range.signal as AbortSignal });
      })
    );
    const feed = new MarketDataFeed({
      providers: { fixture: fixtureProvider({ getBars }) },
    });

    const firstAbort = new AbortController();
    const secondAbort = new AbortController();
    const first = feed.loadBars({
      symbol: "FIXTURE:A",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 1,
      signal: firstAbort.signal,
    });
    const second = feed.loadBars({
      symbol: "FIXTURE:B",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 1,
      signal: secondAbort.signal,
    });

    await vi.waitFor(() => expect(pending).toHaveLength(2));
    const firstRequest = pending[0];
    const secondRequest = pending[1];
    expect(firstRequest?.signal.aborted).toBe(false);
    expect(secondRequest?.signal.aborted).toBe(false);

    firstRequest?.resolve([bar(1, 10)]);
    await expect(first).resolves.toMatchObject({ requestId: 1 });

    // A chart finishing its request must not make a colliding ID cancelable
    // against another chart's still-pending request.
    feed.cancelBars(1);
    expect(secondRequest?.signal.aborted).toBe(false);
    secondRequest?.resolve([bar(2, 20)]);
    await expect(second).resolves.toMatchObject({ requestId: 1 });
  });

  it("uses a conservative timeframe intersection before a bare symbol is indexed", () => {
    const feed = new MarketDataFeed({
      providers: {
        crypto: fixtureProvider({
          info: () => info({
            supportedTimeframes: ["1m", "1h", "1D"],
            defaultTimeframe: "1h",
          }),
          listSymbols: async () => [{ ticker: "BTCUSDT" }],
        }),
        equities: fixtureProvider({
          info: () => info({
            supportedTimeframes: ["1D"],
            defaultTimeframe: "1D",
          }),
          listSymbols: async () => [{ ticker: "AAPL" }],
        }),
      },
    });

    expect(feed.timeframeConfigForSymbol("AAPL")).toMatchObject({
      supportedTimeframes: ["1D"],
      defaultTimeframe: "1D",
    });
    expect(feed.timeframeConfig.supportedTimeframes).toEqual(["1m", "1h", "1D"]);
  });

  it("stays conservative when an unresolved provider declares no timeframes", () => {
    const feed = new MarketDataFeed({
      providers: {
        declared: fixtureProvider({
          info: () => info({
            supportedTimeframes: ["1m", "1h", "1D"],
            defaultTimeframe: "1h",
          }),
          listSymbols: async () => [{ ticker: "DECLARED" }],
        }),
        undeclared: fixtureProvider({
          info: () => info({
            supportedTimeframes: undefined,
            defaultTimeframe: undefined,
          }),
          listSymbols: async () => [{ ticker: "UNDECLARED" }],
        }),
      },
    });

    expect(feed.timeframeConfigForSymbol("UNDECLARED")).toMatchObject({
      supportedTimeframes: ["1D"],
      defaultTimeframe: "1D",
    });
  });

  it("cancels a request while its symbol index is still resolving", async () => {
    const deferred: { release?: (symbols: SymbolDescriptor[]) => void } = {};
    const listSymbols = vi.fn(() => new Promise<SymbolDescriptor[]>((resolve) => {
      deferred.release = resolve;
    }));
    const feed = new MarketDataFeed({
      providers: { slow: fixtureProvider({ listSymbols }) },
    });

    const pending = feed.loadBars({
      symbol: "SLOW",
      timeframe: "1m",
      firstDataRequest: true,
      requestId: 3,
    });
    await vi.waitFor(() => expect(listSymbols).toHaveBeenCalled());
    feed.cancelBars(3);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    deferred.release?.([{ ticker: "SLOW" }]);
  });

  it("stops provider live subscriptions on feed destroy", () => {
    const cleanup = vi.fn();
    const provider = fixtureProvider({
      subscribe: vi.fn(() => cleanup),
    });
    const feed = new MarketDataFeed({ providers: { fixture: provider } });
    feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar: vi.fn(),
    });

    feed.destroy();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("propagates an unsupported provider subscription", () => {
    const feed = new MarketDataFeed({
      providers: {
        fixture: fixtureProvider({
          subscribe: () => {
            throw new ProviderError("not streamable", { code: "unsupported" });
          },
        }),
      },
    });

    expect(() => feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar: vi.fn(),
    })).toThrowError(expect.objectContaining({ code: "unsupported" }));
  });

  it("stops old live subscriptions when a provider is replaced", () => {
    const firstCleanup = vi.fn();
    const feed = new MarketDataFeed({
      providers: {
        fixture: fixtureProvider({ subscribe: vi.fn(() => firstCleanup) }),
      },
    });
    feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar: vi.fn(),
    });
    feed.registerProvider("fixture", fixtureProvider());

    expect(firstCleanup).toHaveBeenCalledTimes(1);
  });

  it("stops live subscriptions when a provider is unregistered", () => {
    const cleanup = vi.fn();
    const feed = new MarketDataFeed({
      providers: {
        fixture: fixtureProvider({ subscribe: vi.fn(() => cleanup) }),
      },
    });
    feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar: vi.fn(),
    });
    feed.unregisterProvider("fixture");
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not re-emit unchanged polled bars", async () => {
    const getBars = vi.fn(async () => [bar(1, 10), bar(2, 20)]);
    const feed = new MarketDataFeed({
      pollIntervalMs: 5,
      providers: {
        fixture: fixtureProvider({
          getBars,
          subscribe: undefined,
        }),
      },
    });
    const onBar = vi.fn();
    const unsubscribe = feed.subscribeBars({
      symbol: "FIXTURE:ABC",
      timeframe: "1m",
      onBar,
    });

    await vi.waitFor(() => expect(onBar).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(onBar).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
})
