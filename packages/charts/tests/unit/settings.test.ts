import { describe, expect, it } from "vitest";

import { DEFAULT_CHART_SETTINGS, mergeChartSettings, resolveChartTheme } from "../../src/core/chart-settings.js";
import { THEMES } from "../../src/render/renderer.js";

describe("chart settings", () => {
  it("merges appearance and interaction patches without dropping defaults", () => {
    const merged = mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: { candleUp: "#ff0000", gridVisible: false, volumeOpacity: 0.4 },
      interaction: { wheelMode: "pan" },
    });
    expect(merged.appearance.candleUp).toBe("#ff0000");
    expect(merged.appearance.gridVisible).toBe(false);
    expect(merged.appearance.volumeOpacity).toBe(0.4);
    expect(merged.interaction.wheelMode).toBe("pan");
    expect(merged.interaction.momentum).toBe(true);
  });

  it("resolves candle, volume, grid, and interaction tokens over a theme", () => {
    const theme = resolveChartTheme(THEMES.dark, mergeChartSettings(DEFAULT_CHART_SETTINGS, {
      appearance: {
        background: "#111111",
        paneBackground: "#121212",
        candleUp: "#00ff00",
        candleDown: "#ff0000",
        wickUp: "#00aa00",
        wickDown: "#aa0000",
        volumeUp: "#0000ff",
        volumeDown: "#ffaa00",
        gridVisible: false,
        lastPriceVisible: false,
        watermarkVisible: false,
        volumeOpacity: 0.25,
        gridStyle: "dotted",
      },
    }));
    expect(theme.bg).toBe("#111111");
    expect(theme.pane).toBe("#121212");
    expect(theme.candleUp).toBe("#00ff00");
    expect(theme.candleDown).toBe("#ff0000");
    expect(theme.wickUp).toBe("#00aa00");
    expect(theme.volumeUp).toBe("#0000ff");
    expect(theme.grid).toBe("rgba(0,0,0,0)");
    expect(theme.lastPriceVisible).toBe(false);
    expect(theme.watermarkVisible).toBe(false);
    expect(theme.volumeOpacity).toBe(0.25);
    expect(theme.gridStyle).toBe("dotted");
  });

  it("keeps theme defaults when overrides are null", () => {
    const theme = resolveChartTheme(THEMES.light, DEFAULT_CHART_SETTINGS);
    expect(theme.bg).toBe(THEMES.light.bg);
    expect(theme.candleUp).toBe(THEMES.light.up);
    expect(theme.candleDown).toBe(THEMES.light.down);
  });
});
