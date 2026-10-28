import { describe, expect, it } from "vitest";
import { RendererSettings } from "../src/render/RendererSettings.js";

describe("RendererSettings", () => {
  it("starts with the renderer defaults", () => {
    const settings = new RendererSettings();
    expect(settings.toJSON()).toEqual({
      version: 1,
      theme: "dark",
      priceLabels: {
        lastPriceLineVisible: true,
        lastPriceLabelVisible: true,
        lastPriceLineStyle: "dotted",
        indicatorValuesVisible: true,
      },
      themeTokens: {
        background: "#0C1116",
        axis: "#0A0F14",
        grid: "#1A242C",
        text: "#DCE4E8",
        muted: "#7F909B",
        font: "11px ui-sans-serif, system-ui, -apple-system, sans-serif",
        up: "#52C7A4",
        down: "#E27474",
        crosshair: "#8FA1AC",
        chip: "#26323B",
        chipText: "#E9EFF2",
      },
      paneHeights: {},
    });
  });

  it("sets and clears the optional last-price color", () => {
    const settings = new RendererSettings();
    settings.lastPriceColor = "#000000";
    expect(settings.priceLabels.lastPriceColor).toBe("#000000");
    settings.lastPriceColor = undefined;
    expect(settings.priceLabels.lastPriceColor).toBeUndefined();
  });

  it("exposes each setting through its own getter and setter", () => {
    const settings = new RendererSettings();
    settings.theme = "light";
    settings.lastPriceLineVisible = false;
    settings.lastPriceLabelVisible = false;
    settings.lastPriceColor = "#000000";
    settings.lastPriceLineStyle = "dashed";
    settings.indicatorValuesVisible = false;

    expect(settings.theme).toBe("light");
    expect(settings.lastPriceLineVisible).toBe(false);
    expect(settings.lastPriceLabelVisible).toBe(false);
    expect(settings.lastPriceColor).toBe("#000000");
    expect(settings.lastPriceLineStyle).toBe("dashed");
    expect(settings.indicatorValuesVisible).toBe(false);
    expect(settings.priceLabels).toMatchObject({
      lastPriceLineVisible: false,
      lastPriceColor: "#000000",
      lastPriceLineStyle: "dashed",
      indicatorValuesVisible: false,
    });

    settings.background = "#000000";
    settings.grid = "#111111";
    expect(settings.background).toBe("#000000");
    expect(settings.grid).toBe("#111111");
    expect(settings.themeTokens.background).toBe("#000000");
    settings.theme = "light";
    expect(settings.background).toBe("#FFFFFF");
  });

  it("stores and round-trips pane heights", () => {
    const settings = new RendererSettings();
    settings.setPaneHeight("study:a", 120);
    expect(settings.getPaneHeight("study:a")).toBe(120);
    expect(settings.paneHeights).toEqual({ "study:a": 120 });
    const restored = RendererSettings.fromJSON(settings.toJSON());
    expect(restored.getPaneHeight("study:a")).toBe(120);
    restored.clearPaneHeight("study:a");
    expect(restored.getPaneHeight("study:a")).toBeUndefined();
  });

  it("round-trips through JSON", () => {
    const source = new RendererSettings();
    source.theme = "light";
    source.lastPriceLineVisible = false;
    source.lastPriceColor = "#ff00aa";
    source.lastPriceLineStyle = "dashed";
    const restored = RendererSettings.fromJSON(JSON.parse(JSON.stringify(source)));
    expect(restored.toJSON()).toEqual(source.toJSON());
  });

  it("ignores malformed values", () => {
    const restored = RendererSettings.fromJSON({
      theme: "neon",
      priceLabels: {
        lastPriceLineVisible: "yes",
        lastPriceLineStyle: "wavy",
        lastPriceColor: 12,
      },
    });
    expect(restored.theme).toBe("dark");
    expect(restored.priceLabels.lastPriceLineVisible).toBe(true);
    expect(restored.priceLabels.lastPriceLineStyle).toBe("dotted");
    expect(restored.priceLabels.lastPriceColor).toBeUndefined();
  });
});
