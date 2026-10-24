import { describe, expect, it } from "vitest";

import {
  BarRangeCache,
  DataStore,
  FeedRequestManager,
  MockFeed,
  SESSION_INFO,
  SYMBOLS,
  SYMBOL_INFO,
  generateDailyBars,
  nextStreamingBar,
  normalizeBars,
  resampleBars,
} from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";

function bar(t: number, c: number, patch: Partial<Bar> = {}): Bar {
  return {
    t,
    o: c,
    h: c + 1,
    l: c - 1,
    c,
    v: 1,
    ...patch,
  };
}

describe("data", () => {
  it("generates bars satisfying OHLC invariants", () => {
    const bars = generateDailyBars("NVDA", 200);
    expect(bars.length).toBe(200);
    for (const item of bars) {
      expect(item.h).toBeGreaterThanOrEqual(Math.max(item.o, item.c));
      expect(item.l).toBeLessThanOrEqual(Math.min(item.o, item.c));
      expect(item.h).toBeGreaterThan(0);
      expect(item.l).toBeGreaterThan(0);
      expect(item.v).toBeGreaterThan(0);
    }
    for (let i = 1; i < bars.length; i += 1) {
      const current = bars[i];
      const previous = bars[i - 1];
      if (!current || !previous) throw new Error("missing bar");
      expect(current.t).toBeGreaterThan(previous.t);
    }
  });

  it("generates deterministic, distinct series for configured symbols", () => {
    expect(SYMBOLS.length).toBeGreaterThanOrEqual(4);
    const a = generateDailyBars("NVDA", 20);
    const b = generateDailyBars("NVDA", 20);
    const c = generateDailyBars("AAPL", 20);
    expect(a).toEqual(b);
    expect(a.map((item) => item.c)).not.toEqual(c.map((item) => item.c));
  });

  it("aggregates OHLCV for weekly resampling", () => {
    const bars: Bar[] = [
      bar(Date.UTC(2024, 0, 1), 105, { o: 100, h: 110, l: 99, v: 10 }),
      bar(Date.UTC(2024, 0, 2), 102, { o: 105, h: 108, l: 101, v: 20 }),
      bar(Date.UTC(2024, 0, 3), 114, { o: 102, h: 115, l: 100, v: 30 }),
      bar(Date.UTC(2024, 0, 8), 118, { o: 114, h: 120, l: 113, v: 40 }),
    ];
    const weekly = resampleBars(bars, "1W");
    expect(weekly.length).toBe(2);
    expect(weekly[0]).toEqual({
      t: bars[0]?.t,
      o: 100,
      h: 115,
      l: 99,
      c: 114,
      v: 60,
    });
    expect(weekly[1]?.o).toBe(114);
    expect(weekly[1]?.c).toBe(118);
    expect(weekly[1]?.v).toBe(40);
  });

  it("groups monthly resampling by calendar month", () => {
    const bars: Bar[] = [
      bar(Date.UTC(2024, 0, 5), 11, { o: 10, h: 12, l: 9, v: 1 }),
      bar(Date.UTC(2024, 0, 25), 13, { o: 11, h: 14, l: 10, v: 2 }),
      bar(Date.UTC(2024, 1, 1), 14, { o: 13, h: 15, l: 12, v: 3 }),
    ];
    const monthly = resampleBars(bars, "1M");
    expect(monthly.length).toBe(2);
    expect(monthly[0]?.h).toBe(14);
    expect(monthly[0]?.l).toBe(9);
    expect(monthly[0]?.v).toBe(3);
    expect(monthly[1]?.o).toBe(13);
  });

  it("passes daily resampling through", () => {
    const bars = generateDailyBars("MSFT", 10);
    expect(resampleBars(bars, "1D")).toEqual(bars);
  });

  it("enforces its bar cap and supports prepend", () => {
    const store = new DataStore({ maxBars: 5 });
    store.setBars(Array.from({ length: 8 }, (_, i) => bar(i, i)));
    expect(store.length).toBe(5);
    expect(store.at(0)?.t).toBe(3);

    const roomy = new DataStore({ maxBars: 20 });
    roomy.setBars(Array.from({ length: 8 }, (_, i) => bar(100 + i, i)));
    const added = roomy.prepend([bar(1, 1), bar(2, 2), bar(3, 3)]);
    expect(added).toBe(3);
    expect(roomy.at(0)?.t).toBe(1);
    expect(roomy.length).toBe(11);
  });

  it("finds exact and nearest timestamps", () => {
    const store = new DataStore();
    store.setBars([bar(100, 1), bar(200, 2), bar(300, 3)]);
    expect(store.indexForTime(200)).toBe(1);
    expect(store.indexForTime(120)).toBe(0);
    expect(store.indexForTime(280)).toBe(2);
    expect(store.indexForTime(999)).toBe(2);
    expect(store.indexForTime(0)).toBe(0);
    expect(store.last()?.c).toBe(3);
  });

  it("merges a last-bar patch without changing the identity of earlier bars", () => {
    const store = new DataStore();
    store.setBars([bar(1, 10, { v: 1 }), bar(2, 20, { v: 2 })]);
    const first = store.at(0);
    store.updateLast({ c: 25, v: 3 });
    expect(store.at(0)).toBe(first);
    expect(store.last()).toEqual(bar(2, 20, { o: 20, h: 21, l: 19, c: 25, v: 3 }));
  });

  it("normalizes, sorts, dedupes, and repairs OHLC envelopes", () => {
    const normalized = normalizeBars([
      { t: 3, o: 10, h: 9, l: 12, c: 11, v: -4 },
      { t: 1, o: 5, h: 6, l: 4, c: 5, v: 10 },
      { t: 3, o: 20, h: 19, l: 22, c: 21, v: Number.NaN },
      { t: Number.NaN, o: 1, h: 1, l: 1, c: 1, v: 1 },
    ]);
    expect(normalized.map((item) => item.t)).toEqual([1, 3]);
    expect(normalized[1]).toEqual({ t: 3, o: 20, h: 21, l: 20, c: 21, v: 0 });
  });

  it("generates and resamples a 50k fixture deterministically", () => {
    const bars = generateDailyBars("NVDA", 50_000);
    expect(bars).toHaveLength(50_000);
    expect(bars[0]?.t).toBeLessThan(bars[49_999]?.t ?? 0);
    const feed = new MockFeed({ count: 50_000, delay: 0 });
    expect(feed.snapshot("NVDA", "1D")).toBe(feed.snapshot("NVDA", "1D"));
    expect(feed.snapshot("NVDA", "1W").length).toBeLessThan(50_000);
    expect(feed.snapshot("NVDA", "1M").length).toBeLessThan(feed.snapshot("NVDA", "1W").length);
  });

  it("bounds the range cache and keeps recently used entries", () => {
    const cache = new BarRangeCache<number>({ maxEntries: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.size).toBe(2);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it("coalesces concurrent requests with the same key", async () => {
    const manager = new FeedRequestManager<number>();
    let calls = 0;
    const load = async (): Promise<number> => {
      calls += 1;
      await Promise.resolve();
      return 7;
    };
    const first = manager.run("NVDA|1D|0-100", load);
    const second = manager.run("NVDA|1D|0-100", load);
    expect(first).toBe(second);
    await expect(first).resolves.toBe(7);
    expect(calls).toBe(1);
    expect(manager.size).toBe(0);
    await manager.run("NVDA|1D|0-100", load);
    expect(calls).toBe(2);
  });

  it("appends and upserts streaming bars without duplicating timestamps", () => {
    const store = new DataStore({ maxBars: 3 });
    store.setBars([bar(1, 10), bar(2, 20)]);
    const revision = store.revision;
    store.append(bar(3, 30));
    store.append(bar(4, 40));
    expect(store.length).toBe(3);
    expect(store.first()?.t).toBe(2);
    store.upsertLast(bar(4, 45));
    expect(store.last()?.c).toBe(45);
    expect(store.revision).toBeGreaterThan(revision);
    store.upsertLast(bar(5, 50));
    expect(store.last()?.t).toBe(5);
    expect(store.upsertLast(bar(1, 1)));
    expect(store.last()?.t).toBe(5);
  });

  it("produces finite streaming ticks and symbol/session metadata", () => {
    const previous = bar(1_000, 100, { v: 1000 });
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const next = nextStreamingBar(previous, random);
    expect(next.t).toBeGreaterThan(previous.t);
    expect(next.h).toBeGreaterThanOrEqual(Math.max(next.o, next.c));
    expect(next.l).toBeLessThanOrEqual(Math.min(next.o, next.c));
    expect(next.v).toBeGreaterThan(0);
    expect(SYMBOL_INFO.NVDA?.exchange).toBe("NASDAQ");
    expect(SESSION_INFO.weekdays).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("feed v1 and merge contracts", () => {
  it("returns explicit merge results and bumps revision only on effective changes", () => {
    const store = new DataStore();
    store.setBars([bar(1, 10), bar(2, 20)]);
    const revision = store.revision;

    expect(store.mergeBar(bar(1, 99))).toBe("rejected-older");
    expect(store.revision).toBe(revision);

    expect(store.mergeBar(bar(2, 25))).toBe("replaced");
    expect(store.revision).toBe(revision + 1);

    expect(store.mergeBar(bar(3, 30))).toBe("appended");
    expect(store.revision).toBe(revision + 2);

    expect(store.mergeBar({ ...bar(4, 40), h: 1, l: 2 })).toBe("invalid");
    expect(store.revision).toBe(revision + 2);

    expect(store.updateLast({ c: 31 })).toBe(true);
    expect(store.revision).toBe(revision + 3);
    expect(store.updateLast({ c: 31 })).toBe(false);
    expect(store.revision).toBe(revision + 3);
  });

  it("serves loadBars and resolveSymbol from the deterministic feed", async () => {
    const feed = new MockFeed({ delay: 0 });
    const symbol = feed.resolveSymbol("NVDA");
    expect(symbol.symbol).toBe("NVDA");
    expect(symbol.session?.timezone).toBe("America/New_York");
    expect(symbol.supportedTimeframes?.length).toBeGreaterThan(0);

    const page = await feed.loadBars({
      symbol: "NVDA",
      timeframe: "1D",
      firstDataRequest: true,
      requestId: 7,
      countBack: 100,
    });
    expect(page.requestId).toBe(7);
    expect(page.bars.length).toBeGreaterThan(100);
    expect(page.bars[0]?.t).toBeLessThan(page.bars[1]?.t ?? 0);
  });

  it("honours an already-aborted loadBars request", async () => {
    const feed = new MockFeed({ delay: 0 });
    const controller = new AbortController();
    controller.abort();
    await expect(
      feed.loadBars({
        symbol: "NVDA",
        timeframe: "1D",
        firstDataRequest: true,
        requestId: 8,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
