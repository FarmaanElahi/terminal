import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const chartSource = readFileSync(new URL("../../src/chart.ts", import.meta.url), "utf8");
const paneSource = readFileSync(new URL("../../src/core/pane-layout.ts", import.meta.url), "utf8");

describe("T02 scale ownership", () => {
  it("has exactly one raw manual-range owner", () => {
    expect(chartSource).not.toContain("_manualRange");
    expect(chartSource).toContain("_mainManualRange");
    expect(chartSource).toContain("setPaneScaleRange");
    expect(chartSource).not.toContain("this.priceScale.min = mainScaleState");
    expect(paneSource).toContain("Manual range in **raw price units**");
  });
});
