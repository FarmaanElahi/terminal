import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart, AtlasChartError } from "../../src/chart.js";
import { MarketDataFeed } from "../../src/core/market-data-feed.js";
import type { MarketDataProvider } from "../../src/core/provider.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 12 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function provider(): MarketDataProvider {
  return {
    info: () => ({
      name: "fixture",
      supportedTimeframes: ["1h"],
      defaultTimeframe: "1h",
      capabilities: { enumerate: false, stream: false, symbolInfo: true },
    }),
    getBars: async () => bars,
    getSymbolInfo: async (ticker) => ({
      ticker,
      description: "Fixture",
      exchange: "FIXTURE",
      currency: "USD",
      type: "crypto",
      timezone: "UTC",
      supportedTimeframes: ["1h"],
    }),
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("chart-owned data control", () => {
  it("creates an internal MarketDataFeed and loads after later provider registration", async () => {
    const chart = new AtlasChart(createHost(), {
      symbol: "FIXTURE:TEST",
      timeframe: "1h",
    });

    expect(chart.data.canRegisterProviders).toBe(true);
    expect(chart.data.ownsFeed).toBe(true);
    expect(chart.data.feed).toBeInstanceOf(MarketDataFeed);
    expect(chart.getState().readyState).toBe("loading");

    const fixture = provider();
    chart.data
      .registerProvider("fixture", fixture)
      .registerProvider("backup", provider());

    await chart.whenReady();

    expect(chart.getBars()).toHaveLength(bars.length);
    expect(chart.data.providers()).toHaveLength(2);
    expect(chart.data.hasProvider("fixture")).toBe(true);
    expect(chart.data.getProvider("fixture")).toBe(fixture);
    expect(await chart.data.symbols()).toEqual([]);
    expect(chart.data.resolveNow("FIXTURE:TEST")).toMatchObject({
      provider: "fixture",
      ticker: "TEST",
    });
    chart.destroy();
  });

  it("uses a supplied MarketDataFeed and still exposes registration", async () => {
    const feed = new MarketDataFeed();
    feed.registerProvider("fixture", provider());
    const chart = new AtlasChart(createHost(), {
      feed,
      symbol: "FIXTURE:TEST",
      timeframe: "1h",
    });

    expect(chart.data.canRegisterProviders).toBe(true);
    expect(chart.data.ownsFeed).toBe(false);
    await chart.whenReady();
    expect(chart.getBars()).toHaveLength(bars.length);
    chart.destroy();
  });

  it("keeps a plain custom ChartFeed authoritative and rejects provider registration", async () => {
    const chart = new AtlasChart(createHost(), {
      feed: {
        loadBars: async (request) => ({ bars, requestId: request.requestId }),
      },
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();

    expect(chart.data.canRegisterProviders).toBe(false);
    expect(chart.data.ownsFeed).toBe(false);
    expect(chart.data.providers()).toEqual([]);
    expect(chart.data.hasProvider("fixture")).toBe(false);
    expect(chart.data.getProvider("fixture")).toBeUndefined();
    expect(await chart.data.symbols()).toEqual([]);
    expect(await chart.data.resolve("NVDA")).toBeNull();
    expect(() => chart.data.registerProvider("fixture", provider())).toThrowError(
      AtlasChartError,
    );
    chart.destroy();
  });

  it("searches provider catalogs through the chart data surface", async () => {
    const fixture = provider();
    fixture.info = () => ({
      name: "fixture",
      supportedTimeframes: ["1h"],
      defaultTimeframe: "1h",
      capabilities: { enumerate: true, stream: false, symbolInfo: true },
    });
    fixture.listSymbols = async () => [
      { ticker: "RELIANCE", name: "Reliance Industries", type: "equity", exchange: "NSE" },
      { ticker: "RELIANCE FUT", name: "Reliance Industries", type: "future", exchange: "NSE" },
    ];
    const chart = new AtlasChart(createHost(), {
      symbol: "FIXTURE:TEST",
      timeframe: "1h",
    });
    chart.data.registerProvider("fixture", fixture);
    await chart.whenReady();

    const page = await chart.data.searchSymbols("reliance", { limit: 2 });
    expect(page.total).toBe(2);
    expect(page.results.map((result) => result.symbol.ticker)).toEqual(["RELIANCE", "RELIANCE FUT"]);
    expect(chart.data.searchSymbolsNow("fut", { limit: 1 })).toMatchObject({
      total: 1,
      results: [{ symbol: { ticker: "RELIANCE FUT" } }],
    });
    chart.destroy();
  });

  it("unregisters providers through the chart data surface", async () => {
    const chart = new AtlasChart(createHost(), {
      symbol: "FIXTURE:TEST",
      timeframe: "1h",
    });
    chart.data.registerProvider("fixture", provider());
    await chart.whenReady();

    expect(chart.data.unregisterProvider("fixture")).toBe(true);
    expect(chart.data.unregisterProvider("fixture")).toBe(false);
    expect(chart.data.hasProvider("fixture")).toBe(false);
    chart.destroy();
  });
});
