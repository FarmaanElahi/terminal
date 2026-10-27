import { describe, expect, it } from "vitest";

import { computeChartLayout } from "../src/render/native/layout.js";

describe("computeChartLayout", () => {
  it("reserves the price and time axis bands around the plot", () => {
    const layout = computeChartLayout(800, 600);

    expect(layout.plot.width).toBe(736);
    expect(layout.priceAxis.left).toBe(736);
    expect(layout.timeAxis.top).toBe(572);
    expect(layout.panes[0]?.id).toBe("main");
  });
});
