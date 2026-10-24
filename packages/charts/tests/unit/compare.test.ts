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

const ohlcBars = (rows: [number, number, number, number][]): Bar[] =>
  rows.map(([o, h, l, c], index) => ({
    t: 1000 + index * 1000,
    o,
    h,
    l,
    c,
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
    expect(overlay.renderType).toBe("line");
    expect(overlay.baseline).toBe(50);
    expect(overlay.bars[1]?.open).toBeCloseTo(60);
    expect(overlay.bars[1]?.high).toBeCloseTo(60);
    expect(overlay.bars[1]?.low).toBeCloseTo(60);
    expect(overlay.bars[1]?.close).toBeCloseTo(60);
  });

  it("honors compare render types and preserves OHLC alignment", () => {
    const primary = bars([50, 55, 60]);
    const comparison = bars([100, 120, 90]);
    const overlay = buildCompareOverlay(
      primary,
      { id: "spy", symbol: "SPY", bars: comparison, renderType: "candle" },
      0,
    );
    expect(overlay.renderType).toBe("candle");
    expect(overlay.bars).toHaveLength(3);
    expect(overlay.bars[2]?.close).toBeCloseTo(45);
    expect(overlay.points[2]?.value).toBeCloseTo(45);

    const rawPrice = buildCompareOverlay(
      primary,
      { id: "spy", symbol: "SPY", bars: comparison, normalization: "price", renderType: "columns" },
      0,
    );
    expect(rawPrice.baseline).toBe(100);
    expect(rawPrice.points.map((point) => point.value)).toEqual([100, 120, 90]);

    const detailed = buildCompareOverlay(
      primary,
      {
        id: "spy",
        symbol: "SPY",
        bars: ohlcBars([[100, 130, 90, 120], [120, 140, 80, 90]]),
        normalization: "difference",
        renderType: "ohlc",
      },
      0,
    );
    expect(detailed.bars[0]).toMatchObject({ open: 30, high: 60, low: 20, close: 50 });
    expect(detailed.bars[1]).toMatchObject({ open: 50, high: 70, low: 10, close: 20 });
  });

  it("leaves missing comparison timestamps null", () => {
    const primary = bars([50, 55, 60]);
    const comparison = bars([100, 120, 90]).slice(0, 2);
    const overlay = buildCompareOverlay(primary, { id: "spy", symbol: "SPY", bars: comparison }, 0);
    expect(overlay.points.map((point) => point.value)).toEqual([50, 60, null]);
  });
  it("keeps independent-scale compare values in their target domain", () => {
    const primary = bars([50, 55, 60]);
    const comparison = bars([100, 120, 90]);
    const price = buildCompareOverlay(
      primary,
      { id: "spy", symbol: "SPY", bars: comparison, normalization: "price", scaleId: "scale-2" },
      0,
    );
    expect(price.scaleId).toBe("scale-2");
    expect(price.points.map((point) => point.value)).toEqual([100, 120, 90]);
    expect(price.baseline).toBe(100);

    const percent = buildCompareOverlay(
      primary,
      { id: "spy", symbol: "SPY", bars: comparison, normalization: "percent", scaleId: "scale-2" },
      0,
    );
    expect(percent.points.map((point) => point.value)).toEqual([0, 20, -10]);
    expect(percent.baseline).toBe(0);
  });

});
