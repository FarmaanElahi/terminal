import { describe, expect, it, vi } from "vitest";

import { ScriptDataBroker } from "../../src/core/script-data-broker.js";
import type { Bar } from "../../src/core/types.js";

const bars: Bar[] = [{ t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }];

describe("ScriptDataBroker", () => {
  it("deduplicates concurrent requests and caches results", async () => {
    let release!: (value: readonly Bar[]) => void;
    const loader = vi.fn(() => new Promise<readonly Bar[]>((next) => {
      release = next;
    }));
    const broker = new ScriptDataBroker(loader, { closedThrough: () => Infinity });
    const first = broker.load({ symbol: "SPY", timeframe: "1D", limit: 20, to: 10 });
    const second = broker.load({ symbol: "SPY", timeframe: "1D", limit: 20, to: 10 });
    expect(loader).toHaveBeenCalledTimes(1);
    release(bars);
    await expect(first).resolves.toEqual(bars);
    await expect(second).resolves.toEqual(bars);
    await expect(broker.load({ symbol: "SPY", timeframe: "1D", limit: 20, to: 10 })).resolves.toEqual(bars);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("refreshes live tail requests instead of reusing a stale snapshot", async () => {
    let snapshot: readonly Bar[] = [
      { t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
      { t: 2, o: 2, h: 3, l: 1.5, c: 2.5, v: 11 },
    ];
    const loader = vi.fn(async () => snapshot);
    const broker = new ScriptDataBroker(loader);
    const initial = await broker.load({ symbol: "SPY", timeframe: "1D" });
    expect(initial).toHaveLength(2);

    const firstTail = await broker.load({ symbol: "SPY", timeframe: "1D", from: 2 });
    expect(firstTail.map((bar) => bar.t)).toEqual([2]);
    expect(firstTail[0]?.c).toBe(2.5);

    snapshot = [
      { t: 1, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
      { t: 2, o: 2, h: 3, l: 1.5, c: 9, v: 12 },
      { t: 3, o: 9, h: 10, l: 8, c: 9.5, v: 13 },
    ];
    const refreshed = await broker.load({ symbol: "SPY", timeframe: "1D", from: 2 });
    expect(refreshed.map((bar) => [bar.t, bar.c])).toEqual([[2, 9], [3, 9.5]]);
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it("does not cache failures", async () => {
    const loader = vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(bars);
    const broker = new ScriptDataBroker(loader);
    await expect(broker.load({ symbol: "SPY", timeframe: "1D" })).rejects.toThrow("offline");
    await expect(broker.load({ symbol: "SPY", timeframe: "1D" })).resolves.toBe(bars);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("evicts old queries when the cache is full", async () => {
    const loader = vi.fn(async () => bars);
    const broker = new ScriptDataBroker(loader, { maxEntries: 1, closedThrough: () => Infinity });
    await broker.load({ symbol: "SPY", timeframe: "1D", to: 10 });
    await broker.load({ symbol: "QQQ", timeframe: "1D", to: 10 });
    await broker.load({ symbol: "SPY", timeframe: "1D", to: 10 });
    expect(loader).toHaveBeenCalledTimes(3);
  });
});
