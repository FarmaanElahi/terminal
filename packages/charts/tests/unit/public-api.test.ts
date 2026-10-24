import { describe, expect, it } from "vitest";

import * as browser from "../../src/browser.js";

/**
 * Runtime value exports at T00.1. Type-only exports do not appear here.
 * T00.2 will collapse this list; until then the snapshot prevents accidental
 * additions while the host lifecycle contract is being landed.
 */
const EXPECTED_VALUE_EXPORTS = [
  "ATLAS_CHART_API_VERSION",
  "AtlasChart",
  "AtlasChartError",
  "CHART_TYPE_OPTIONS",
  "CHART_TYPE_RENDERERS",
  "DEFAULT_CHART_SETTINGS",
  "FONT_STACK",
  "LayerStack",
  "PRICE_SERIES_PAINTERS",
  "THEMES",
  "THEME_NAMES",
  "applyChartSymbolPreset",
  "barsForChartType",
  "chartSymbolFamily",
  "chartTypeOption",
  "cloneChartSettings",
  "computeLayout",
  "createPreparedSeries",
  "createStudyScale",
  "drawData",
  "drawDrawings",
  "drawGrid",
  "drawOverlay",
  "drawStudyBackgrounds",
  "drawStudyBands",
  "drawStudyEvaluations",
  "drawStudySyntheticSeries",
  "hitTestStudyPlot",
  "isChartType",
  "isCloseOnlyChartType",
  "layoutStudyPriceLabels",
  "mergeChartSettings",
  "normalizeChartSettings",
  "paintPriceSeries",
  "prepareChartSeries",
  "resolveChartTheme",
  "resolvedStudyBarColors",
  "resolvedStudyPriceLabels",
  "studyAreaSegments",
  "studyBandRect",
  "studyPaneDescriptors",
  "studyPlotGlyphs",
  "studyPlotHasBreaks",
  "studyPlotIsStep",
  "studyPlotPath",
  "studyPriceLabels",
  "symbolPresetsForChartType",
  "toHeikinAshi",
].sort();

describe("browser public surface", () => {
  it("matches the runtime value export snapshot", () => {
    expect(Object.keys(browser).sort()).toEqual(EXPECTED_VALUE_EXPORTS);
  });

  it("exports the v0 lifecycle and catalog values", () => {
    expect(browser.ATLAS_CHART_API_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(typeof browser.AtlasChart).toBe("function");
    expect(typeof browser.AtlasChartError).toBe("function");
  });

  it("constructs typed chart errors without collapsing the code", () => {
    const error = new browser.AtlasChartError("feed", "feed failed", {
      cause: new Error("network"),
      recoverable: true,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("feed");
    expect(error.recoverable).toBe(true);
    expect(error.message).toBe("feed failed");
  });
});
