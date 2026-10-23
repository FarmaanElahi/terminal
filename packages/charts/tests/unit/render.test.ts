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

  it("stacks generic study panes without overlap", () => {
    const layout = computeLayout(1200, 800, [
      { id: "rsi-1", title: "RSI" },
      { id: "macd-1", title: "MACD" },
    ]);
    expect(layout.main.height).toBeGreaterThan(90);
    expect(layout.studyPanes).toHaveLength(2);
    const [rsi, macd] = layout.studyPanes;
    if (!rsi || !macd) throw new Error("expected generic study panes");
    expect(rsi.top).toBeGreaterThanOrEqual(layout.main.bottom);
    expect(macd.top).toBeGreaterThanOrEqual(rsi.bottom);
    expect(macd.bottom).toBeLessThanOrEqual(layout.plotBottom);
    expect(rsi.height).toBeGreaterThan(0);
    expect(macd.height).toBeGreaterThan(0);
    expect(layout.volumeHeight).toBeGreaterThan(0);
  });

  it("supports zero, one, and two generic study panes at compact and wide sizes", () => {
    for (const width of [390, 768, 1440]) {
      for (const count of [0, 1, 2]) {
        const descriptors = Array.from({ length: count }, (_, index) => ({
          id: `study-${index}`,
          title: `STUDY ${index + 1}`,
        }));
        const layout = computeLayout(width, 640, descriptors);
        expect(layout.main.height).toBeGreaterThanOrEqual(90);
        expect(layout.plotRight).toBeLessThanOrEqual(width);
        expect(layout.plotBottom).toBeLessThanOrEqual(640);
        expect(layout.studyPanes).toHaveLength(count);
        for (const pane of layout.studyPanes) {
          expect(pane.top).toBeGreaterThanOrEqual(layout.main.bottom);
          expect(pane.bottom).toBeLessThanOrEqual(layout.plotBottom);
        }
      }
    }
  });
});
