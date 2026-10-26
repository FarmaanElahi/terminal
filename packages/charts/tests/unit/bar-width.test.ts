import { describe, expect, it } from "vitest";

import {
  BAR_WIDTH_RATIO,
  MAX_BAR_WIDTH,
  alignedCandlestickWidth,
  alignedWickWidth,
  barSlotWidth,
  candlePixels,
  deviceBarPixels,
  deviceCandlePixels,
  deviceSlotPixels,
  fullBarSlotWidth,
  gappedBarSlotWidth,
} from "../../src/render/bar-width.js";

describe("shared bar-slot width", () => {
  it("keeps candle bodies and column studies on the same width contract", () => {
    expect(barSlotWidth(10)).toBeCloseTo(10 * BAR_WIDTH_RATIO);
    expect(barSlotWidth(10, 1)).toBeCloseTo(10 * BAR_WIDTH_RATIO);
    expect(barSlotWidth(10)).toBe(barSlotWidth(10, 1));
  });

  it("caps very wide spacing and never collapses below one pixel", () => {
    expect(barSlotWidth(100)).toBe(MAX_BAR_WIDTH);
    expect(barSlotWidth(0.1)).toBe(1);
    expect(barSlotWidth(0)).toBe(1);
    expect(barSlotWidth(Number.NaN)).toBe(1);
  });

  it("applies an explicit multiplier consistently", () => {
    expect(barSlotWidth(5, 2)).toBeCloseTo(5 * BAR_WIDTH_RATIO * 2);
    expect(barSlotWidth(10, 0)).toBeCloseTo(10 * BAR_WIDTH_RATIO);
    expect(barSlotWidth(10, Number.POSITIVE_INFINITY)).toBeCloseTo(10 * BAR_WIDTH_RATIO);
  });

  it("keeps the full-slot helper available for explicit full-bleed studies", () => {
    expect(fullBarSlotWidth(8)).toBe(8);
    expect(fullBarSlotWidth(8.4)).toBe(8.4);
    expect(fullBarSlotWidth(0.4)).toBe(1);
  });

  it("matches reference platform candle widths across spacing and DPR", () => {
    const expected: Record<number, [number, number, number]> = {
      4: [3, 3, 6],
      6: [5, 7, 10],
      8: [5, 9, 12],
      12: [9, 13, 18],
      20: [15, 23, 32],
      40: [31, 47, 64],
    };
    for (const [spacing, widths] of Object.entries(expected)) {
      const slot = Number(spacing);
      for (let dprIndex = 0; dprIndex < 3; dprIndex += 1) {
        const dpr = [1, 1.5, 2][dprIndex]!;
        expect(alignedCandlestickWidth(slot, dpr)).toBe(widths[dprIndex]);
        const geometry = deviceCandlePixels(50.3, slot, dpr);
        expect(geometry.bodyWidth * dpr).toBeCloseTo(widths[dprIndex]!, 8);
      }
    }
    expect(alignedWickWidth(40, 31, 1)).toBe(1);
    expect(alignedWickWidth(60, 47, 1)).toBe(3);
    expect(alignedWickWidth(60, 96, 2)).toBe(6);
    expect(alignedWickWidth(200, 159, 1)).toBe(5);
  });

  it("gives candle bodies and wicks one shared integer pixel center", () => {
    for (let spacing = 2; spacing <= 42; spacing += 0.25) {
      for (let x = -20; x <= 120; x += 0.1) {
        const geometry = candlePixels(x, spacing);
        expect(geometry.bodyWidth % 2).toBe(1);
        expect(geometry.left).toBeCloseTo(geometry.center - geometry.bodyWidth / 2, 8);
        expect(geometry.left + geometry.bodyWidth / 2).toBeCloseTo(geometry.center, 8);
      }
    }
  });

  it("matches reference platform bar and slot geometry", () => {
    expect(deviceBarPixels(50, 8, 1)).toMatchObject({ left: 50, width: 1, tick: 2 });
    expect(deviceBarPixels(50, 20, 1)).toMatchObject({ left: 48, width: 5, tick: 8 });
    expect(deviceBarPixels(50, 8, 2)).toMatchObject({ left: 49, width: 2, tick: 3 });
    expect(deviceSlotPixels(50, 8, 1, 1, 1)).toMatchObject({ left: 47, width: 7 });
    expect(deviceSlotPixels(50, 8, 2, 1, 2)).toMatchObject({ left: 46.5, width: 7 });
    expect(deviceSlotPixels(50, 8, 1, 0.9)).toMatchObject({ width: 7 });
    expect(deviceSlotPixels(50, 8, 1, 1)).toMatchObject({ width: 8 });
  });

  it("maps body and wick to the same integer device-pixel center", () => {
    for (const hpr of [1, 1.5, 2, 3]) {
      for (let spacing = 2; spacing <= 42; spacing += 1) {
        for (let x = -20; x <= 120; x += 0.5) {
          const geometry = deviceCandlePixels(x, spacing, hpr);
          const bodyDeviceWidth = geometry.bodyWidth * hpr;
          const wickDeviceWidth = geometry.wickWidth * hpr;
          expect(Math.abs(bodyDeviceWidth - Math.round(bodyDeviceWidth))).toBeLessThan(1e-8);
          expect(Math.abs(wickDeviceWidth - Math.round(wickDeviceWidth))).toBeLessThan(1e-8);
          expect(geometry.left + geometry.bodyWidth / 2).toBeCloseTo(
            geometry.wickLeft + geometry.wickWidth / 2,
            8,
          );
        }
      }
    }
  });

  it("keeps a fixed pixel gap for near-full volume columns", () => {
    expect(gappedBarSlotWidth(8, 1)).toBe(7);
    expect(gappedBarSlotWidth(8.4, 1)).toBeCloseTo(7.4);
    expect(gappedBarSlotWidth(42, 1)).toBe(41);
    expect(gappedBarSlotWidth(1, 1)).toBe(1);
    expect(gappedBarSlotWidth(8, 0)).toBe(8);
  });
});
