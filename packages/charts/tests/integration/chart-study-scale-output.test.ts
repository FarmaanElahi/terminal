import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { generateDailyBars } from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const primary = generateDailyBars("NVDA", 120);
const spy = generateDailyBars("SPY", 120);

function feed(): ChartFeed {
  return {
    loadBars: async (request) => ({
      bars: request.symbol === "SPY" ? spy : primary,
      requestId: request.requestId,
    }),
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("study scale output integration", () => {
  it("creates one scale source per output element", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("macd");
    await vi.waitFor(() => expect(chart.getStudyOutput(id)).not.toBeNull());
    const scaleId = chart.getStudies().find((study) => study.id === id)?.scaleId ?? "";
    await vi.waitFor(() => {
      const scale = chart.paneScales.get(scaleId);
      expect(scale?.sources.some((source) => source.id.startsWith(`${id}:`))).toBe(true);
    });
    const studySources = chart.paneScales.get(scaleId)?.sources.filter((source) => source.id.startsWith(`${id}:`)) ?? [];
    expect(studySources).toHaveLength(3);
    expect(studySources.every((source) => source.domain === "price")).toBe(true);

    chart.updateStudyConfig(id, { plots: { histogram: { visible: false } } });
    await vi.waitFor(() => {
      const remaining = chart.paneScales.get(scaleId)?.sources.filter((source) => source.id.startsWith(`${id}:`)) ?? [];
      expect(remaining).toHaveLength(2);
    });
    chart.destroy();
  });

  it("maps Same % Compare sources into the primary raw domain while keeping output raw", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "same-percent")!;
    await vi.waitFor(() => {
      const output = chart.getStudyOutput(id);
      return output?.series.some((series) =>
        series.family === "value" && series.points[0]?.value != null
      ) === true;
    }, { timeout: 2_000 });
    await vi.waitFor(() => {
      const entry = chart.priceScale.sources.find((source) => source.id.startsWith(`${id}:`));
      expect(entry?.rawRange(chart.visible)).not.toBeNull();
    });
    const source = chart.priceScale.sources.find((entry) => entry.id.startsWith(`${id}:`));
    expect(source).toBeDefined();
    expect(chart.scaleMode).toBe("percent");
    const raw = chart.getStudyOutput(id)?.series[0];
    const firstRawPoint = raw?.family === "value"
      ? raw.points.find((point) => point.value !== null && point.time >= primary[chart.visible.from]!.t && point.time <= primary[chart.visible.to]!.t)
      : undefined;
    expect(firstRawPoint?.value).toBe(spy.find((bar) => bar.t === firstRawPoint?.time)?.c);
    const mappedFirst = source!.firstVisibleValue(chart.visible);
    expect(mappedFirst).toBeCloseTo(chart.priceScale.base ?? 0, 6);
    chart.destroy();
  });

  it("does not normalize Compare on a new scale and attaches volume to its hidden overlay", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "new-scale")!;
    await vi.waitFor(() => {
      const output = chart.getStudyOutput(id);
      return output?.series.some((series) =>
        series.family === "value" && series.points[0]?.value != null
      ) === true;
    }, { timeout: 2_000 });
    const studyScale = chart.getStudies().find((study) => study.id === id)?.scaleId;
    await vi.waitFor(() => {
      const entry = chart.paneScales.get(studyScale ?? "")?.sources.find((source) => source.id.startsWith(`${id}:`));
      expect(entry?.rawRange(chart.visible)).not.toBeNull();
    });
    const source = chart.paneScales.get(studyScale ?? "")?.sources.find((entry) => entry.id.startsWith(`${id}:`));
    expect(source).toBeDefined();
    const raw = chart.getStudyOutput(id)?.series[0];
    const firstRawPoint = raw?.family === "value"
      ? raw.points.find((point) => point.value !== null && point.time >= primary[chart.visible.from]!.t && point.time <= primary[chart.visible.to]!.t)
      : undefined;
    expect(source!.firstVisibleValue(chart.visible)).toBe(firstRawPoint?.value);

    const volume = chart.addStudy("volume");
    await vi.waitFor(() => expect(chart.getStudyOutput(volume)).not.toBeNull());
    const overlay = chart.paneLayout.panes.find((pane) => pane.main)?.overlayScales?.[volume];
    expect(overlay).toBeDefined();
    const volumeSources = chart.paneScales.get(overlay!.id)?.sources ?? [];
    expect(volumeSources.some((entry) => entry.id.startsWith(`${volume}:`) && entry.domain === "volume")).toBe(true);
    expect(chart.priceScale.sources.some((entry) => entry.id.startsWith(`${volume}:`))).toBe(false);
    chart.destroy();
  });
});
