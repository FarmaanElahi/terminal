import { describe, expect, it } from "vitest";

import {
  alignedCandlestickWidth,
  alignedWickWidth,
  deviceCandlePixels,
} from "../src/render/native/core/bar-width.js";

describe("candle bar width", () => {
  it("matches reference candle widths across spacing and DPR", () => {
    const expected: Record<number, readonly [number, number, number]> = {
      4: [3, 3, 6],
      6: [5, 7, 10],
      8: [5, 9, 12],
      12: [9, 13, 18],
      20: [15, 23, 32],
      40: [31, 47, 64],
    };
    for (const [spacing, widths] of Object.entries(expected)) {
      const slot = Number(spacing);
      for (let index = 0; index < 3; index += 1) {
        const dpr = [1, 1.5, 2][index] ?? 1;
        expect(alignedCandlestickWidth(slot, dpr)).toBe(widths[index]);
        expect(deviceCandlePixels(50.3, slot, dpr).bodyWidth * dpr).toBeCloseTo(
          widths[index] ?? 0,
          8,
        );
      }
    }
    expect(alignedWickWidth(40, 31, 1)).toBe(1);
    expect(alignedWickWidth(60, 47, 1)).toBe(3);
    expect(alignedWickWidth(60, 96, 2)).toBe(6);
  });

  it("aligns the body and wick on one device-pixel center", () => {
    for (const dpr of [1, 1.5, 2, 3]) {
      for (let spacing = 2; spacing <= 42; spacing += 1) {
        for (let x = -20; x <= 120; x += 0.5) {
          const geometry = deviceCandlePixels(x, spacing, dpr);
          expect(geometry.left + geometry.bodyWidth / 2).toBeCloseTo(
            geometry.wickLeft + geometry.wickWidth / 2,
            8,
          );
        }
      }
    }
  });
});
