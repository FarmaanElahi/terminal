import { describe, expect, it } from "vitest";
import {
  formatInt,
  formatPct,
  formatPnl,
  formatPrice,
  pnlClass,
} from "../kite-formatting.js";
import {
  DEFAULT_POSITION_COLUMNS,
  POSITION_COLUMNS,
  resolveColumns,
} from "../kite-columns.js";

describe("kite-formatting", () => {
  it("formats prices with 2 decimal places in Indian numbering", () => {
    expect(formatPrice(1234.5)).toBe("1,234.50");
    expect(formatPrice(0)).toBe("0.00");
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(undefined)).toBe("—");
  });

  it("formats integers", () => {
    expect(formatInt(10000)).toBe("10,000");
    expect(formatInt(null)).toBe("—");
  });

  it("formats percentages with sign", () => {
    expect(formatPct(2.45)).toBe("+2.45%");
    expect(formatPct(-1.2)).toBe("-1.20%");
    expect(formatPct(null)).toBe("—");
  });

  it("formats PnL in rupees", () => {
    expect(formatPnl(5432.1)).toBe("+₹5,432.10");
    expect(formatPnl(-987.65)).toBe("-₹987.65");
    expect(formatPnl(null)).toBe("—");
  });

  it("resolves pnl color classes", () => {
    expect(pnlClass(100)).toBe("text-emerald-500");
    expect(pnlClass(-50)).toBe("text-rose-500");
    expect(pnlClass(0)).toBe("text-foreground");
    expect(pnlClass(null)).toBe("text-foreground");
  });
});

describe("kite-columns", () => {
  it("resolves default columns when none specified", () => {
    const cols = resolveColumns(POSITION_COLUMNS, undefined, DEFAULT_POSITION_COLUMNS);
    expect(cols.map((c) => c.id)).toEqual(DEFAULT_POSITION_COLUMNS);
  });

  it("resolves user-specified columns maintaining requested order", () => {
    const userSelected = ["m2m", "last_price", "quantity"];
    const cols = resolveColumns(POSITION_COLUMNS, userSelected, DEFAULT_POSITION_COLUMNS);
    expect(cols.map((c) => c.id)).toEqual(userSelected);
  });

  it("falls back to defaults if user ids are invalid", () => {
    const cols = resolveColumns(POSITION_COLUMNS, ["invalid_col"], DEFAULT_POSITION_COLUMNS);
    expect(cols.map((c) => c.id)).toEqual(DEFAULT_POSITION_COLUMNS);
  });
});
