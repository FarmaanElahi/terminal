import { describe, expect, it } from "vitest";

import { BarStore } from "../src/data/feed/BarStore.js";
import { CachingDataFeed } from "../src/data/feed/CachingDataFeed.js";
import type { MarketDataFeed, MarketDataRequest } from "../src/core/ports/MarketDataFeed.js";
import type { Bar } from "../src/core/types.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
];

class CountingFeed implements MarketDataFeed {
  calls = 0;
  async loadBars(request: MarketDataRequest) {
    this.calls += 1;
    return { bars: BARS, requestId: request.requestId };
  }
}

describe("CachingDataFeed", () => {
  it("serves an identical history request from the store", async () => {
    const inner = new CountingFeed();
    const feed = new CachingDataFeed(inner, new BarStore());
    const request: MarketDataRequest = { symbol: "fake:BTCUSDT", timeframe: "1h" };

    await feed.loadBars(request);
    await feed.loadBars(request);

    expect(inner.calls).toBe(1);
  });
});
