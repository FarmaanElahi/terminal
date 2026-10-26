import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";
import { generateDailyBars } from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";

const bars: Bar[] = generateDailyBars("NVDA", 40);
const spyBars: Bar[] = generateDailyBars("SPY", 40);

function feed(): ChartFeed {
  return {
    loadBars: async (request) => ({
      bars: request.symbol === "SPY" ? spyBars : bars,
      requestId: request.requestId,
    }),
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("chart study output integration", () => {
  it("publishes host-stamped StudyOutput for native and Compare studies", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const sma = chart.addStudy("sma", { length: 3 });
    await vi.waitFor(() => expect(chart.getStudyOutput(sma)).not.toBeNull());
    const output = chart.getStudyOutput(sma)!;
    expect(output.instanceId).toBe(sma);
    expect(output.contractVersion).toBe("atlas.study-output/1");
    expect(output.series.some((series) => series.family === "value")).toBe(true);
    expect(output.barSpace.chartBarCount).toBe(bars.length);
    expect((chart as unknown as { _studyOutputSources: Map<string, unknown> })._studyOutputSources.has(sma)).toBe(true);
    const series = output.series.find((entry) => entry.family === "value");
    const point = series?.points.find((entry) => entry.value !== null);
    if (series && point && point.value !== null) {
      const index = chart.getIndexForTime(point.time);
      const hit = chart.hitTestStudy({
        x: chart.timeScale.xForIndex(index),
        y: chart.priceScale.toY(point.value),
      });
      expect(hit?.studyId).toBe(sma);
      expect(hit?.plotId).toBe(series.key ?? series.id);
    }

    const compare = chart.addCompare("SPY", "new-scale");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const compareOutput = chart.getStudyOutput(compare!)!;
    expect(compareOutput.series[0]?.family).toBe("value");
    expect(compareOutput.series[0]?.family === "value" ? compareOutput.series[0].points[0]?.value : null)
      .toBe(spyBars[0]!.c);
    expect(chart.getStudyOutputs()).toHaveLength(2);

    chart.removeStudy(sma);
    expect(chart.getStudyOutput(sma)).toBeNull();
    expect((chart as unknown as { _studyOutputSources: Map<string, unknown> })._studyOutputSources.has(sma)).toBe(false);
    chart.destroy();
  });
  it("publishes native output when the primary timeline has large gaps", async () => {
    const day = 86_400_000;
    const irregular = bars.map((bar, index) => index > 20 ? { ...bar, t: bar.t + 600 * day } : bar);
    const chart = new AtlasChart(createHost(), {
      feed: {
        loadBars: async (request) => ({ bars: irregular, requestId: request.requestId }),
      },
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    const id = chart.addStudy("volume");
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
    expect(chart.getStudyOutput(id)?.series).toHaveLength(1);
    chart.destroy();
  });

  it("hit-tests indicator price labels through neutral output", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("ema", { length: 20 });
    chart.updateStudyConfig(id, { labelsOnPriceScale: true });
    await vi.waitFor(() => expect(chart.getStudyPriceLabels().some((label) => label.studyId === id)).toBe(true));
    const layout = chart.layout;
    const label = chart.getStudyPriceLabels().find((item) => item.studyId === id);
    if (!layout || !label) throw new Error("expected a price label");
    const hit = chart.hitTestStudy({
      x: Math.min(layout.width - 8, layout.plotRight + 18),
      y: label.y,
    });
    expect(hit).toMatchObject({ studyId: id, plotId: "ema", plotType: "price-label", kind: "price-label" });
    chart.destroy();
  });

  it("keeps volume hit-testing inside the volume band", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("volume");
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
    const layout = chart.layout;
    if (!layout) throw new Error("expected layout");
    const top = chart.hitTestStudy({ x: layout.plotRight * 0.9, y: layout.main.top + layout.main.height * 0.1 });
    expect(top?.studyId).not.toBe(id);
    const band = chart.hitTestStudy({
      x: layout.plotRight * 0.9,
      y: layout.main.bottom - Math.max(2, layout.volumeHeight / 2),
    });
    expect(band?.studyId).toBe(id);
    chart.destroy();
  });

});
