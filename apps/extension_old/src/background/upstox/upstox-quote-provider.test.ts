import { describe, expect, it, vi } from "vitest";

import type { FeedUpdate } from "./feed-decoder.js";
import {
  feedUpdateToQuoteData,
  UpstoxQuoteProvider,
} from "./upstox-quote-provider.js";

class FakeFeed {
  private readonly listeners = new Set<(update: FeedUpdate) => void>();
  public subs: Array<{ keys: readonly string[]; mode: string; consumerId: string }> = [];
  public unsubs: Array<{ keys: readonly string[]; consumerId: string }> = [];

  addUpdateListener(listener: (update: FeedUpdate) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribe(keys: readonly string[], mode = "full", consumerId = "quotes"): void {
    this.subs.push({ keys, mode, consumerId });
  }

  unsubscribe(keys: readonly string[], consumerId = "quotes"): void {
    this.unsubs.push({ keys, consumerId });
  }

  emit(update: FeedUpdate): void {
    for (const listener of this.listeners) {
      listener(update);
    }
  }
}

describe("feedUpdateToQuoteData", () => {
  it("translates ltpc and ohlc into QuoteData with correct changes and rounding", () => {
    const update: FeedUpdate = {
      instrumentKey: "NSE_EQ|INE002A01018",
      ltpc: {
        ltp: 2850.5,
        ltt: 1710000000000,
        ltq: 1,
        cp: 2800.0,
      },
      vtt: 1500000,
      ohlc: [
        {
          interval: "1d",
          open: 2810.0,
          high: 2865.0,
          low: 2805.0,
          close: 2850.5,
          vol: 1500000,
          ts: 1710000000000,
        },
      ],
      depth: [],
    };

    const quote = feedUpdateToQuoteData(update);
    expect(quote.lp).toBe(2850.5);
    expect(quote.lp_time).toBe(1710000000);
    expect(quote.regular_close).toBe(2800.0);
    expect(quote.ch).toBe(50.5);
    expect(quote.chp).toBe(1.8);
    expect(quote.volume).toBe(1500000);
    expect(quote.open_price).toBe(2810.0);
    expect(quote.high_price).toBe(2865.0);
    expect(quote.low_price).toBe(2805.0);
  });
});

describe("UpstoxQuoteProvider", () => {
  it("routes Indian indices directly via index map", () => {
    const feed = new FakeFeed();
    const onQuote = vi.fn();
    const provider = new UpstoxQuoteProvider({
      feed: feed as any,
      onQuote,
    });

    expect(provider.canHandle("NSE:NIFTY")).toBe(true);
    expect(provider.resolveInstrumentKey("NSE:NIFTY")).toBe("NSE_INDEX|Nifty 50");

    const ok = provider.subscribe("NSE:NIFTY");
    expect(ok).toBe(true);
    expect(feed.subs).toEqual([
      { keys: ["NSE_INDEX|Nifty 50"], mode: "full", consumerId: "quotes" },
    ]);

    // Emit update and verify onQuote receives TV symbol
    feed.emit({
      instrumentKey: "NSE_INDEX|Nifty 50",
      ltpc: { ltp: 22500, cp: 22400, ltt: 1710000000000, ltq: 1 },
      depth: [],
      ohlc: [],
    });

    expect(onQuote).toHaveBeenCalledTimes(1);
    expect(onQuote).toHaveBeenCalledWith(
      "NSE:NIFTY",
      expect.objectContaining({ lp: 22500, regular_close: 22400 }),
    );
  });

  it("handles equity symbols via caller hints and maintains ref counts", () => {
    const feed = new FakeFeed();
    const onQuote = vi.fn();
    const provider = new UpstoxQuoteProvider({
      feed: feed as any,
      onQuote,
    });

    const hint = { isin: "INE002A01018" };
    expect(provider.canHandle("NSE:RELIANCE", hint)).toBe(true);

    // First subscriber
    expect(provider.subscribe("NSE:RELIANCE", hint)).toBe(true);
    expect(feed.subs).toHaveLength(1);
    expect(feed.subs[0]!.keys).toEqual(["NSE_EQ|INE002A01018"]);

    // Second subscriber for same symbol (e.g. two widgets)
    expect(provider.subscribe("NSE:RELIANCE")).toBe(true);
    expect(feed.subs).toHaveLength(1); // No duplicate upstream sub

    // First unsubscribe does not unsubscribe upstream
    provider.unsubscribe("NSE:RELIANCE");
    expect(feed.unsubs).toHaveLength(0);

    // Second unsubscribe cleans up upstream
    provider.unsubscribe("NSE:RELIANCE");
    expect(feed.unsubs).toEqual([
      { keys: ["NSE_EQ|INE002A01018"], consumerId: "quotes" },
    ]);
  });
});
