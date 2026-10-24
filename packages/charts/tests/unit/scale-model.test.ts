import { describe, expect, it } from "vitest";

import {
  decimalsForTickSize,
  DEFAULT_LOG_FORMULA,
  expandFlatLogicalRange,
  expandFlatPriceRange,
  finalizeScaleRange,
  fromIndexed100,
  fromLog,
  fromPercent,
  isValidBaseValue,
  logFormulaForBase,
  logicalToPrice,
  modeChangeEffect,
  normalizeScaleRange,
  parsePriceFormat,
  parseVariableMinTickSchedule,
  priceToLogical,
  resolveBaseValue,
  tickForPrice,
  toIndexed100,
  toLog,
  toPercent,
} from "../../src/core/scale-model.js";

const closeTo = (actual: number, expected: number, epsilon = 1e-12): void => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
};

const requireNumber = (value: number | null | undefined): number => {
  if (value === null || value === undefined) {
    throw new Error("expected a finite number, got null/undefined");
  }
  return value;
};

describe("scale-model transforms", () => {
  it("S01 round-trips normal prices", () => {
    for (const price of [-1234.56, -0.25, 0, 0.0001, 42, 98765.4321]) {
      expect(priceToLogical(price, "normal")).toBe(price);
      expect(logicalToPrice(price, "normal")).toBe(price);
    }
    expect(priceToLogical(Number.NaN, "normal")).toBeNull();
    expect(logicalToPrice(Number.POSITIVE_INFINITY, "normal")).toBeNull();
  });

  it("S02 gives equal logical and pixel deltas for equal log ratios", () => {
    const prices = [10, 20, 40, 80];
    const logical = prices.map((price) => requireNumber(priceToLogical(price, "log")));
    const first = requireNumber(logical[1]) - requireNumber(logical[0]);
    const second = requireNumber(logical[2]) - requireNumber(logical[1]);
    const third = requireNumber(logical[3]) - requireNumber(logical[2]);
    // The additive coordOffset makes equal ratios near-equal, not bit-exact.
    closeTo(first, second, 1e-5);
    closeTo(second, third, 1e-5);

    // A linear pixel map preserves those deltas.
    const y = logical.map((value) => 300 - 20 * value);
    closeTo(requireNumber(y[1]) - requireNumber(y[0]), requireNumber(y[2]) - requireNumber(y[1]), 1e-4);
    closeTo(requireNumber(y[2]) - requireNumber(y[1]), requireNumber(y[3]) - requireNumber(y[2]), 1e-4);

    // Absolute base-10 calibration: a natural-log implementation fails here.
    closeTo(requireNumber(toLog(100)), 6, 1e-6);
    closeTo(requireNumber(fromLog(6)), 100, 1e-3);
    closeTo(requireNumber(toLog(1e5)), 9, 1e-9);
    closeTo(requireNumber(toLog(1e5, logFormulaForBase(1e5))), 10, 1e-9);
    closeTo(requireNumber(priceToLogical(1e5, "log", 1e5)), 10, 1e-9);
    closeTo(requireNumber(priceToLogical(1e5, "log", 100)), 9, 1e-9);
  });

  it("S03 round-trips percent with a positive base", () => {
    const base = 100;
    closeTo(requireNumber(toPercent(100, base)), 0);
    closeTo(requireNumber(toPercent(120, base)), 20);
    closeTo(requireNumber(toPercent(200, base)), 100);
    closeTo(requireNumber(fromPercent(0, base)), 100);
    closeTo(requireNumber(fromPercent(20, base)), 120);
    closeTo(requireNumber(fromPercent(100, base)), 200);
    closeTo(requireNumber(priceToLogical(120, "percent", base)), 20);
    closeTo(requireNumber(logicalToPrice(20, "percent", base)), 120);
  });

  it("S04 round-trips percent with a negative base", () => {
    const base = -100;
    closeTo(requireNumber(toPercent(-100, base)), 0);
    closeTo(requireNumber(toPercent(-110, base)), -10);
    closeTo(requireNumber(toPercent(-50, base)), 50);
    closeTo(requireNumber(fromPercent(-10, base)), -110);
    closeTo(requireNumber(fromPercent(50, base)), -50);
    closeTo(requireNumber(priceToLogical(-110, "percent", base)), -10);
    closeTo(requireNumber(logicalToPrice(-10, "percent", base)), -110);
  });

  it("S05 round-trips indexed-to-100 with positive and negative bases", () => {
    // Base ±100 is the identity map; include non-identity bases so an
    // identity implementation cannot pass.
    closeTo(requireNumber(toIndexed100(75, 50)), 150);
    closeTo(requireNumber(toIndexed100(25, 50)), 50);
    closeTo(requireNumber(toIndexed100(100, 50)), 200);
    closeTo(requireNumber(toIndexed100(50, 50)), 100);
    closeTo(requireNumber(toIndexed100(-75, -50)), -150);
    closeTo(requireNumber(toIndexed100(-25, -50)), -50);
    closeTo(requireNumber(toIndexed100(-50, -50)), -100);
    closeTo(requireNumber(fromIndexed100(150, 50)), 75);
    closeTo(requireNumber(fromIndexed100(50, 50)), 25);
    closeTo(requireNumber(fromIndexed100(-150, -50)), -75);
    closeTo(requireNumber(fromIndexed100(-50, -50)), -25);
    closeTo(requireNumber(priceToLogical(75, "indexed100", 50)), 150);
    closeTo(requireNumber(logicalToPrice(150, "indexed100", 50)), 75);

    // Identity-base sanity checks.
    closeTo(requireNumber(toIndexed100(100, 100)), 100);
    closeTo(requireNumber(toIndexed100(110, 100)), 110);
    closeTo(requireNumber(toIndexed100(-100, -100)), -100);
    closeTo(requireNumber(toIndexed100(-110, -100)), -110);
    closeTo(requireNumber(fromIndexed100(100, 100)), 100);
    closeTo(requireNumber(fromIndexed100(110, 100)), 110);
    closeTo(requireNumber(fromIndexed100(-100, -100)), -100);
    closeTo(requireNumber(fromIndexed100(-110, -100)), -110);
  });

  it("S06 rejects zero, NaN, and infinite bases instead of substituting 1", () => {
    for (const base of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(isValidBaseValue(base)).toBe(false);
      expect(toPercent(100, base)).toBeNull();
      expect(fromPercent(10, base)).toBeNull();
      expect(toIndexed100(100, base)).toBeNull();
      expect(fromIndexed100(100, base)).toBeNull();
      expect(priceToLogical(100, "percent", base)).toBeNull();
      expect(priceToLogical(100, "indexed100", base)).toBeNull();
      expect(logicalToPrice(10, "percent", base)).toBeNull();
    }
    expect(isValidBaseValue(null)).toBe(false);
    expect(isValidBaseValue(-100)).toBe(true);
    expect(toPercent(-100, -100)).toBe(0);
  });

  it("S06 resolves the first valid base at or to the right of the first visible", () => {
    const values = [Number.NaN, 0, undefined, -125.5, 7];
    expect(resolveBaseValue(values, 0)).toBe(-125.5);
    expect(resolveBaseValue(values, 4)).toBe(7);
    expect(resolveBaseValue(values, 5)).toBeNull();
    expect(resolveBaseValue([0, Number.NaN, undefined], 0)).toBeNull();
    expect(resolveBaseValue([1, 2, 3], -10)).toBe(1);
  });

  it("S09 maps zero to 0 and preserves negative signs without a 1e-9 clamp", () => {
    expect(toLog(0)).toBe(0);
    expect(priceToLogical(0, "log")).toBe(0);
    const positive = requireNumber(toLog(100));
    const negative = requireNumber(toLog(-100));
    closeTo(negative, -positive);
    expect(negative).toBeLessThan(0);

    // Finite zero is a valid log input (autoscale inclusion is Step 2).
    expect(priceToLogical(0, "log")).not.toBeNull();
    expect(priceToLogical(Number.NaN, "log")).toBeNull();
    expect(priceToLogical(Number.POSITIVE_INFINITY, "log")).toBeNull();

    // No silent clamp to ln(1e-9): the transform is log10-based and exact at 0.
    expect(requireNumber(toLog(0))).not.toBeCloseTo(Math.log(1e-9));
  });

  it("S10 handles huge/tiny values and the explicit log cutoffs", () => {
    expect(toLog(1e-30)).toBe(0);
    expect(toLog(0)).toBe(0);
    expect(fromLog(1e-16)).toBe(0);

    // Pin both cutoff edges. The zero-offset formula removes the default
    // coordOffset's rounding, so a moved cutoff changes these assertions.
    const noOffset = { logicalOffset: 0, coordOffset: 0 };
    expect(toLog(1e-26, noOffset)).toBe(0);
    closeTo(requireNumber(toLog(1e-25, noOffset)), -25);
    expect(fromLog(9e-16)).toBe(0);
    expect(requireNumber(fromLog(1e-15))).toBeGreaterThan(0);

    const huge = requireNumber(toLog(1e305));
    expect(huge).toBe(309);
    const hugeBack = requireNumber(fromLog(huge));
    expect(Math.abs(hugeBack - 1e305) / 1e305).toBeLessThan(1e-12);

    expect(Number.isFinite(requireNumber(toLog(1e-6)))).toBe(true);
    expect(Number.isFinite(requireNumber(fromLog(1e305)))).toBe(true);

    const scaledFormula = logFormulaForBase(1e5);
    closeTo(scaledFormula.logicalOffset, 5);
    closeTo(scaledFormula.coordOffset, 1e-5);
    expect(logFormulaForBase(100)).toEqual(DEFAULT_LOG_FORMULA);
    expect(logFormulaForBase(-100)).toEqual(DEFAULT_LOG_FORMULA);
    expect(logFormulaForBase(null)).toEqual(DEFAULT_LOG_FORMULA);
  });

  it("S11/S12 expands flat and one-bar ranges by the chart-level rules", () => {
    const flat = requireNumberRange(normalizeScaleRange(50, 50));
    const series = expandFlatPriceRange(flat, 100);
    closeTo(series.min, 49.95);
    closeTo(series.max, 50.05);

    // Non-default pricescales guard against a hardcoded 0.05 delta.
    const tenThousand = expandFlatPriceRange(flat, 10000);
    closeTo(tenThousand.min, 50 - 0.0005);
    closeTo(tenThousand.max, 50 + 0.0005);
    const thirtySecond = expandFlatPriceRange(flat, 32);
    closeTo(thirtySecond.min, 50 - 5 / 32);
    closeTo(thirtySecond.max, 50 + 5 / 32);
    const thousand = expandFlatPriceRange(flat, 1000);
    closeTo(thousand.min, 49.995);
    closeTo(thousand.max, 50.005);

    const logical = expandFlatLogicalRange(flat);
    closeTo(logical.min, 49.5);
    closeTo(logical.max, 50.5);
    const customLogical = expandFlatLogicalRange(flat, 0.25);
    closeTo(customLogical.min, 49.75);
    closeTo(customLogical.max, 50.25);

    const oneBar = expandFlatPriceRange({ min: 10, max: 10 }, 100);
    closeTo(oneBar.min, 9.95);
    closeTo(oneBar.max, 10.05);

    expect(expandFlatPriceRange({ min: 5, max: 1 }, 100)).toEqual({ min: 1, max: 5 });
    expect(expandFlatLogicalRange({ min: 5, max: 1 })).toEqual({ min: 1, max: 5 });

    expect(finalizeScaleRange(null)).toEqual({ min: -0.5, max: 0.5 });
    expect(finalizeScaleRange({ min: 50, max: 50 })).toEqual({ min: 49.5, max: 50.5 });
    expect(finalizeScaleRange({ min: 1, max: 2 })).toEqual({ min: 1, max: 2 });
    expect(finalizeScaleRange({ min: 5, max: 1 })).toEqual({ min: 1, max: 5 });
    expect(normalizeScaleRange(Number.NaN, 1)).toBeNull();
    expect(normalizeScaleRange(5, 1)).toEqual({ min: 1, max: 5 });
  });

  it("documents the asymmetric mode-conversion policy", () => {
    expect(modeChangeEffect("normal", "normal")).toBe("none");
    expect(modeChangeEffect("normal", "log")).toBe("convert-log");
    expect(modeChangeEffect("log", "normal")).toBe("convert-log");
    expect(modeChangeEffect("normal", "percent")).toBe("force-autoscale");
    expect(modeChangeEffect("normal", "indexed100")).toBe("force-autoscale");
    expect(modeChangeEffect("percent", "normal")).toBe("convert-to-price");
    expect(modeChangeEffect("indexed100", "normal")).toBe("convert-to-price");
    expect(modeChangeEffect("percent", "log")).toBe("convert-through-price");
    expect(modeChangeEffect("indexed100", "log")).toBe("convert-through-price");
    expect(modeChangeEffect("percent", "indexed100")).toBe("force-autoscale");
  });
});

describe("price format", () => {
  it("derives decimals and ticks from pricescale/minmov", () => {
    const cents = parsePriceFormat({ kind: "price", pricescale: 100, minmov: 1 });
    expect(cents.decimals).toBe(2);
    closeTo(cents.tickSize, 0.01);

    const tenThousandths = parsePriceFormat({ pricescale: 10000, minmov: 1 });
    expect(tenThousandths.decimals).toBe(4);
    closeTo(tenThousandths.tickSize, 0.0001);

    const quarter = parsePriceFormat({ pricescale: 100, minmov: 25 });
    expect(quarter.decimals).toBe(2);
    closeTo(quarter.tickSize, 0.25);

    const integer = parsePriceFormat({ pricescale: 1, minmov: 1 });
    expect(integer.decimals).toBe(0);
    closeTo(integer.tickSize, 1);

    const nano = parsePriceFormat({ pricescale: 1e9, minmov: 1 });
    expect(nano.decimals).toBe(9);
    closeTo(nano.tickSize, 1e-9);
    const tenth = parsePriceFormat({ pricescale: 1e10, minmov: 1 });
    expect(tenth.decimals).toBe(10);
    closeTo(tenth.tickSize, 1e-10);
  });

  it("keeps fractional formats exact and display-decimals separate", () => {
    const fractional = parsePriceFormat({
      pricescale: 128,
      minmov: 1,
      minmove2: 4,
      fractional: true,
      variableMinTick: "0.01 10 1/64",
    });
    expect(fractional.fractional).toBe(true);
    expect(fractional.minmove2).toBe(4);
    expect(fractional.decimals).toBe(0);
    closeTo(fractional.tickSize, 1 / 128);
    expect(fractional.variableMinTickSchedule).toEqual([]);
  });

  it("parses the alternating variableMinTick schedule and selects by price", () => {
    const documented = parseVariableMinTickSchedule("0.01 10 0.02 25 0.05");
    expect(documented).toHaveLength(3);
    closeTo(documented[0]?.tickSize ?? Number.NaN, 0.01);
    expect(documented[0]?.price).toBe(10);
    closeTo(documented[1]?.tickSize ?? Number.NaN, 0.02);
    expect(documented[1]?.price).toBe(25);
    closeTo(documented[2]?.tickSize ?? Number.NaN, 0.05);
    expect(documented[2]?.price).toBe(Infinity);

    const format = parsePriceFormat({
      pricescale: 100,
      minmov: 1,
      variableMinTick: "0.01 10 0.02 25 0.05",
    });
    expect(format.variableMinTickSchedule).toEqual(documented);
    closeTo(tickForPrice(format, 5), 0.01);
    closeTo(tickForPrice(format, 10), 0.02);
    closeTo(tickForPrice(format, 15), 0.02);
    closeTo(tickForPrice(format, 25), 0.05);
    closeTo(tickForPrice(format, 100), 0.05);
    closeTo(tickForPrice(format, 10, true), 0.01);
    closeTo(tickForPrice(format, 25, true), 0.02);

    const fractions = parseVariableMinTickSchedule("1/32 100 1/64");
    closeTo(fractions[0]?.tickSize ?? Number.NaN, 1 / 32);
    expect(fractions[0]?.price).toBe(100);
    closeTo(fractions[1]?.tickSize ?? Number.NaN, 1 / 64);
    expect(fractions[1]?.price).toBe(Infinity);
    closeTo(tickForPrice({ ...format, variableMinTickSchedule: fractions }, 50), 1 / 32);
    closeTo(tickForPrice({ ...format, variableMinTickSchedule: fractions }, 100), 1 / 64);

    const inverse = parseVariableMinTickSchedule("0.05 1 0.01");
    closeTo(tickForPrice({ ...format, variableMinTickSchedule: inverse }, 0.5), 0.05);
    closeTo(tickForPrice({ ...format, variableMinTickSchedule: inverse }, 1), 0.01);

    const third = parseVariableMinTickSchedule("1/32/2 100 1/64");
    expect(third[0]).toMatchObject({
      priceScale: 32,
      minMove: 1,
      minMove2: 2,
      price: 100,
    });
    expect(third[1]?.minMove2).toBe(0);

    expect(parseVariableMinTickSchedule("0.01 10 0.02 25")).toEqual([]);
    expect(parseVariableMinTickSchedule("bad 10 0.01")).toEqual([]);
    expect(parseVariableMinTickSchedule("0.01 nope 0.02")).toEqual([]);
    expect(parseVariableMinTickSchedule("0.01 25 0.02 10 0.05")).toEqual([]);
    expect(parseVariableMinTickSchedule(null)).toEqual([]);

    const malformedFormat = parsePriceFormat({
      pricescale: 100,
      minmov: 1,
      variableMinTick: "bad schedule",
    });
    closeTo(tickForPrice(malformedFormat, 100), 0.01);
    closeTo(tickForPrice({ kind: "price", pricescale: 100, minmov: 1 }, 100), 0.01);
  });

  it("falls back for invalid format fields and derives decimal places from tick size", () => {
    const fallback = parsePriceFormat({ pricescale: 0, minmov: 0 });
    expect(fallback.pricescale).toBe(100);
    expect(fallback.minmov).toBe(1);
    closeTo(fallback.tickSize, 0.01);
    expect(fallback.decimals).toBe(2);
    expect(fallback.kind).toBe("price");
    expect(fallback.variableMinTickSchedule).toEqual([]);

    expect(parsePriceFormat({ kind: "percent" }).kind).toBe("percent");
    expect(parsePriceFormat({ kind: "volume" }).kind).toBe("volume");

    expect(decimalsForTickSize(0.00012)).toBe(5);
    expect(decimalsForTickSize(0.25)).toBe(2);
    expect(decimalsForTickSize(1)).toBe(0);
    expect(decimalsForTickSize(1e-8)).toBe(8);
    expect(decimalsForTickSize(1e-9)).toBe(9);
    expect(decimalsForTickSize(1e-10)).toBe(10);
    expect(decimalsForTickSize(Number.NaN)).toBe(2);
  });
});

function requireNumberRange(value: { min: number; max: number } | null): { min: number; max: number } {
  if (value === null) throw new Error("expected a range, got null");
  return value;
}
