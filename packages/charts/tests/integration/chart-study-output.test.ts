import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";
import { generateDailyBars } from "../../src/core/data.js";
import { STUDY_DEFINITIONS, resolveStudyColor } from "../../src/core/study-definitions.js";
import { effectiveStudyConfig } from "../../src/core/study-types.js";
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
    expect(chart.getStudyOutput(id)?.series).toHaveLength(2);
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

  it("applies input and plot style changes for every native indicator", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const failures: string[] = [];

    for (const definition of STUDY_DEFINITIONS) {
      if (definition.id === "compare") continue;
      const id = chart.addStudy(definition.id);
      await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
      const before = chart.getStudies().find((study) => study.id === id);
      if (!before) {
        failures.push(`${definition.id}: missing instance`);
        chart.removeStudy(id);
        continue;
      }
      const input = definition.inputs.find((item) => item.type === "number" || item.type === "boolean");
      let inputPatch: Record<string, string | number | boolean | null> | null = null;
      if (input?.type === "number") {
        const current = Number(before.inputs[input.id] ?? input.default ?? 0);
        const min = input.min ?? -Infinity;
        const max = input.max ?? Infinity;
        const step = input.step && input.step > 1 ? input.step : 1;
        const next = Math.min(max, Math.max(min, current + step));
        if (next !== current) inputPatch = { [input.id]: next };
      } else if (input?.type === "boolean") {
        inputPatch = { [input.id]: !(before.inputs[input.id] ?? input.default) };
      }
      if (inputPatch) chart.updateStudy(id, inputPatch);
      const plot = definition.plots[0];
      if (plot) {
        chart.updateStudyConfig(id, { plots: { [plot.id]: { color: "#ff0000" } } });
      }
      const after = chart.getStudies().find((study) => study.id === id);
      if (inputPatch && Object.entries(inputPatch).some(([key, value]) => after?.inputs[key] !== value)) {
        failures.push(`${definition.id}: input did not update`);
      }
      if (plot && after?.plots?.[plot.id]?.color !== "#ff0000") {
        failures.push(`${definition.id}: plot color did not update`);
      }
      chart.removeStudy(id);
    }

    expect(failures).toEqual([]);
    chart.destroy();
  });

  it("keeps a band study visible through no-scale updates and applies plot color", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("volume");
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());

    chart.pinStudyScale(id, null);
    chart.updateStudyConfig(id, {
      noScale: false,
      plots: { volume: { color: "#ff0000" } },
    });

    await vi.waitFor(() => {
      expect(chart.getStudies().find((study) => study.id === id)?.scaleId).not.toBeNull();
      expect(chart.layout?.volumeHeight ?? 0).toBeGreaterThan(0);
    });
    const scene = (chart as unknown as {
      _studyOutputSources: Map<string, { source: { paintScene: () => { layers: Array<{ family: string; element: { style?: { color?: string } } }> } } }>;
    })._studyOutputSources.get(id)?.source.paintScene();
    const valueLayer = scene?.layers.find((layer) => layer.family === "value");
    expect(valueLayer?.element.style?.color).toBe("#ff0000");
    chart.destroy();
  });

  it("renders a main-pane volume study in its new pane after moving", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("volume");
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());

    const readPlacement = () => {
      const instance = chart.studyInstances.find((study) => study.id === id);
      const scene = (chart as unknown as {
        _studyOutputSources: Map<string, { source: { paintScene: () => { layers: Array<{ family: string; paneId: string; scaleId: string | null }> } } }>;
      })._studyOutputSources.get(id)?.source.paintScene();
      return {
        instance,
        valueLayers: scene?.layers.filter((layer) => layer.family === "value") ?? [],
      };
    };

    chart.updateStudyConfig(id, { pane: "separate", scale: "volume", noScale: false });
    await vi.waitFor(() => {
      const { instance, valueLayers } = readPlacement();
      expect(instance?.pane).toBe("separate");
      expect(instance?.paneId).not.toBe("main");
      expect(valueLayers).toHaveLength(2);
      expect(valueLayers.every((layer) => layer.paneId === instance?.paneId)).toBe(true);
      expect(valueLayers.every((layer) => layer.scaleId === instance?.scaleId)).toBe(true);
    });
    const firstMove = readPlacement().instance!;
    const firstPaneId = firstMove.paneId!;
    const firstScaleId = firstMove.scaleId!;
    expect(chart.layout?.volumeHeight).toBe(0);
    expect(chart.paneLayout.panes.find((pane) => pane.id === firstPaneId)?.scales)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: firstScaleId, domain: "volume" })]));
    const volumeControl = chart.getPaneScaleControls().find((control) => control.paneId === firstPaneId);
    expect(volumeControl?.canLog).toBe(true);
    expect(volumeControl?.log).toBe(false);
    expect(chart.togglePaneLogScale(firstPaneId)).toBe(true);
    expect(chart.getPaneScaleControls().find((control) => control.paneId === firstPaneId)?.log).toBe(true);
    expect(chart.paneScales.get(firstScaleId)?.mode).toBe("log");
    expect(chart.togglePaneLogScale(firstPaneId)).toBe(true);
    expect(chart.paneScales.get(firstScaleId)?.mode).toBe("normal");

    chart.moveStudyToNewPane(id, "below");
    await vi.waitFor(() => {
      const { instance, valueLayers } = readPlacement();
      expect(instance?.pane).toBe("separate");
      expect(valueLayers).toHaveLength(2);
      expect(valueLayers.every((layer) => layer.paneId === instance?.paneId)).toBe(true);
      expect(valueLayers.every((layer) => layer.scaleId === instance?.scaleId)).toBe(true);
    });

    chart.updateStudyConfig(id, { pane: "main", scale: "volume" });
    await vi.waitFor(() => {
      const { instance, valueLayers } = readPlacement();
      expect(instance?.pane).toBe("main");
      expect(instance?.paneId).toBe("main");
      expect(valueLayers).toHaveLength(2);
      expect(valueLayers.every((layer) => layer.paneId === `volume-band:${id}`)).toBe(true);
      expect(valueLayers.every((layer) => layer.scaleId === instance?.scaleId)).toBe(true);
      expect(chart.layout?.volumeHeight ?? 0).toBeGreaterThan(0);
    });
    chart.destroy();
  });

  it("runtime plot styles win over persisted output styles", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("sma", { length: 20 });
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
    const elementId = chart.getStudyOutput(id)?.series[0]?.id;
    expect(elementId).toBeTruthy();
    const instance = (chart as unknown as { studyInstances: Array<{
      id: string;
      outputStyles?: Record<string, { color?: string }>;
    }> }).studyInstances.find((study) => study.id === id);
    if (!instance || !elementId) throw new Error("missing study instance");
    instance.outputStyles = { [elementId]: { color: "#0000ff" } };
    chart.updateStudyConfig(id, { plots: { sma: { color: "#ff0000" } } });
    await vi.waitFor(() => {
      const scene = (chart as unknown as {
        _studyOutputSources: Map<string, { source: { paintScene: () => { layers: Array<{ family: string; element: { style?: { color?: string } } }> } } }>;
      })._studyOutputSources.get(id)?.source.paintScene();
      expect(scene?.layers.find((layer) => layer.family === "value")?.element.style?.color).toBe("#ff0000");
    });
    chart.destroy();
  });

  it("re-evaluates native inputs and plot color immediately", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("sma", { length: 5 });
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
    const readValues = (): (number | null)[] => {
      const series = chart.getStudyOutput(id)?.series.find((entry) =>
        entry.id === "sma" || entry.key === "sma" || entry.family === "value"
      );
      return series?.family === "value" ? series.points.slice(-3).map((point) => point.value) : [];
    };
    const before = readValues();

    chart.updateStudy(id, { length: 20 });
    await vi.waitFor(() => expect(readValues()).not.toEqual(before));
    chart.updateStudyConfig(id, { plots: { sma: { color: "#ff0000" } } });
    await vi.waitFor(() => {
      const scene = (chart as unknown as {
        _studyOutputSources: Map<string, { source: { paintScene: () => { layers: Array<{ family: string; element: { style?: { color?: string } } }> } } }>;
      })._studyOutputSources.get(id)?.source.paintScene();
      expect(scene?.layers.find((layer) => layer.family === "value")?.element.style?.color).toBe("#ff0000");
    });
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

  it("rotates new indicator colors away from plots already on the chart", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const ids = [
      chart.addStudy("ema", { length: 8 }),
      chart.addStudy("ema", { length: 21 }),
      chart.addStudy("ema", { length: 55 }),
    ];
    const colors = ids.map((id) => {
      const instance = chart.studyInstances.find((item) => item.id === id)!;
      const definition = STUDY_DEFINITIONS.find((item) => item.id === instance.type)!;
      const config = effectiveStudyConfig(instance, definition);
      const plot = Object.values(config.plots).find((item) => item.visible !== false)!;
      return resolveStudyColor(chart.theme, plot.color);
    });
    expect(new Set(colors).size).toBe(3);
    expect(colors).not.toContain("#000000");

    const bands = chart.addStudy("bollinger");
    const bandInstance = chart.studyInstances.find((item) => item.id === bands)!;
    const bandDefinition = STUDY_DEFINITIONS.find((item) => item.id === "bollinger")!;
    const bandConfig = effectiveStudyConfig(bandInstance, bandDefinition);
    expect(bandConfig.plots.upper?.color).toBe(bandConfig.plots.lower?.color);
    expect(bandConfig.plots.middle?.color).not.toBe(bandConfig.plots.upper?.color);
    chart.destroy();
  });
});
