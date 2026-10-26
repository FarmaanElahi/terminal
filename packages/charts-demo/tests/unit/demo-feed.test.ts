import { afterEach, describe, expect, it, vi } from "vitest";
import { timeframeStepMs } from "@terminal/charts/core";
import { DemoFeed } from "../../live-feed.js";

describe("DemoFeed", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("updates the forming bar and periodically appends a new bar", () => {
    vi.useFakeTimers();
    const feed = new DemoFeed({ count: 12, delay: 0 });
    const seed = feed.barsFor("NVDA", "1D").at(-1);
    expect(seed).toBeTruthy();
    const received: Array<{ t: number; c: number }> = [];
    const unsubscribe = feed.subscribeBars({
      symbol: "NVDA",
      timeframe: "1D",
      onBar: (bar) => received.push({ t: bar.t, c: bar.c }),
    });

    vi.advanceTimersByTime(6_000);

    expect(received).toHaveLength(4);
    expect(received[0]?.t).toBe(seed?.t);
    expect(received[1]?.t).toBe(seed?.t);
    expect(received[2]?.t).toBe(seed?.t);
    expect(received[3]?.t).toBe((seed?.t ?? 0) + (timeframeStepMs("1D") ?? 0));
    expect(received[3]?.c).toBeGreaterThanOrEqual(0.01);

    unsubscribe();
    vi.advanceTimersByTime(3_000);
    expect(received).toHaveLength(4);
  });

  it("advances secondary symbol states without a subscription", () => {
    vi.useFakeTimers();
    const feed = new DemoFeed({ count: 12, delay: 0 });
    const nvda = feed.barsFor("NVDA", "1D");
    const spy = feed.barsFor("SPY", "1D");
    const spyLast = spy.at(-1);
    expect(nvda.length).toBe(12);
    expect(spy.length).toBe(12);

    vi.advanceTimersByTime(6_000);

    const refreshed = feed.barsFor("SPY", "1D");
    expect(refreshed).toBe(spy);
    expect(refreshed).toHaveLength(13);
    expect(refreshed.at(-1)?.t).toBe((spyLast?.t ?? 0) + (timeframeStepMs("1D") ?? 0));
  });
});
