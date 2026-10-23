import { describe, expect, it } from "vitest";

import {
  DEFAULT_CHART_SETTINGS,
  applyChartSymbolPreset,
  chartSymbolFamily,
  mergeChartSettings,
  normalizeChartSettings,
  resolveChartTheme,
  symbolPresetsForChartType,
} from "../../src/core/chart-settings.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { THEMES } from "../../src/render/renderer.js";

describe("chart settings", () => {
  it("merges appearance and interaction patches without dropping defaults", () => {
    const merged = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: { candleUp: "#ff0000", gridVisible: false },
      interaction: { wheelMode: "pan" },
    });
    expect(merged.appearance.candleUp).toBe("#ff0000");
    expect(merged.appearance.gridVisible).toBe(false);
    expect(merged.interaction.wheelMode).toBe("pan");
    // Volume appearance is indicator-owned; chart settings only carry
    // status-line visibility.
    expect("volumeUp" in merged.appearance).toBe(false);
    expect("volumeDown" in merged.appearance).toBe(false);
    expect("volumeOpacity" in merged.appearance).toBe(false);
    expect(merged.statusLine.volume).toBe(true);
    expect(merged.statusLine.titleMode).toBe("symbol");
    expect(merged.interaction.momentum).toBe(true);
  });

  it("deep merges every settings group and chart-type options", () => {
    const merged = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      symbol: {
        up: "#00ff00",
        bodyVisible: false,
        chartTypeOptions: { renkoBrickSize: 2 },
      },
      statusLine: { title: false, indicatorValues: false },
      scales: { mode: "log", gridVertical: false },
      trading: { showOrders: true },
      alerts: { showAlertLabels: false, alertLineStyle: "dotted" },
      events: { showDividends: true },
    });
    expect(merged.symbol.up).toBe("#00ff00");
    expect(merged.symbol.bodyVisible).toBe(false);
    expect(merged.symbol.chartTypeOptions).toEqual({ renkoBrickSize: 2 });
    expect(merged.statusLine.title).toBe(false);
    expect(merged.statusLine.logo).toBe(true);
    expect(merged.scales.mode).toBe("log");
    expect(merged.scales.gridHorizontal).toBe(true);
    expect(merged.trading.showOrders).toBe(true);
    expect(merged.alerts.alertLineStyle).toBe("dotted");
    expect(merged.events.showDividends).toBe(true);
    // The defaults object must not be mutated by a merge.
    expect(DEFAULT_CHART_SETTINGS.symbol.chartTypeOptions).toEqual({});
  });

  it("normalizes status line title mode and volume toggles", () => {
    const normalized = normalizeChartSettings({
      statusLine: { titleMode: "description", volume: false, title: true },
    });
    expect(normalized.statusLine.titleMode).toBe("description");
    expect(normalized.statusLine.volume).toBe(false);
    const fallback = normalizeChartSettings({ statusLine: { titleMode: "company" } });
    expect(fallback.statusLine.titleMode).toBe("symbol");
    expect(fallback.statusLine.volume).toBe(true);
  });

  it("resolves candle, grid, and interaction tokens over a theme", () => {
    const theme = resolveChartTheme(THEMES.dark, mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: {
        background: "#111111",
        paneBackground: "#121212",
        candleUp: "#00ff00",
        candleDown: "#ff0000",
        wickUp: "#00aa00",
        wickDown: "#aa0000",
        gridVisible: false,
        lastPriceVisible: false,
        watermarkVisible: false,
        gridStyle: "dotted",
      },
    }));
    expect(theme.bg).toBe("#111111");
    expect(theme.pane).toBe("#121212");
    expect(theme.candleUp).toBe("#00ff00");
    expect(theme.candleDown).toBe("#ff0000");
    expect(theme.wickUp).toBe("#00aa00");
    expect(theme.volumeUp).toBeUndefined();
    expect(theme.grid).toBe("rgba(0,0,0,0)");
    expect(theme.lastPriceVisible).toBe(false);
    expect(theme.watermarkVisible).toBe(false);
    expect(theme.volumeOpacity).toBeUndefined();
    expect(theme.gridStyle).toBe("dotted");
  });

  it("keeps theme defaults when overrides are null", () => {
    const theme = resolveChartTheme(THEMES.light, DEFAULT_CHART_SETTINGS);
    expect(theme.bg).toBe(THEMES.light.bg);
    expect(theme.candleUp).toBe(THEMES.light.up);
    expect(theme.candleDown).toBe(THEMES.light.down);
    expect(theme.symbolUp).toBe(THEMES.light.up);
    expect(theme.lineColor).toBe(THEMES.light.series);
    expect(theme.priceLineVisible).toBe(true);
    expect(theme.lastPriceLabelVisible).toBe(true);
  });

  it("resolves chart-type-specific anatomy, line, bar, grid, and alert tokens", () => {
    const theme = resolveChartTheme(THEMES.dark, mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      symbol: {
        up: "#11ff11",
        down: "#ff1111",
        borderUp: "#22ff22",
        borderDown: "#ff2222",
        wickUp: "#33ff33",
        wickDown: "#ff3333",
        bodyVisible: false,
        borderVisible: true,
        wickVisible: false,
        borderWidth: 2.5,
        hollowUp: true,
        hollowDown: true,
        priceLineVisible: false,
        lastPriceLabelVisible: true,
        lineColor: "#123456",
        lineWidth: 2.5,
        lineStyle: "dashed",
        fillVisible: false,
        fillOpacity: 0.4,
        barWidth: "thick",
        barOpacity: 0.7,
        barBorderVisible: true,
        barBorderWidth: 2,
      },
      appearance: { crosshairVisible: false, watermarkColor: "#abcdef", watermarkOpacity: 0.1 },
      scales: { gridHorizontal: false, gridVertical: false },
      alerts: { showAlertLines: false, showAlertLabels: true, alertLineStyle: "dotted" },
    }));

    expect(theme.candleUp).toBe("#11ff11");
    expect(theme.borderUp).toBe("#22ff22");
    expect(theme.borderDown).toBe("#ff2222");
    expect(theme.wickUp).toBe("#33ff33");
    expect(theme.candleBodyVisible).toBe(false);
    expect(theme.candleBorderVisible).toBe(true);
    expect(theme.candleWickVisible).toBe(false);
    expect(theme.candleBorderWidth).toBe(2.5);
    expect(theme.candleHollowUp).toBe(true);
    expect(theme.priceLineVisible).toBe(false);
    expect(theme.lastPriceLabelVisible).toBe(true);
    expect(theme.lineColor).toBe("#123456");
    expect(theme.seriesLineWidth).toBe(2.5);
    expect(theme.seriesLineStyle).toBe("dashed");
    expect(theme.seriesFillVisible).toBe(false);
    expect(theme.barWidth).toBe("thick");
    expect(theme.barOpacity).toBe(0.7);
    expect(theme.barBorderVisible).toBe(true);
    expect(theme.gridHorizontalVisible).toBe(false);
    expect(theme.gridVerticalVisible).toBe(false);
    expect(theme.crosshairVisible).toBe(false);
    expect(theme.watermarkColor).toBe("#abcdef");
    expect(theme.watermarkOpacity).toBe(0.1);
    expect(theme.alertLinesVisible).toBe(false);
    expect(theme.alertLineStyle).toBe("dotted");
  });

  it("respects the legacy last-price master switch", () => {
    const theme = resolveChartTheme(THEMES.dark, mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: { lastPriceVisible: false },
      symbol: { priceLineVisible: true, lastPriceLabelVisible: true },
    }));
    expect(theme.priceLineVisible).toBe(false);
    expect(theme.lastPriceLabelVisible).toBe(false);
  });

  it("maps every chart type to a symbol family and exposes family presets", () => {
    expect(chartSymbolFamily("candle")).toBe("candle");
    expect(chartSymbolFamily("heikin-ashi")).toBe("candle");
    expect(chartSymbolFamily("ohlc")).toBe("bar");
    expect(chartSymbolFamily("high-low")).toBe("bar");
    expect(chartSymbolFamily("line-break")).toBe("columns");
    expect(chartSymbolFamily("drawdown")).toBe("area");
    expect(chartSymbolFamily("baseline")).toBe("baseline");
    expect(chartSymbolFamily("point-figure")).toBe("point");
    expect(chartSymbolFamily("kagi")).toBe("line");
    expect(symbolPresetsForChartType("candle").length).toBeGreaterThan(1);
    expect(symbolPresetsForChartType("ohlc").every((preset) => preset.family === "bar")).toBe(true);
    expect(symbolPresetsForChartType("point-figure").every((preset) => preset.family === "point")).toBe(true);
  });

  it("applies a preset without overwriting chart-type inputs", () => {
    const base = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      symbol: { chartTypeOptions: { renkoBrickSize: 4 } },
    }).symbol;
    const hollow = applyChartSymbolPreset(base, "candle", "hollow-rise");
    expect(hollow.preset).toBe("hollow-rise");
    expect(hollow.hollowUp).toBe(true);
    expect(hollow.chartTypeOptions).toEqual({ renkoBrickSize: 4 });
    expect(base.hollowUp).toBe(false);
  });

  it("drops legacy volume fields from chart settings", () => {
    const normalized = normalizeChartSettings({
      appearance: { volumeUp: "#ff0000", volumeDown: "#00ff00", volumeOpacity: 0.3 },
    });
    expect("volumeUp" in normalized.appearance).toBe(false);
    expect("volumeDown" in normalized.appearance).toBe(false);
    expect("volumeOpacity" in normalized.appearance).toBe(false);
  });

  it("normalizes invalid persisted settings to defaults", () => {
    const normalized = normalizeChartSettings({
      appearance: { watermarkOpacity: 2, gridStyle: "wavy", background: 42 },
      symbol: {
        up: 7,
        barWidth: "wide",
        borderWidth: -2,
        chartTypeOptions: {
          renkoBrickSize: -1,
          baselinePrice: 12.5,
          lineBreakLines: 2.7,
          pointFigureReversal: 0,
        },
      },
      scales: { mode: "sqrt" },
      statusLine: { title: "no", titleMode: "chart", volume: false },
      alerts: { alertLineStyle: "wavy" },
    });
    expect(normalized.appearance.watermarkOpacity).toBe(1);
    expect(normalized.appearance.gridStyle).toBe("solid");
    expect(normalized.appearance.background).toBeNull();
    expect(normalized.symbol.up).toBeNull();
    expect(normalized.symbol.barWidth).toBe("normal");
    expect(normalized.symbol.borderWidth).toBe(0.5);
    expect(normalized.symbol.chartTypeOptions).toEqual({
      baselinePrice: 12.5,
      lineBreakLines: 3,
    });
    expect(normalized.scales.mode).toBe("linear");
    expect(normalized.statusLine.title).toBe(true);
    expect(normalized.statusLine.titleMode).toBe("symbol");
    expect(normalized.statusLine.volume).toBe(false);
    expect(normalized.alerts.alertLineStyle).toBe("dashed");
  });

  it("normalizes margins and reset-on-symbol-change settings", () => {
    const normalized = normalizeChartSettings({
      margins: {
        topPercent: 200,
        bottomPercent: -5,
        leftBars: -3,
        rightBars: 1,
        pastBars: 99999,
        futureBars: -10,
      },
      viewport: { resetOnSymbolChange: false },
    });
    expect(normalized.margins).toEqual({
      topPercent: 100,
      bottomPercent: 0,
      leftBars: 0,
      rightBars: 1,
      pastBars: 5000,
      futureBars: 0,
    });
    expect(normalized.viewport.resetOnSymbolChange).toBe(false);

    const merged = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      margins: { topPercent: 25, rightBars: 12 },
      viewport: { resetOnSymbolChange: false },
    });
    expect(merged.margins.topPercent).toBe(25);
    expect(merged.margins.bottomPercent).toBe(20);
    expect(merged.margins.rightBars).toBe(12);
    expect(merged.viewport.resetOnSymbolChange).toBe(false);

    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      settings: merged,
      createdAt: 1,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    expect(parsed?.settings.margins).toEqual(merged.margins);
    expect(parsed?.settings.viewport.resetOnSymbolChange).toBe(false);
  });

  it("persists chart-type-specific settings through the chart document", () => {
    const settings = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: { background: "#101820", watermarkOpacity: 0.08 },
      symbol: {
        up: "#00ff00",
        down: "#ff0000",
        bodyVisible: false,
        borderVisible: true,
        hollowUp: true,
        barWidth: "thick",
        lineStyle: "dotted",
        chartTypeOptions: { renkoBrickSize: 3, pointFigureReversal: 4 },
      },
      statusLine: { chartValues: false, indicatorInputs: true, titleMode: "description", volume: false },
      scales: { mode: "percent", gridVertical: false },
      alerts: { showAlertLines: false, alertLineColor: "#ffaa00" },
      events: { showSplits: true },
    });
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "renko",
      theme: "dark",
      settings,
      createdAt: 1,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    expect(parsed?.settings).toEqual(settings);
    expect(parsed?.settings.symbol.chartTypeOptions.renkoBrickSize).toBe(3);
    expect(parsed?.settings.scales.mode).toBe("percent");
    expect(parsed?.settings.statusLine.indicatorInputs).toBe(true);
    expect(parsed?.settings.statusLine.titleMode).toBe("description");
    expect(parsed?.settings.statusLine.volume).toBe(false);
    expect(parsed?.settings.alerts.showAlertLines).toBe(false);
    expect(parsed?.settings.events.showSplits).toBe(true);
  });
});
