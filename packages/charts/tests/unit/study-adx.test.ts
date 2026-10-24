import { describe, expect, it } from "vitest";

import { generateDailyBars } from "../../src/core/data.js";
import { adx } from "../../src/core/study-math.js";
import type { Bar } from "../../src/core/types.js";

function flatBars(count: number, high: number, low: number, close: number): Bar[] {
  return Array.from({ length: count }, (_, index) => ({
    t: index + 1,
    o: close,
    h: high,
    l: low,
    c: close,
    v: 100,
  }));
}

describe("ADX Wilder seed and smoothing", () => {
  it("emits the first ADX at index 27 as the mean of the first 14 DX values", () => {
    const bars = generateDailyBars("NVDA", 120);
    const result = adx(bars, 14);
    expect(result.adx.slice(0, 27).every((value) => value == null)).toBe(true);
    expect(result.adx[27]).not.toBeNull();

    const dx: number[] = [];
    for (let index = 14; index <= 27; index += 1) {
      const plus = result.plusDi[index];
      const minus = result.minusDi[index];
      expect(plus).not.toBeNull();
      expect(minus).not.toBeNull();
      if (plus == null || minus == null) return;
      const sum = plus + minus;
      expect(sum).toBeGreaterThan(0);
      dx.push((Math.abs(plus - minus) / sum) * 100);
    }
    const seed = dx.reduce((total, value) => total + value, 0) / dx.length;
    expect(result.adx[27]).toBeCloseTo(seed, 8);

    const nextPlus = result.plusDi[28] ?? 0;
    const nextMinus = result.minusDi[28] ?? 0;
    const nextDx = (Math.abs(nextPlus - nextMinus) / (nextPlus + nextMinus)) * 100;
    expect(result.adx[28]).toBeCloseTo(((result.adx[27] ?? 0) * 13 + nextDx) / 14, 8);
  });

  it("returns null ADX for a flat series with zero true range", () => {
    const result = adx(flatBars(60, 10, 10, 10), 14);
    expect(result.plusDi.every((value) => value == null)).toBe(true);
    expect(result.minusDi.every((value) => value == null)).toBe(true);
    expect(result.adx.every((value) => value == null)).toBe(true);
  });

  it("returns null ADX when directional movement sums to zero despite a non-zero range", () => {
    const result = adx(flatBars(60, 11, 9, 10), 14);
    expect(result.plusDi[14]).toBe(0);
    expect(result.minusDi[14]).toBe(0);
    expect(result.adx.every((value) => value == null)).toBe(true);
  });
});
