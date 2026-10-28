import { describe, expect, it } from "vitest";
import { RendererSettings } from "../src/core/settings/RendererSettings.js";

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
    });
  });

  it("updates and clears the optional last-price color", () => {
    const settings = new RendererSettings();
    settings.update({ priceLabels: { lastPriceColor: "#000000" } });
    expect(settings.priceLabels.lastPriceColor).toBe("#000000");
    settings.update({ priceLabels: { lastPriceColor: undefined } });
    expect(settings.priceLabels.lastPriceColor).toBeUndefined();
  });

  it("round-trips through JSON", () => {
    const source = new RendererSettings({
      theme: "light",
      priceLabels: {
        lastPriceLineVisible: false,
        lastPriceColor: "#ff00aa",
        lastPriceLineStyle: "dashed",
      },
    });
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
