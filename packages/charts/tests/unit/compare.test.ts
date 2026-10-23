import { describe, expect, it } from "vitest";

import { buildCompareOverlay, compareValueAt, normalizeCompare } from "../../src/core/compare.js";
import type { Bar } from "../../src/core/types.js";

const bars = (values: number[]): Bar[] =>
  values.map((value, index) => ({
    t: 1000 + index * 1000,
    o: value,
    h: value,
    l: value,
    c: value,
    v: 1,
  }));

describe("compare series", () => {
  it("normalizes to percent, price, and difference", () => {
    const source = bars([100, 110, 90]);
    expect(normalizeCompare(source, 0, "percent").map((point) => point.value)).toEqual([0, 10, -10]);
    expect(normalizeCompare(source, 1, "percent").map((point) => point.value)).toEqual([
      -9.090909090909092,
      0,
      -18.181818181818183,
    ]);
    expect(normalizeCompare(source, 0, "price").map((point) => point.value)).toEqual([100, 110, 90]);
    expect(normalizeCompare(source, 0, "difference").map((point) => point.value)).toEqual([0, 10, -10]);
  });

  it("aligns by timestamp and maps into the primary price domain", () => {
    const primary = bars([50, 55, 60]);
    const comparison = bars([100, 120, 90]);
    const overlay = buildCompareOverlay(primary, { id: "spy", symbol: "SPY", bars: comparison }, 0);
    expect(overlay.points).toHaveLength(3);
    expect(overlay.points[0]?.value).toBe(50);
    expect(overlay.points[1]?.value).toBeCloseTo(60);
    expect(overlay.points[2]?.value).toBeCloseTo(45);
    expect(overlay.points[0]?.value != null ? compareValueAt(overlay, 1000) : null).toBe(50);
    expect(compareValueAt(overlay, 9999)).toBeNull();
  });

  it("leaves missing comparison timestamps null", () => {
    const primary = bars([50, 55, 60]);
    const comparison = bars([100, 120, 90]).slice(0, 2);
    const overlay = buildCompareOverlay(primary, { id: "spy", symbol: "SPY", bars: comparison }, 0);
    expect(overlay.points.map((point) => point.value)).toEqual([50, 60, null]);
  });
});
