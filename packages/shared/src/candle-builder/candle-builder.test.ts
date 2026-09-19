import { describe, expect, it, vi } from "vitest";

import { CandleBuilder } from "./candle-builder.js";

describe("CandleBuilder", () => {
  // 09:15 IST on 2024-03-01 is 03:45 UTC = 1709264700000 ms
  const T_0915_IST = Date.UTC(2024, 2, 1, 3, 45, 0); // 09:15 IST
  const T_0917_IST = T_0915_IST + 2 * 60_000; // 09:17 IST
  const T_0920_IST = T_0915_IST + 5 * 60_000; // 09:20 IST

  it("calculates session-anchored bucket boundaries for 5m resolution (09:15 IST)", () => {
    const builder = new CandleBuilder({
      resolution: "5",
      sessionOpenMinute: 555, // 09:15
      timezoneOffsetMinutes: 330, // IST (+5:30)
    });

    // 09:17 IST falls into the 09:15 bucket
    expect(builder.getBucketStart(T_0917_IST)).toBe(T_0915_IST);

    // 09:20 IST starts a new 5m bucket (09:20-09:25)
    expect(builder.getBucketStart(T_0920_IST)).toBe(T_0920_IST);
  });

  it("calculates session-anchored bucket boundaries for 15m resolution (09:15 IST)", () => {
    const builder = new CandleBuilder({
      resolution: "15",
      sessionOpenMinute: 555,
      timezoneOffsetMinutes: 330,
    });

    const T_0928_IST = T_0915_IST + 13 * 60_000; // 09:28 IST
    const T_0930_IST = T_0915_IST + 15 * 60_000; // 09:30 IST

    expect(builder.getBucketStart(T_0928_IST)).toBe(T_0915_IST);
    expect(builder.getBucketStart(T_0930_IST)).toBe(T_0930_IST);
  });

  it("anchors daily bars to 00:00:00 UTC", () => {
    const builder = new CandleBuilder({ resolution: "1D" });
    const ts = Date.UTC(2024, 2, 1, 14, 30, 0); // 2024-03-01 14:30 UTC
    const expected = Date.UTC(2024, 2, 1, 0, 0, 0);

    expect(builder.getBucketStart(ts)).toBe(expected);
  });

  it("updates forming candle in-place on multiple ticks in same bucket", () => {
    const onBarUpdate = vi.fn();
    const onBarClose = vi.fn();

    const builder = new CandleBuilder({
      resolution: "5",
      onBarUpdate,
      onBarClose,
    });

    // Tick 1 (09:15:10)
    const r1 = builder.addTick({
      timestamp: T_0915_IST + 10_000,
      price: 100,
      volume: 10,
    });

    expect(r1.closed).toBeUndefined();
    expect(r1.update).toEqual({
      time: T_0915_IST,
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 10,
    });
    expect(onBarUpdate).toHaveBeenCalledTimes(1);
    expect(onBarClose).not.toHaveBeenCalled();

    // Tick 2 (09:16:00) with higher high
    const r2 = builder.addTick({
      timestamp: T_0915_IST + 60_000,
      price: 105,
      volume: 15,
    });

    expect(r2.update).toEqual({
      time: T_0915_IST,
      open: 100,
      high: 105,
      low: 100,
      close: 105,
      volume: 25,
    });
    expect(onBarUpdate).toHaveBeenCalledTimes(2);

    // Tick 3 (09:17:00) with lower low and pullback
    const r3 = builder.addTick({
      timestamp: T_0915_IST + 120_000,
      price: 98,
      volume: 5,
    });

    expect(r3.update).toEqual({
      time: T_0915_IST,
      open: 100,
      high: 105,
      low: 98,
      close: 98,
      volume: 30,
    });
  });

  it("finalizes previous candle and opens new candle on bucket boundary crossing", () => {
    const onBarUpdate = vi.fn();
    const onBarClose = vi.fn();

    const builder = new CandleBuilder({
      resolution: "5",
      onBarUpdate,
      onBarClose,
    });

    // Bucket 1: 09:15
    builder.addTick({ timestamp: T_0915_IST, price: 100, volume: 10 });
    builder.addTick({ timestamp: T_0917_IST, price: 105, volume: 20 });

    // Bucket 2: 09:20
    const rRollover = builder.addTick({
      timestamp: T_0920_IST,
      price: 104,
      volume: 8,
    });

    // Previous candle finalized and closed
    expect(onBarClose).toHaveBeenCalledTimes(1);
    expect(onBarClose).toHaveBeenCalledWith({
      time: T_0915_IST,
      open: 100,
      high: 105,
      low: 100,
      close: 105,
      volume: 30,
    });
    expect(rRollover.closed).toEqual({
      time: T_0915_IST,
      open: 100,
      high: 105,
      low: 100,
      close: 105,
      volume: 30,
    });

    // New candle opened
    expect(rRollover.update).toEqual({
      time: T_0920_IST,
      open: 104,
      high: 104,
      low: 104,
      close: 104,
      volume: 8,
    });
  });

  it("seeds from historical bar and updates it seamlessly", () => {
    const builder = new CandleBuilder({ resolution: "5" });

    builder.seed([
      {
        time: T_0915_IST,
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 50,
      },
    ]);

    const r = builder.addTick({
      timestamp: T_0917_IST,
      price: 106,
      volume: 15,
    });

    expect(r.update).toEqual({
      time: T_0915_IST,
      open: 100,
      high: 106,
      low: 99,
      close: 106,
      volume: 65,
    });
  });

  it("disposes cleanly and ceases tick processing", () => {
    const onBarUpdate = vi.fn();
    const onBarClose = vi.fn();

    const builder = new CandleBuilder({
      resolution: "5",
      onBarUpdate,
      onBarClose,
    });

    builder.addTick({ timestamp: T_0915_IST, price: 100 });
    expect(builder.getActiveCandle()).not.toBeNull();

    builder.dispose();
    expect(builder.getActiveCandle()).toBeNull();

    // Adding tick after dispose should be a no-op
    const r = builder.addTick({ timestamp: T_0917_IST, price: 105 });
    expect(r).toEqual({});
    expect(onBarUpdate).toHaveBeenCalledTimes(1); // Only the pre-dispose call
    expect(onBarClose).not.toHaveBeenCalled();
  });
});
