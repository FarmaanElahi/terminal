import { describe, expect, it } from "vitest";

import { MultiProviderFeed } from "../src/data/feed/MultiProviderFeed.js";
import type { Bar } from "../src/core/types.js";
import { FakeProvider } from "./helpers/fake-provider.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
];

describe("MultiProviderFeed", () => {
  it("routes provider-qualified symbols and returns the provider bars", async () => {
    const feed = new MultiProviderFeed();
    feed.registerProvider("fake", new FakeProvider(BARS));

    const page = await feed.loadBars({ symbol: "fake:BTCUSDT", timeframe: "1h" });

    expect(page.bars).toBe(BARS);
  });

  it("returns no bars when no provider is registered", async () => {
    const feed = new MultiProviderFeed();
    const page = await feed.loadBars({ symbol: "BTCUSDT", timeframe: "1h" });
    expect(page.bars).toEqual([]);
  });
});
