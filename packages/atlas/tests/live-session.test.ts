import { describe, expect, it, vi } from "vitest";

import { LiveSession } from "../src/core/engine/LiveSession.js";
import type { BarPage, MarketDataFeed, MarketDataRequest } from "../src/core/ports/MarketDataFeed.js";
import type { Bar } from "../src/core/types.js";

class FakeLiveFeed implements MarketDataFeed {
  readonly subscriptions: Array<{
    request: MarketDataRequest;
    onBar: (bar: Bar) => void;
    active: boolean;
  }> = [];

  async loadBars(): Promise<BarPage> {
    return { bars: [] };
  }

  subscribe(request: MarketDataRequest, onBar: (bar: Bar) => void): () => void {
    const entry = { request, onBar, active: true };
    this.subscriptions.push(entry);
    return () => {
      entry.active = false;
    };
  }

  emit(bar: Bar): void {
    for (const subscription of this.subscriptions) {
      if (subscription.active) subscription.onBar(bar);
    }
  }
}

const BAR: Bar = { t: 1, o: 10, h: 12, l: 9, c: 11, v: 5 };

describe("LiveSession", () => {
  it("subscribes, forwards bars, and stops", () => {
    const feed = new FakeLiveFeed();
    const onBar = vi.fn();
    const session = new LiveSession(
      feed,
      { symbol: "BTCUSDT", timeframe: "1m" },
      onBar,
    );

    session.start();
    expect(session.active).toBe(true);
    expect(feed.subscriptions[0]?.request).toEqual({
      symbol: "BTCUSDT",
      timeframe: "1m",
    });

    feed.emit(BAR);
    expect(onBar).toHaveBeenCalledWith(BAR);

    session.stop();
    expect(session.active).toBe(false);
    feed.emit(BAR);
    expect(onBar).toHaveBeenCalledTimes(1);
  });

  it("restarts on a request update while active", () => {
    const feed = new FakeLiveFeed();
    const session = new LiveSession(
      feed,
      { symbol: "BTCUSDT", timeframe: "1m" },
      () => undefined,
    );

    session.start();
    session.update({ symbol: "ETHUSDT", timeframe: "5m" });
    expect(session.active).toBe(true);
    expect(feed.subscriptions).toHaveLength(2);
    expect(feed.subscriptions[1]?.request).toEqual({
      symbol: "ETHUSDT",
      timeframe: "5m",
    });
    session.stop();
  });
});
