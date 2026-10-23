import { describe, expect, it } from "vitest";

import {
  DEFAULT_TOOLBAR_PROXIMITY,
  indicatorStatusVisibility,
  legendCanCollapse,
  legendCollapseLabel,
  normalizeLegendCollapsed,
  shouldRevealChartToolbar,
  statusLineIdentity,
  statusLineMonogram,
} from "../../src/core/chart-chrome.js";

const bounds = { width: 400, height: 300 };

describe("chart chrome helpers", () => {
  it("reveals the toolbar only in the bottom-center proximity zone", () => {
    expect(shouldRevealChartToolbar({ x: 200, y: 280 }, bounds)).toBe(true);
    expect(shouldRevealChartToolbar({ x: 200, y: 210 }, bounds)).toBe(true);
    expect(shouldRevealChartToolbar({ x: 200, y: 120 }, bounds)).toBe(false);
    expect(shouldRevealChartToolbar({ x: 20, y: 280 }, bounds)).toBe(false);
    expect(shouldRevealChartToolbar({ x: 380, y: 280 }, bounds)).toBe(false);
  });

  it("rejects points outside the cell and invalid bounds", () => {
    expect(shouldRevealChartToolbar({ x: -1, y: 280 }, bounds)).toBe(false);
    expect(shouldRevealChartToolbar({ x: 200, y: 301 }, bounds)).toBe(false);
    expect(shouldRevealChartToolbar({ x: Number.NaN, y: 280 }, bounds)).toBe(false);
    expect(shouldRevealChartToolbar({ x: 200, y: 280 }, { width: 0, height: 300 })).toBe(false);
  });

  it("honors custom edge and center widths", () => {
    expect(shouldRevealChartToolbar({ x: 200, y: 240 }, bounds, { edge: 20 })).toBe(false);
    expect(shouldRevealChartToolbar({ x: 200, y: 285 }, bounds, { edge: 20 })).toBe(true);
    expect(shouldRevealChartToolbar({ x: 80, y: 280 }, bounds, { centerRatio: 1 })).toBe(true);
    expect(shouldRevealChartToolbar({ x: 80, y: 280 }, bounds, { centerRatio: 0.1 })).toBe(false);
    expect(DEFAULT_TOOLBAR_PROXIMITY.edge).toBe(96);
  });

  it("normalizes persisted collapse state and labels", () => {
    expect(normalizeLegendCollapsed(true)).toBe(true);
    expect(normalizeLegendCollapsed(false)).toBe(false);
    expect(normalizeLegendCollapsed("true")).toBe(false);
    expect(normalizeLegendCollapsed(null)).toBe(false);
    expect(legendCollapseLabel(true)).toContain("Expand");
    expect(legendCollapseLabel(false)).toContain("Collapse");
  });

  it("only enables the collapse affordance when rows exist", () => {
    expect(legendCanCollapse(true, 0)).toBe(true);
    expect(legendCanCollapse(false, 2)).toBe(true);
    expect(legendCanCollapse(false, 0)).toBe(false);
  });

  it("builds the clean identity header from symbol metadata", () => {
    const meta = {
      symbol: "SSWL",
      name: "Steel Strip Wheels",
      exchange: "National Stock Exchange of India",
      exchangeShort: "NSE",
      currency: "INR",
    };
    const identity = statusLineIdentity({
      symbol: "SSWL",
      timeframe: "1D",
      meta,
      titleMode: "symbol",
      titleVisible: true,
      marketStatus: true,
    });
    expect(identity.text).toBe("SSWL · 1D · NSE");
    expect(identity.title).toBe("SSWL");
    expect(identity.exchange).toBe("NSE");
    expect(identity.currency).toBe("INR");
    expect(identity.monogram).toBe("S");
    expect(identity.ariaLabel).toContain("SSWL");
    expect(identity.text.includes("Candles")).toBe(false);
    expect(identity.text.includes("SIM")).toBe(false);

    const description = statusLineIdentity({
      symbol: "SSWL",
      timeframe: "1D",
      meta,
      titleMode: "description",
      titleVisible: true,
      marketStatus: true,
    });
    expect(description.text).toBe("Steel Strip Wheels · 1D · NSE");

    const hidden = statusLineIdentity({
      symbol: "SSWL",
      timeframe: "1D",
      meta,
      titleMode: "symbol",
      titleVisible: false,
      marketStatus: false,
    });
    expect(hidden.text).toBe("");
    expect(hidden.exchange).toBe("");
  });

  it("uses a compact monogram rather than pretending to have a company logo", () => {
    expect(statusLineMonogram("SSWL")).toBe("S");
    expect(statusLineMonogram("BRK.B")).toBe("B");
    expect(statusLineMonogram("3M")).toBe("3");
    expect(statusLineMonogram("—")).toBe("·");
  });

  it("keeps indicator status-line flags backward compatible", () => {
    expect(indicatorStatusVisibility(undefined)).toEqual({ titles: true, inputs: true, values: true });
    expect(indicatorStatusVisibility({ valuesInStatusLine: false, inputsInStatusLine: false })).toEqual({
      titles: true,
      inputs: false,
      values: false,
    });
    expect(indicatorStatusVisibility({ titlesInStatusLine: false, labelsOnPriceScale: false })).toEqual({
      titles: false,
      inputs: true,
      values: true,
    });
  });
});
