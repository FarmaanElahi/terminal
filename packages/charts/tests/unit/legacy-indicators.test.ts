import { describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import * as indicators from "../../src/core/indicators.js";
import { computeLayout } from "../../src/render/renderer.js";

describe("legacy indicator removal", () => {
  it("does not expose legacy chart study APIs or compact study math", () => {
    expect("setStudy" in AtlasChart.prototype).toBe(false);
    expect("setVolumePane" in AtlasChart.prototype).toBe(false);
    expect("computeStudies" in indicators).toBe(false);
    expect("closeSeries" in indicators).toBe(false);
  });

  it("lays out generic study panes without built-in RSI or volume pane slots", () => {
    const layout = computeLayout(1200, 800, [
      { id: "rsi-default", title: "RSI" },
    ]);
    expect(layout.studyPanes).toHaveLength(1);
    expect(layout.studyPanes[0]?.title).toBe("RSI");
    expect("rsi" in layout).toBe(false);
    expect("volume" in layout).toBe(false);
    expect(layout.volumeHeight).toBeGreaterThan(0);
  });
});
