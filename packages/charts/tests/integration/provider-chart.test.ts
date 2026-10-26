import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import { MarketDataFeed } from "../../src/core/market-data-feed.js";
import type { MarketDataProvider } from "../../src/core/provider.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function provider(symbols: readonly string[]): MarketDataProvider {
  return {
    info: () => ({
      name: "fixture",
      supportedTimeframes: ["1D"],
      defaultTimeframe: "1D",
      capabilities: { enumerate: true, stream: true, symbolInfo: true },
    }),
    listSymbols: async () => symbols.map((ticker) => ({ ticker })),
    getBars: async () => bars,
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("provider → feed → chart integration", () => {
  it("loads a bare symbol through feed routing without chart provider knowledge", async () => {
    const feed = new MarketDataFeed({
      providers: { fixture: provider(["TEST"]) },
    });
    const chart = new AtlasChart(createHost(), {
      feed,
      symbol: "TEST",
      timeframe: "1D",
    });

    await chart.whenReady();

    expect(chart.getBars()).toHaveLength(bars.length);
    expect(chart.getState().status.symbol).toBe("TEST");
    expect(feed.providers()[0]?.indexState).toBe("ready");
    chart.destroy();
  });

  it("delivers live provider bars through the feed into the chart", async () => {
    let emit: (bar: Bar) => void = () => {};
    const unsubscribe = vi.fn();
    const liveProvider: MarketDataProvider = {
      ...provider(["TEST"]),
      subscribe: (_ticker, _timeframe, onBar) => {
        emit = onBar;
        return unsubscribe;
      },
    };
    const feed = new MarketDataFeed({
      providers: { fixture: liveProvider },
    });
    const chart = new AtlasChart(createHost(), {
      feed,
      symbol: "FIXTURE:TEST",
      timeframe: "1D",
    });
    await chart.whenReady();

    const forming = {
      ...bars[bars.length - 1]!,
      c: 999,
      h: 1_000,
    };
    emit(forming);
    expect(chart.getBars().at(-1)?.c).toBe(999);

    chart.destroy();
    expect(unsubscribe).toHaveBeenCalled();
  });
});
