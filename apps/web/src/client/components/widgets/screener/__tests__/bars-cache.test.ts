import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyQuoteSnapshot,
  applyQuotesSnapshot,
  getSymbolVersion,
  getView,
  subscribeToCache,
  type QuoteData,
} from "../bars-cache.js";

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
    expect(view?.length).toBe(1);
    expect(view?.open[0]).toBe(990);
    expect(view?.high[0]).toBe(1010);
    expect(view?.low[0]).toBe(985);
    expect(view?.close[0]).toBe(1000);
    expect(view?.volume[0]).toBe(50000);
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

    const tick2: QuoteData = {
      lp: 1020,
      high_price: 1025,
      low_price: 985,
      volume: 15000,
      lp_time: 1710000010,
    };

    applyQuoteSnapshot(symbol, tick2);

    const view = getView(symbol, "1D");
    expect(view?.length).toBe(1);
    expect(view?.high[0]).toBe(1025);
    expect(view?.close[0]).toBe(1020);
    expect(view?.volume[0]).toBe(15000);
  });

  it("appends a new daily bar when date rolls over to next session", () => {
    const symbol = "NSE:TEST_ROLLOVER";
    const day1: QuoteData = {
      lp: 1000,
      lp_time: 1710000000,
    };
    applyQuoteSnapshot(symbol, day1);
    expect(getView(symbol, "1D")?.length).toBe(1);

    const day2: QuoteData = {
      lp: 1050,
      lp_time: 1710000000 + 86400 * 2,
    };
    applyQuoteSnapshot(symbol, day2);

    const view = getView(symbol, "1D");
    expect(view?.length).toBe(2);
    expect(view?.close[0]).toBe(1000);
    expect(view?.close[1]).toBe(1050);
  });

  it("batches cache notifications with applyQuotesSnapshot", () => {
    let notifyCount = 0;
    const unsub = subscribeToCache(() => {
      notifyCount++;
    });

    applyQuotesSnapshot("NSE:SYM_A", { lp: 100 });
    applyQuotesSnapshot("NSE:SYM_B", { lp: 200 });

    expect(notifyCount).toBe(0);

    vi.runAllTimers();
    expect(notifyCount).toBe(1);

    unsub();
  });
});
