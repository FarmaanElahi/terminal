import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "@terminal/charts";
import type { ChartFeed } from "@terminal/charts";
import type { Bar } from "@terminal/charts/core";
import { createHost, installFakeDom } from "../../charts/tests/helpers/fake-dom.js";
import { PineEngine } from "../src/PineEngine.js";

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return { loadBars: async (request) => ({ bars, requestId: request.requestId }) };
}

const source = `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(5, "Length")
plot(ta.sma(close, len), "SMA")
`;

beforeEach(() => {
  installFakeDom();
});

function plotValues(
  evaluation: ReturnType<AtlasChart["getStudyEvaluations"]>[number] | undefined,
  plotId: string | undefined,
): (number | null)[] {
  if (!plotId) return [];
  const series = evaluation?.output?.series.find((item) => item.family === "value" && item.key === plotId);
  return series?.family === "value" ? series.points.map((point) => point.value) : [];
}

describe("PineEngine chart integration", () => {
  it("registers a Pine script reference and renders its model through Atlas", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
    });
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({
      reference: { engine: "pine", scriptId: "pine-sma", revision: "1" },
    });
    await vi.waitFor(() => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      const plotId = evaluation?.definition.plots.find((plot) => plot.title === "SMA")?.id;
      expect(plotId).toBeDefined();
      expect(plotValues(evaluation, plotId)).toHaveLength(bars.length);
      const output = chart.getStudyOutput(id);
      expect(output?.series.some((series) => series.title === "SMA")).toBe(true);
    });
    const record = chart.getIndicatorRecord(id);
    expect(record?.kind).toBe("script");
    expect(chart.getStudyCatalog().find((entry) => entry.engine === "pine")?.kind).toBe("script");
    chart.destroy();
  });

  it("recomputes a Pine study for updated and appended realtime bars", async () => {
    const realtimeSource = `//@version=6
indicator("Realtime Pine", overlay=true)
plot(close, "Close")
`;
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: realtimeSource }),
      streamIntervalMs: 20,
    });
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "pine", scriptId: "pine-realtime" } });
    const plotId = () => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      return evaluation?.definition.plots.find((plot) => plot.title === "Close")?.id;
    };
    await vi.waitFor(() => {
      const idOfPlot = plotId();
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      const values = plotValues(evaluation, idOfPlot);
      expect(values?.at(-1)).toBeCloseTo(bars.at(-1)!.c);
    }, { timeout: 5_000, interval: 25 });

    const latest = bars.at(-1)!;
    const replaced = { ...latest, c: latest.c + 7, h: latest.h + 7 };
    chart.updateBar(replaced);
    await vi.waitFor(() => {
      const idOfPlot = plotId();
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      const values = plotValues(evaluation, idOfPlot);
      expect(values).toHaveLength(bars.length);
      expect(values?.at(-1)).toBeCloseTo(replaced.c);
    }, { timeout: 5_000, interval: 25 });

    const appended = {
      t: latest.t + 86_400_000,
      o: replaced.c,
      h: replaced.c + 2,
      l: replaced.c - 2,
      c: replaced.c + 1,
      v: 5_000,
    };
    chart.appendBar(appended);
    await vi.waitFor(() => {
      const idOfPlot = plotId();
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      const values = plotValues(evaluation, idOfPlot);
      expect(values).toHaveLength(bars.length + 1);
      expect(values?.at(-1)).toBeCloseTo(appended.c);
    }, { timeout: 5_000, interval: 25 });
    chart.destroy();
  });

  it("streams a secondary request.security series through the host feed", async () => {
    const secondarySource = `//@version=6
indicator("Secondary stream", overlay=true)
other = request.security("SPY", "1D", close)
plot(other, "SPY")
`;
    let spyBars: Bar[] = bars.map((bar, index) => ({
      ...bar,
      o: 200 + index,
      h: 202 + index,
      l: 198 + index,
      c: 201 + index,
    }));
    const secondaryFeed: ChartFeed = {
      loadBars: async (request) => {
        return {
          bars: request.symbol === "SPY" ? spyBars : bars,
          requestId: request.requestId,
        };
      },
    };
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: secondarySource }),
      streamIntervalMs: 20,
    });
    const chart = new AtlasChart(createHost(), {
      feed: secondaryFeed,
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "pine", scriptId: "pine-secondary" } });
    const plotValue = () => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      const plotId = evaluation?.definition.plots.find((plot) => plot.title === "SPY")?.id;
      return plotId ? plotValues(evaluation, plotId).at(-1) : null;
    };
    await vi.waitFor(() => {
      expect(plotValue()).toBeCloseTo(spyBars.at(-1)!.c);
    }, { timeout: 5_000, interval: 25 });

    const firstNextTime = bars.at(-1)!.t + 86_400_000;
    const secondNextTime = firstNextTime + 86_400_000;
    spyBars = [
      ...spyBars,
      { t: firstNextTime, o: 900, h: 1_001, l: 899, c: 900, v: 1_000 },
    ];
    chart.pushBar({ t: firstNextTime, o: 130, h: 131, l: 129, c: 130, v: 1_000 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    spyBars = [
      ...spyBars,
      { t: secondNextTime, o: 1_000, h: 1_001, l: 999, c: 1_000, v: 1_000 },
    ];
    chart.pushBar({ t: secondNextTime, o: 131, h: 132, l: 130, c: 131, v: 1_000 });
    await vi.waitFor(() => {
      // lookahead_off reads the last completed secondary bar.
      expect(plotValue()).toBeCloseTo(900);
    }, { timeout: 5_000, interval: 25 });
    chart.destroy();
  }, 20_000);

  it("renders Pine fills, levels, markers, and drawings through the chart schema", async () => {
    const outputSource = `//@version=6
indicator("Outputs", overlay=true)
a = plot(close, "Close")
b = plot(open, "Open")
fill(a, b, color.new(color.blue, 80))
hline(100, "Level")
plotshape(close > open, "Up", shape.triangleup, location.abovebar, color.green)
label.new(bar_index, high, "Label")
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: outputSource }) });
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "pine", scriptId: "pine-outputs" } });
    await vi.waitFor(() => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      expect(evaluation?.definition.fills?.length).toBeGreaterThan(0);
      const output = chart.getStudyOutput(id);
      expect(output?.overlays.some((overlay) => overlay.family === "priceLine")).toBe(true);
      expect(output?.overlays.some((overlay) => overlay.family === "fill")).toBe(true);
      expect(output?.drawings.some((drawing) => drawing.family === "label")).toBe(true);
    });
    chart.destroy();
  });
});
