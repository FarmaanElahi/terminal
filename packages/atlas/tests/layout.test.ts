import { describe, expect, it } from "vitest";

import { computeChartLayout } from "../src/render/native/core/layout.js";

describe("computeChartLayout", () => {
  it("reserves the price and time axis bands around the plot", () => {
    const layout = computeChartLayout(800, 600);

    expect(layout.plotWidth).toBe(736);
    expect(layout.priceAxisW).toBe(64);
    expect(layout.leftAxisW).toBe(0);
    expect(layout.rightAxisW).toBe(64);
    expect(layout.plotRight).toBe(736);
    expect(layout.plotBottom).toBe(572);
    expect(layout.main.bottom).toBe(572);
    expect(layout.panes[0]?.id).toBe("main");
    expect(layout.panes[0]?.scales[0]?.axisX).toBe(736);
  });
});
