import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QuoteData } from "../../../lib/protocol.js";
import {
  applyQuoteSnapshot,
  applyQuotesSnapshot,
  getSymbolVersion,
  getView,
  subscribeToCache,
} from "./bars-cache.js";

describe("bars-cache quote ingestion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
  });

  it("initializes a 1D bar when no prior bars exist", () => {
    const symbol = "NSE:TEST_INIT";
    const quote: QuoteData = {
      lp: 1000,
      open_price: 990,
      high_price: 1010,
      low_price: 985,
      volume: 50000,
      lp_time: 1710000000,
    };

    const verBefore = getSymbolVersion(symbol);
    applyQuoteSnapshot(symbol, quote);

    const view = getView(symbol, "1D");
    expect(view).not.toBeNull();
    expect(view!.length).toBe(1);
    expect(view!.open[0]).toBe(990);
    expect(view!.high[0]).toBe(1010);
    expect(view!.low[0]).toBe(985);
    expect(view!.close[0]).toBe(1000);
    expect(view!.volume[0]).toBe(50000);
    expect(getSymbolVersion(symbol)).toBeGreaterThan(verBefore);
  });

  it("updates today's 1D bar in-place on subsequent ticks", () => {
    const symbol = "NSE:TEST_UPDATE";
    const tick1: QuoteData = {
      lp: 1000,
      open_price: 990,
      high_price: 1005,
      low_price: 985,
      volume: 10000,
      lp_time: 1710000000,
    };

    applyQuoteSnapshot(symbol, tick1);

    // New tick on same day with higher high and higher close
    const tick2: QuoteData = {
      lp: 1020,
      high_price: 1025,
      low_price: 985,
      volume: 15000,
      lp_time: 1710000010,
    };

    applyQuoteSnapshot(symbol, tick2);

    const view = getView(symbol, "1D");
    expect(view!.length).toBe(1);
    expect(view!.high[0]).toBe(1025);
    expect(view!.close[0]).toBe(1020);
    expect(view!.volume[0]).toBe(15000);
  });

  it("appends a new daily bar when date rolls over to next session", () => {
    const symbol = "NSE:TEST_ROLLOVER";
    // Day 1
    const day1: QuoteData = {
      lp: 1000,
      lp_time: 1710000000, // 2024-03-09
    };
    applyQuoteSnapshot(symbol, day1);
    expect(getView(symbol, "1D")!.length).toBe(1);

    // Day 2 (e.g. 2 days later)
    const day2: QuoteData = {
      lp: 1050,
      lp_time: 1710000000 + 86400 * 2,
    };
    applyQuoteSnapshot(symbol, day2);

    const view = getView(symbol, "1D");
    expect(view!.length).toBe(2);
    expect(view!.close[0]).toBe(1000);
    expect(view!.close[1]).toBe(1050);
  });

  it("processes quotes batch in applyQuotesSnapshot and coalesces notifications", () => {
    const sym1 = "NSE:BATCH_1";
    const sym2 = "NSE:BATCH_2";

    const listener = vi.fn();
    const unsub = subscribeToCache(listener);

    const batch = new Map<string, QuoteData>([
      [sym1, { lp: 500, lp_time: 1710000000 }],
      [sym2, { lp: 750, lp_time: 1710000000 }],
    ]);

    applyQuotesSnapshot(batch);

    // Both symbols have views
    expect(getView(sym1, "1D")!.close[0]).toBe(500);
    expect(getView(sym2, "1D")!.close[0]).toBe(750);

    // Flush timers to trigger coalesced notify
    vi.runAllTimers();

    // Listener was called exactly once for the batch
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
  });
});
