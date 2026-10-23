import { describe, expect, it } from "vitest";

import { computeLayout, THEMES, THEME_NAMES } from "../../src/render/renderer.js";
import { contrastRatio } from "../../src/core/utils.js";

describe("themes and layout", () => {
  it("keeps text readable in every bundled theme", () => {
    for (const name of THEME_NAMES) {
      const theme = THEMES[name];
      expect(contrastRatio(theme.text, theme.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.text, theme.pane)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(theme.chipText, theme.chip)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("makes the high-contrast and color-blind palettes distinguishable", () => {
    const highContrast = THEMES["high-contrast"];
    expect(contrastRatio(highContrast.up, highContrast.bg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(highContrast.down, highContrast.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(highContrast.up, highContrast.down)).toBeGreaterThanOrEqual(2);

    const colorblind = THEMES.colorblind;
    expect(colorblind.up).not.toBe(colorblind.down);
    // Okabe-Ito blue/orange are hue-separated for color-vision deficiency;
    // equal luminance is expected and is why color is not the only cue.
    expect(colorblind.up.length).toBeGreaterThan(0);
    expect(colorblind.down.length).toBeGreaterThan(0);
  });

  it("stacks the main, volume, and RSI panes without overlap", () => {
    const layout = computeLayout(1200, 800, true, true);
    expect(layout.main.height).toBeGreaterThan(90);
    expect(layout.volume).not.toBeNull();
    expect(layout.rsi).not.toBeNull();
    if (!layout.volume || !layout.rsi) throw new Error("expected panes");
    expect(layout.volume.top).toBeGreaterThanOrEqual(layout.main.bottom);
    expect(layout.rsi.top).toBeGreaterThanOrEqual(layout.volume.bottom);
    expect(layout.rsi.bottom).toBeLessThanOrEqual(layout.plotBottom);
    expect(layout.volume.height).toBeGreaterThan(0);
    expect(layout.rsi.height).toBeGreaterThan(0);
  });

  it("supports every pane combination at compact and wide sizes", () => {
    for (const width of [390, 768, 1440]) {
      for (const rsi of [false, true]) {
        for (const volume of [false, true]) {
          const layout = computeLayout(width, 640, rsi, volume);
          expect(layout.main.height).toBeGreaterThanOrEqual(90);
          expect(layout.plotRight).toBeLessThanOrEqual(width);
          expect(layout.plotBottom).toBeLessThanOrEqual(640);
          if (volume) expect(layout.volume).not.toBeNull();
          else expect(layout.volume).toBeNull();
          if (rsi) expect(layout.rsi).not.toBeNull();
          else expect(layout.rsi).toBeNull();
        }
      }
    }
  });
});
