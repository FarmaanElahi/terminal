import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_BITMAP_BUDGET,
  BoundCanvas,
  budgetDeviceSize,
  renderingInfo,
  snapDeviceSize,
} from "../../src/render/bound-canvas.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

let dom: ReturnType<typeof installFakeDom>;

beforeEach(() => {
  dom = installFakeDom();
});

function bound(): BoundCanvas {
  return new BoundCanvas(createHost(), { className: "atlas-canvas--test" });
}

describe("exact DPR canvas binding", () => {
  it("derives integer backings and exact ratios at 1, 1.25, 2 and 3", () => {
    const canvas = bound();
    const cases = [
      { dpr: 1, cssW: 970, cssH: 891, w: 970, h: 891 },
      { dpr: 1.25, cssW: 970, cssH: 892, w: 1213, h: 1115 },
      { dpr: 2, cssW: 970, cssH: 891, w: 1940, h: 1782 },
      { dpr: 3, cssW: 970, cssH: 892, w: 2910, h: 2676 },
    ];
    for (const testCase of cases) {
      dom.window.devicePixelRatio = testCase.dpr;
      canvas.resize(testCase.cssW, testCase.cssH);
      expect(canvas.bitmapWidth).toBe(testCase.w);
      expect(canvas.bitmapHeight).toBe(testCase.h);
      expect(canvas.hpr).toBeCloseTo(testCase.w / testCase.cssW, 12);
      expect(canvas.vpr).toBeCloseTo(testCase.h / testCase.cssH, 12);
      expect(canvas.canvas.width).toBe(testCase.w);
      expect(canvas.canvas.height).toBe(testCase.h);
      expect(canvas.canvas.style.width).toBe(`${testCase.cssW}px`);
      expect(canvas.canvas.style.height).toBe(`${testCase.cssH}px`);
      expect(canvas.degraded).toBe(false);
    }
  });

  it("uses edge-snapped fallback math", () => {
    expect(snapDeviceSize(0, 0, 970, 892, 1.25)).toEqual({ width: 1213, height: 1115 });
    expect(snapDeviceSize(10, 20, 100, 50, 1.25)).toEqual({ width: 125, height: 63 });
  });

  it("does not reassign the backing store when nothing changed", () => {
    dom.window.devicePixelRatio = 2;
    const canvas = bound();
    expect(canvas.resize(800, 600)).toBe(true);
    const width = canvas.canvas.width;
    const height = canvas.canvas.height;
    expect(canvas.resize(800, 600)).toBe(false);
    expect(canvas.canvas.width).toBe(width);
    expect(canvas.canvas.height).toBe(height);
  });

  it("clamps a large device box to the 64 Mi px budget with one uniform ratio", () => {
    const info = renderingInfo(3840, 2160, 3840 * 3, 2160 * 3);
    expect(info.bitmapWidth * info.bitmapHeight).toBeLessThanOrEqual(DEFAULT_BITMAP_BUDGET.maxArea);
    expect(info.degraded).toBe(true);
    expect(info.hpr).toBeGreaterThan(2);
    expect(info.hpr).toBeLessThan(3);
    expect(info.hpr).toBeCloseTo(info.vpr, 2);

    const sized = budgetDeviceSize(3840 * 3, 2160 * 3);
    expect(sized.width * sized.height).toBeLessThanOrEqual(DEFAULT_BITMAP_BUDGET.maxArea);
    expect(sized.degraded).toBe(true);
  });

  it("keeps 4K@2x and 5K@2x inside the default budget without clamping", () => {
    for (const [width, height] of [[3840, 2160], [5120, 2880]] as const) {
      const info = renderingInfo(width, height, width * 2, height * 2);
      expect(info.degraded).toBe(false);
      expect(info.bitmapWidth).toBe(width * 2);
      expect(info.bitmapHeight).toBe(height * 2);
      expect(info.bitmapWidth * info.bitmapHeight).toBeLessThanOrEqual(DEFAULT_BITMAP_BUDGET.maxArea);
    }
  });

  it("never forces a bitmap smaller than the CSS box", () => {
    const info = renderingInfo(100, 100, 1, 1);
    expect(info.bitmapWidth).toBeGreaterThanOrEqual(100);
    expect(info.bitmapHeight).toBeGreaterThanOrEqual(100);
  });
});
