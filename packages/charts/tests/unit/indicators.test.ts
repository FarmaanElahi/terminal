import { describe, expect, it } from "vitest";

import { bollinger, ema, rsi, sma, stdev } from "../../src/core/indicators.js";

const closeTo = (actual: number | null | undefined, expected: number, epsilon = 1e-9): void => {
  if (actual == null) throw new Error("expected a number, received null");
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
};

describe("indicators", () => {
  it("leaves SMA warm-up nulls and averages the window", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    expect(sma([1, 2], 3)).toEqual([null, null]);
    expect(sma([1, 2, 3], 1)).toEqual([1, 2, 3]);
  });

  it("resets SMA across a null gap", () => {
    expect(sma([1, 2, 3, null, 4, 5, 6], 3)).toEqual([null, null, 2, null, null, null, 5]);
  });

  it("seeds EMA with the SMA and applies the smoothing constant", () => {
    const out = ema([1, 2, 3, 4, 5], 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    closeTo(out[2], 2);
    closeTo(out[3], 3);
    closeTo(out[4], 4);
  });

  it("handles flat and descending EMA series", () => {
    expect(ema([5, 5, 5], 2)).toEqual([null, 5, 5]);
    const down = ema([5, 4, 3, 2], 2);
    closeTo(down[1], 4.5);
    closeTo(down[2], 3.5);
    closeTo(down[3], 2.5);
  });

  it("returns RSI 100 for a monotonic rise and 0 for a monotonic fall", () => {
    const rising = Array.from({ length: 20 }, (_, i) => 100 + i);
    const falling = Array.from({ length: 20 }, (_, i) => 100 - i);
    const up = rsi(rising, 14);
    const down = rsi(falling, 14);
    expect(up[13]).toBeNull();
    expect(up[14]).toBe(100);
    expect(down[14]).toBe(0);
  });

  it("returns RSI 50 for a flat series", () => {
    const flat = Array.from({ length: 20 }, (_, i) => 50 + i * 0);
    const out = rsi(flat, 14);
    expect(out[14]).toBe(50);
  });

  it("keeps the Bollinger middle as SMA with symmetric, positive bands", () => {
    const values = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i / 3) * 5);
    const bb = bollinger(values, 20, 2);
    const mid = sma(values, 20);
    expect(bb.middle).toEqual(mid);
    for (let i = 19; i < values.length; i += 1) {
      const upper = bb.upper[i];
      const middle = bb.middle[i];
      const lower = bb.lower[i];
      const deviation = bb.deviation[i];
      if (upper == null || middle == null || lower == null || deviation == null) {
        throw new Error("expected fully warmed bands");
      }
      closeTo(upper - middle, middle - lower);
      expect(upper).toBeGreaterThan(lower);
      expect(deviation).toBeGreaterThanOrEqual(0);
    }
  });

  it("returns null stdev before warm-up and matches a hand-computed window", () => {
    const out = stdev([1, 2, 3], 3);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    closeTo(out[2], Math.sqrt(2 / 3));
  });

  it("keeps the pure math helpers aligned for generic study definitions", () => {
    const values = Array.from({ length: 80 }, (_, i) => 100 + i * 0.5);
    expect(rsi(values, 14)).toHaveLength(values.length);
    expect(bollinger(values, 20, 2).upper).toHaveLength(values.length);
    expect(sma(values, 20)[19]).toBe(100 + (0 + 19) * 0.25);
    expect(sma(values, 20)[18]).toBeNull();
  });
});
