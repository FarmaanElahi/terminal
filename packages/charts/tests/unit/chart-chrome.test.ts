import { describe, expect, it } from "vitest";

import {
  DEFAULT_TOOLBAR_PROXIMITY,
  legendCanCollapse,
  legendCollapseLabel,
  normalizeLegendCollapsed,
  shouldRevealChartToolbar,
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
});
