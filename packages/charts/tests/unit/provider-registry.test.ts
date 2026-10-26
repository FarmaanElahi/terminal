import { describe, expect, it, vi } from "vitest";

import type { Bar } from "../../src/core/types.js";
import type {
  MarketDataProvider,
  ProviderBarRange,
  SymbolDescriptor,
} from "../../src/core/provider.js";
import {
  ProviderRegistry,
  parseProviderSymbol,
} from "../../src/core/provider-registry.js";

const EMPTY_BARS: Bar[] = [];

function provider(overrides: Partial<MarketDataProvider> = {}): MarketDataProvider {
  return {
    getBars: vi.fn(async (_ticker: string, _timeframe, _range: ProviderBarRange) => EMPTY_BARS),
    ...overrides,
  };
}

function indexedProvider(
  symbols: readonly SymbolDescriptor[],
  overrides: Partial<MarketDataProvider> = {},
): MarketDataProvider {
  return provider({
    listSymbols: vi.fn(async () => symbols),
    ...overrides,
  });
}

describe("provider registry", () => {
  it("parses explicit and bare provider symbols without consuming ticker colons", () => {
    expect(parseProviderSymbol("BINANCE:BTCUSDT")).toEqual({
      prefix: "BINANCE",
      ticker: "BTCUSDT",
    });
    expect(parseProviderSymbol("BTCUSDT")).toEqual({
      prefix: null,
      ticker: "BTCUSDT",
    });
    expect(parseProviderSymbol("BINANCE:ABC:DEF")).toEqual({
      prefix: "BINANCE",
      ticker: "ABC:DEF",
    });
  });

  it("routes an explicit provider that has no symbol index", async () => {
    const registry = new ProviderRegistry().register("binance", provider());

    const resolved = await registry.resolveAsync("BINANCE:BTCUSDT");

    expect(resolved).toEqual({ provider: "binance", ticker: "BTCUSDT" });
    expect(registry.summaries()[0]?.indexState).toBe("unsupported");
  });

  it("builds the complete symbol index eagerly on registration", async () => {
    const listSymbols = vi.fn(async () => [{ ticker: "BTCUSDT" }]);
    const registry = new ProviderRegistry().register("binance", provider({ listSymbols }));

    expect(listSymbols).toHaveBeenCalledTimes(1);
    expect(registry.summaries()[0]?.indexState).toBe("loading");
    await registry.ready();
    expect(registry.summaries()[0]).toMatchObject({
      indexState: "ready",
      symbolCount: 1,
    });
  });

  it("builds the index lazily for bare symbols and uses descriptor spelling", async () => {
    const listSymbols = vi.fn(async () => [
      { ticker: "BTCUSDT", description: "Bitcoin / TetherUS" },
    ]);
    const registry = new ProviderRegistry().register("binance", provider({ listSymbols }));

    expect(registry.resolve("btcusdt")).toBeNull();
    await expect(registry.resolveAsync("btcusdt")).resolves.toEqual({
      provider: "binance",
      ticker: "BTCUSDT",
      descriptor: { ticker: "BTCUSDT", description: "Bitcoin / TetherUS" },
    });
    expect(listSymbols).toHaveBeenCalledTimes(1);
    expect(registry.summaries()[0]).toMatchObject({
      registeredName: "binance",
      indexState: "ready",
      symbolCount: 1,
    });
  });

  it("routes listing prefixes strictly through descriptor data", async () => {
    const registry = new ProviderRegistry().register("equities", indexedProvider([
      { ticker: "AAPL", prefix: "NASDAQ" },
      { ticker: "IBM", prefix: "NYSE" },
    ]));

    await expect(registry.resolveAsync("nasdaq:aapl")).resolves.toMatchObject({
      provider: "equities",
      ticker: "AAPL",
    });
    await expect(registry.resolveAsync("NYSE:AAPL")).resolves.toBeNull();
  });

  it("uses registration order for bare symbols and honors a default provider", async () => {
    const first = indexedProvider([{ ticker: "SHARED" }]);
    const second = indexedProvider([{ ticker: "SHARED" }]);
    const registry = new ProviderRegistry()
      .register("first", first)
      .register("second", second);

    await expect(registry.resolveAsync("SHARED")).resolves.toMatchObject({
      provider: "first",
    });
    await expect(registry.resolveAsync("SHARED", { defaultProvider: "second" })).resolves.toMatchObject({
      provider: "second",
    });
  });

  it("resolves group roots to their default member", async () => {
    const registry = new ProviderRegistry().register("futures", indexedProvider([
      { ticker: "ES", group: "ES" },
      { ticker: "ES1!", group: "ES" },
      { ticker: "ES2!", group: "ES", default: true },
    ]));

    await expect(registry.resolveAsync("ES")).resolves.toMatchObject({
      provider: "futures",
      ticker: "ES2!",
    });
    await expect(registry.resolveAsync("FUTURES:ES")).resolves.toMatchObject({
      provider: "futures",
      ticker: "ES2!",
    });
  });

  it("aggregates symbols with their owning provider", async () => {
    const registry = new ProviderRegistry()
      .register("a", indexedProvider([{ ticker: "ONE" }]))
      .register("b", indexedProvider([{ ticker: "TWO" }]));

    await expect(registry.symbols()).resolves.toEqual([
      { ticker: "ONE", provider: "a" },
      { ticker: "TWO", provider: "b" },
    ]);
  });

  it("replaces a provider without changing its position and removes it cleanly", async () => {
    const original = indexedProvider([{ ticker: "ONE" }]);
    const replacement = indexedProvider([{ ticker: "TWO" }]);
    const registry = new ProviderRegistry()
      .register("a", original)
      .register("b", indexedProvider([{ ticker: "THREE" }]))
      .register("a", replacement);

    expect(registry.names()).toEqual(["a", "b"]);
    await registry.ready();
    expect(registry.symbolsSync("a")).toEqual([{ ticker: "TWO", provider: "a" }]);
    expect(registry.unregister("a")).toBe(true);
    expect(registry.has("a")).toBe(false);
    expect(registry.unregister("a")).toBe(false);
  });

  it("keeps explicit routing available when enumeration fails and leniently routes a sole provider", async () => {
    const registry = new ProviderRegistry().register("broken", provider({
      listSymbols: vi.fn(async () => {
        throw new Error("venue unavailable");
      }),
    }));

    await expect(registry.resolveAsync("BROKEN:BTCUSDT")).resolves.toMatchObject({
      provider: "broken",
      ticker: "BTCUSDT",
    });
    await registry.ready();
    expect(registry.summaries()[0]).toMatchObject({
      indexState: "error",
      indexError: "venue unavailable",
    });
    expect(registry.resolve("BTCUSDT")).toBeNull();
    expect(registry.resolve("BTCUSDT", { lenient: true })).toEqual({
      provider: "broken",
      ticker: "BTCUSDT",
    });
  });

  it("notifies listeners after registration and index settlement", async () => {
    const registry = new ProviderRegistry();
    const listener = vi.fn();
    registry.onChange(listener);
    registry.register("a", indexedProvider([{ ticker: "ONE" }]));
    await registry.ready();
    expect(listener).toHaveBeenCalled();
  });

  it("retries a failed index on the next attempt", async () => {
    const listSymbols = vi.fn()
      .mockRejectedValueOnce(new Error("temporary outage"))
      .mockResolvedValueOnce([{ ticker: "RECOVERED" }]);
    const registry = new ProviderRegistry().register("recovering", provider({ listSymbols }));

    await registry.ready();
    expect(registry.summaries()[0]).toMatchObject({
      indexState: "error",
      indexError: "temporary outage",
    });

    await registry.ready();
    expect(registry.summaries()[0]).toMatchObject({
      indexState: "ready",
      symbolCount: 1,
    });
    expect(registry.summaries()[0]?.indexError).toBeUndefined();
    expect(registry.symbolsSync("recovering")).toEqual([
      { ticker: "RECOVERED", provider: "recovering" },
    ]);
    expect(listSymbols).toHaveBeenCalledTimes(2);
  });

  it("skips malformed symbol descriptors instead of failing the index", async () => {
    const registry = new ProviderRegistry().register("malformed", provider({
      listSymbols: async () => [
        null as unknown as SymbolDescriptor,
        { ticker: "GOOD" },
        { ticker: "   " },
        { ticker: "GOOD" },
      ],
    }));

    await registry.ready();

    expect(registry.symbolsSync("malformed")).toEqual([
      { ticker: "GOOD", provider: "malformed" },
    ]);
    expect(registry.summaries()[0]?.indexState).toBe("ready");
  });

  it("turns a non-array symbol enumeration into a retryable index error", async () => {
    const listSymbols = vi.fn()
      .mockResolvedValueOnce({ ticker: "NOT-AN-ARRAY" } as unknown as SymbolDescriptor[])
      .mockResolvedValueOnce([{ ticker: "GOOD" }]);
    const registry = new ProviderRegistry().register("bad-shape", provider({ listSymbols }));

    await registry.ready();
    expect(registry.summaries()[0]).toMatchObject({ indexState: "error" });
    await registry.ready();
    expect(registry.symbolsSync("bad-shape")).toEqual([
      { ticker: "GOOD", provider: "bad-shape" },
    ]);
  });

  it("canonicalizes listing-prefix routes from the matched descriptor", async () => {
    const registry = new ProviderRegistry().register("equities", indexedProvider([
      { ticker: "FOO", prefix: "NASDAQ" },
      { ticker: "FOO", prefix: "NYSE" },
    ]));

    const resolved = await registry.resolveAsync("NYSE:FOO");
    expect(resolved).not.toBeNull();
    if (!resolved) throw new Error("missing route");
    expect(registry.canonicalSymbol(resolved)).toBe("NYSE:FOO");
    expect(registry.displayPrefix(resolved)).toBe("NYSE");
  });

  it("annotates indexed symbols with provider-owned icon URLs", async () => {
    const registry = new ProviderRegistry().register("icons", provider({
      listSymbols: async () => [{ ticker: "BTCUSDT", baseCurrency: "BTC" }],
      resolveSymbolIcon: (symbol) => `https://icons.test/${symbol.baseCurrency}.png`,
    }));

    await expect(registry.symbols()).resolves.toEqual([
      {
        ticker: "BTCUSDT",
        baseCurrency: "BTC",
        provider: "icons",
        iconUrl: "https://icons.test/BTC.png",
      },
    ]);
  });
});
