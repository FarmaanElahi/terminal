import { describe, expect, it } from "vitest";
import { CandleBuilder, parseTimeframeToMs } from "../candle-builder.js";
import type { UpstreamTick } from "../providers/types.js";

describe("parseTimeframeToMs", () => {
  it("parses minute timeframes", () => {
    expect(parseTimeframeToMs("1")).toBe(60_000);
    expect(parseTimeframeToMs("1m")).toBe(60_000);
    expect(parseTimeframeToMs("5")).toBe(300_000);
    expect(parseTimeframeToMs("5m")).toBe(300_000);
    expect(parseTimeframeToMs("15m")).toBe(900_000);
  });

  it("parses hour timeframes", () => {
    expect(parseTimeframeToMs("1h")).toBe(3_600_000);
    expect(parseTimeframeToMs("60")).toBe(3_600_000);
    expect(parseTimeframeToMs("4h")).toBe(14_400_000);
  });

  it("parses day, week, month timeframes", () => {
    expect(parseTimeframeToMs("1D")).toBe(86_400_000);
    expect(parseTimeframeToMs("D")).toBe(86_400_000);
    expect(parseTimeframeToMs("1W")).toBe(604_800_000);
    expect(parseTimeframeToMs("1M")).toBe(30 * 86_400_000);
  });
});

describe("CandleBuilder", () => {
  it("initializes a forming candle on first tick", () => {
    const builder = new CandleBuilder();
    const tick: UpstreamTick = {
      symbol: "NSE:RELIANCE",
      price: 2500,
      time: 1710000000000,
      volume: 10,
    };

    const bar = builder.processTick("NSE:RELIANCE", "5m", tick);
    const intervalMs = 300_000;
    const expectedOpenTime = Math.floor(1710000000000 / intervalMs) * intervalMs;

    expect(bar.time).toBe(expectedOpenTime);
    expect(bar.open).toBe(2500);
    expect(bar.high).toBe(2500);
    expect(bar.low).toBe(2500);
    expect(bar.close).toBe(2500);
    expect(bar.volume).toBe(10);
  });

  it("updates high, low, close, and volume within the same bar interval", () => {
    const builder = new CandleBuilder();
    const baseTime = 1710000000000; // multiple of 300_000

    builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2500,
      time: baseTime + 1000,
      volume: 10,
    });

    builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2520,
      time: baseTime + 2000,
      volume: 15,
    });

    builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2490,
      time: baseTime + 3000,
      volume: 5,
    });

    const bar = builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2515,
      time: baseTime + 4000,
      volume: 20,
    });

    expect(bar.open).toBe(2500);
    expect(bar.high).toBe(2520);
    expect(bar.low).toBe(2490);
    expect(bar.close).toBe(2515);
    expect(bar.volume).toBe(50);
  });

  it("rolls over to a new candle when tick crosses timeframe boundary", () => {
    const builder = new CandleBuilder();
    const baseTime = 1710000000000;
    const intervalMs = 300_000;

    builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2500,
      time: baseTime + 1000,
      volume: 10,
    });

    // Tick in next 5m interval
    const newBar = builder.processTick("NSE:RELIANCE", "5m", {
      symbol: "NSE:RELIANCE",
      price: 2530,
      time: baseTime + intervalMs + 500,
      volume: 25,
    });

    expect(newBar.time).toBe(baseTime + intervalMs);
    expect(newBar.open).toBe(2530);
    expect(newBar.high).toBe(2530);
    expect(newBar.low).toBe(2530);
    expect(newBar.close).toBe(2530);
    expect(newBar.volume).toBe(25);
  });

  it("seeds the last known bar and mutates it with new ticks", () => {
    const builder = new CandleBuilder();
    const baseTime = 1710000000000;

    builder.seedLastBar("NSE:RELIANCE", "1m", {
      time: baseTime,
      open: 2500,
      high: 2510,
      low: 2495,
      close: 2505,
      volume: 100,
    });

    const bar = builder.processTick("NSE:RELIANCE", "1m", {
      symbol: "NSE:RELIANCE",
      price: 2515, // new high
      time: baseTime + 10_000,
      volume: 20,
    });

    expect(bar.time).toBe(baseTime);
    expect(bar.open).toBe(2500);
    expect(bar.high).toBe(2515); // updated
    expect(bar.close).toBe(2515); // updated
    expect(bar.volume).toBe(120); // accumulated
  });
});
