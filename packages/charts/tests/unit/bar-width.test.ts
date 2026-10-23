import { describe, expect, it } from "vitest";

import { BAR_WIDTH_RATIO, MAX_BAR_WIDTH, barSlotWidth, fullBarSlotWidth, gappedBarSlotWidth } from "../../src/render/bar-width.js";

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

  it("keeps a fixed pixel gap for near-full volume columns", () => {
    expect(gappedBarSlotWidth(8, 1)).toBe(7);
    expect(gappedBarSlotWidth(8.4, 1)).toBeCloseTo(7.4);
    expect(gappedBarSlotWidth(42, 1)).toBe(41);
    expect(gappedBarSlotWidth(1, 1)).toBe(1);
    expect(gappedBarSlotWidth(8, 0)).toBe(8);
  });
});
