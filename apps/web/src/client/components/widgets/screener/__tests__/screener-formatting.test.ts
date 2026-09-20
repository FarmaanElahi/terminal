import { describe, expect, it } from "vitest";
import {
  defaultColumnWidth,
  effectiveColumnWidth,
  formatCellState,
  formatValue,
  isNumericColumn,
  valueColourClass,
} from "../screener-formatting";
import type { ScreenerColumn } from "../types";

describe("screener-formatting", () => {
  it("formats standard numbers with decimal precision", () => {
    expect(formatValue(123.456, { decimals: 2 })).toBe("123.46");
    expect(formatValue(123.4, { decimals: 2 })).toBe("123.40");
    expect(formatValue(null, undefined)).toBe("—");
    expect(formatValue(undefined, undefined)).toBe("—");
    expect(formatValue("test", undefined)).toBe("test");
    expect(formatValue(true, undefined)).toBe("✓");
    expect(formatValue(false, undefined)).toBe("✗");
  });

  it("formats US compact numbers (B, M, K)", () => {
    expect(formatValue(2_500_000_000, { numberFormat: "us" })).toBe("2.50B");
    expect(formatValue(15_400_000, { numberFormat: "us" })).toBe("15.40M");
    expect(formatValue(45_200, { numberFormat: "us" })).toBe("45.2K");
    expect(formatValue(500, { numberFormat: "us", decimals: 2 })).toBe("500.00");
  });

  it("formats Indian numbering system (Cr, L)", () => {
    expect(formatValue(25_000_000, { numberFormat: "india" })).toBe("2.50Cr");
    expect(formatValue(550_000, { numberFormat: "india" })).toBe("5.50L");
  });

  it("respects prefix, suffix, and showPositiveSign", () => {
    expect(
      formatValue(42.5, {
        prefix: "$",
        suffix: " USD",
        showPositiveSign: true,
        decimals: 1,
      }),
    ).toBe("+$42.5 USD");
  });

  it("determines value color class correctly", () => {
    expect(valueColourClass(10, { coloured: true })).toBe("text-emerald-500");
    expect(valueColourClass(-10, { coloured: true })).toBe("text-rose-500");
    expect(valueColourClass(0, { coloured: true })).toBe("");
    expect(valueColourClass(10, undefined)).toBe("");
  });

  it("identifies numeric and non-numeric columns", () => {
    const formulaCol: ScreenerColumn = {
      id: "f1",
      label: "F1",
      kind: "formula",
      formula: "C",
      timeframe: "1D",
      trueWhen: "now",
    };
    const conditionCol: ScreenerColumn = {
      id: "c1",
      label: "C1",
      kind: "condition",
      formula: "C > O",
      timeframe: "1D",
      trueWhen: "now",
    };

    const builtinSymbol: ScreenerColumn = {
      id: "s1",
      kind: "builtin",
      field: "symbol",
      label: "Symbol",
    };
    const builtinLast: ScreenerColumn = {
      id: "l1",
      kind: "builtin",
      field: "last",
      label: "Last",
    };

    expect(isNumericColumn(formulaCol)).toBe(true);
    expect(isNumericColumn(conditionCol)).toBe(false);
    expect(isNumericColumn(builtinSymbol)).toBe(false);
    expect(isNumericColumn(builtinLast)).toBe(true);
  });

  it("calculates default and effective column widths", () => {
    const builtinSymbol: ScreenerColumn = {
      id: "s1",
      kind: "builtin",
      field: "symbol",
      label: "Symbol",
    };

    expect(defaultColumnWidth(builtinSymbol)).toBe(120);
    expect(effectiveColumnWidth(builtinSymbol)).toBe(120);

    const resized: ScreenerColumn = {
      ...builtinSymbol,
      width: 250,
    };
    expect(effectiveColumnWidth(resized)).toBe(250);

    const tooSmall: ScreenerColumn = {
      ...builtinSymbol,
      width: 20,
    };
    expect(effectiveColumnWidth(tooSmall)).toBe(120);
  });

  it("formats cell states consistently", () => {
    expect(formatCellState("loading").display).toBe("…");
    expect(formatCellState("error").display).toBe("✗");
    expect(formatCellState("compile-error").display).toBe("!");
    expect(formatCellState("loaded").display).toBe("—");
    expect(formatCellState("idle").display).toBe("—");
    expect(formatCellState(undefined).display).toBe("—");
  });
});
