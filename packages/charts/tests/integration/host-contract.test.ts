import { beforeEach, describe, expect, it } from "vitest";

import { ATLAS_CHART_API_VERSION, AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { createDrawing } from "../../src/core/drawings.js";
import type { Bar } from "../../src/core/types.js";
import { FakeStorage, createHost, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function snapshotFeed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
  };
}

function deferredFeed(): { feed: ChartFeed; resolve: (value: Bar[]) => void } {
  let resolveLoad: ((value: Bar[]) => void) | null = null;
  const pending = new Promise<Bar[]>((resolve) => {
    resolveLoad = resolve;
  });
  return {
    feed: {
      loadBars: async (request) => ({ bars: await pending, requestId: request.requestId }),
    },
    resolve: (value: Bar[]) => resolveLoad?.(value),
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("AtlasChart host contract", () => {
  it("provides a synchronous state snapshot before and after readiness", async () => {
    const deferred = deferredFeed();
    const chart = new AtlasChart(createHost(), {
      feed: deferred.feed,
      symbol: "NVDA",
      timeframe: "1D",
    });

    const before = chart.getState();
    expect(before.ready).toBe(false);
    expect(before.readyState).toBe("loading");
    expect(before.loading).toBe(true);
    expect(before.symbol).toBe("NVDA");
    expect(before.timeframe).toBe("1D");
    expect(before.chartType).toBe("candle");
    expect(before.theme).toBe("dark");
    expect(before.legend).toBeNull();
    expect(before.panes.layout.panes.length).toBeGreaterThan(0);
    expect(before.persistence.enabled).toBe(false);
    expect(before.capabilities.studies.length).toBe(41);
    expect(before.capabilities.drawingTools.length).toBe(14);
    expect(before.capabilities.chartTypes.length).toBe(20);
    expect(before.capabilities.customStudies).toBe(false);

    deferred.resolve(bars);
    await chart.whenReady();

    const after = chart.getState();
    expect(after.ready).toBe(true);
    expect(after.readyState).toBe("ready");
    expect(after.loading).toBe(false);
    expect(after.legend).not.toBeNull();
    expect(after.legend?.symbol).toBe("NVDA");
    expect(after.status.bars).toBe(bars.length);
    expect(after.status.symbol).toBe("NVDA");
    expect(after.viewport.to).toBeGreaterThanOrEqual(0);
    expect(after.panes.layout.version).toBe(1);
    expect(after.panes.scaleControls.length).toBeGreaterThan(0);
    expect(chart.getBars()).toHaveLength(bars.length);

    const barSnapshot = chart.getBars();
    (barSnapshot[0] as Bar).c = -1;
    expect(chart.getBars()[0]?.c).not.toBe(-1);

    chart.destroy();
  });

  it("delivers on() events and removes only the unsubscribed handler", async () => {
    const chart = new AtlasChart(createHost(), { feed: snapshotFeed() });
    await chart.whenReady();

    const seen: string[] = [];
    const offA = chart.on("tool", (tool) => seen.push(`a:${tool}`));
    const offB = chart.on("tool", (tool) => seen.push(`b:${tool}`));

    chart.setTool("trendline");
    expect(seen).toEqual(["a:trendline", "b:trendline"]);

    offA();
    offA();
    chart.setTool("cursor");
    expect(seen).toEqual(["a:trendline", "b:trendline", "b:cursor"]);

    offB();
    chart.setTool("arrow");
    expect(seen).toEqual(["a:trendline", "b:trendline", "b:cursor"]);

    chart.destroy();
  });

  it("exposes capability and catalog counts and metadata-only entries", async () => {
    const chart = new AtlasChart(createHost(), { feed: snapshotFeed() });
    await chart.whenReady();

    expect(chart.version()).toBe(ATLAS_CHART_API_VERSION);
    expect(chart.getCapabilities()).toMatchObject({
      panes: true,
      compare: true,
      replay: true,
      alerts: false,
      customStudies: false,
    });
    expect(chart.getCapabilities().timeframes).toContain("1D");

    const studies = chart.getStudyCatalog();
    expect(studies).toHaveLength(41);
    const sma = studies.find((study) => study.id === "sma");
    expect(sma).toBeDefined();
    expect(sma?.inputs.length).toBeGreaterThan(0);
    expect(sma?.plots.length).toBeGreaterThan(0);
    expect("calculate" in (sma ?? {})).toBe(false);

    const tools = chart.getDrawingTools();
    expect(tools).toHaveLength(14);
    expect(tools.find((tool) => tool.type === "trendline")?.capabilities.line).toBe(true);
    expect(tools.find((tool) => tool.type === "rect")?.settingsTabs).toContain("style");

    expect(chart.getChartTypes()).toHaveLength(20);
    expect(chart.getShortcuts().length).toBeGreaterThan(0);
    expect(chart.getShortcuts().every((shortcut) => shortcut.keys.length > 0)).toBe(true);

    chart.destroy();
  });

  it("exposes the drawing editor sub-API without top-level session methods", async () => {
    const chart = new AtlasChart(createHost(), { feed: snapshotFeed() });
    await chart.whenReady();

    const drawing = createDrawing("hline", [{ t: bars[5]?.t ?? 0, price: bars[5]?.c ?? 0 }]);
    const id = chart.addDrawing(drawing);

    expect(chart.editor.begin(id)).toBe(true);
    expect(chart.editor.preview({ color: "#abcdef" })).toBe(true);
    expect(chart.editor.bounds()).not.toBeNull();
    expect(chart.editor.pointAt(id)).not.toBeNull();
    expect(chart.editor.commit()).toBe(true);
    expect(chart.getDrawings().find((item) => item.id === id)?.color).toBe("#abcdef");

    expect(chart.editor.begin(id)).toBe(true);
    expect(chart.editor.preview({ color: "#123456" })).toBe(true);
    expect(chart.editor.cancel()).toBe(true);
    expect(chart.getDrawings().find((item) => item.id === id)?.color).toBe("#abcdef");

    chart.destroy();
  });

  it("is idempotent on destroy and emits no events afterward", async () => {
    const chart = new AtlasChart(createHost(), { feed: snapshotFeed() });
    await chart.whenReady();

    let settingsEvents = 0;
    chart.on("settings", () => {
      settingsEvents += 1;
    });

    chart.destroy();
    chart.setTheme("light");
    chart.destroy();

    expect(settingsEvents).toBe(0);
    expect(chart.getState().readyState).toBe("destroyed");
  });

  it("makes persistence opt-in and preserves an explicit key", async () => {
    const storage = new FakeStorage();
    const chart = new AtlasChart(createHost(), {
      feed: snapshotFeed(),
      persistence: { storage, key: "chart:test" },
    });
    await chart.whenReady();

    expect(chart.getState().persistence).toEqual({ enabled: true, key: "chart:test" });
    chart.destroy();

    expect(storage.getItem("chart:test")).not.toBeNull();
    expect(storage.getItem("chart:test:state")).not.toBeNull();
  });

  it("does not read or write storage by default", async () => {
    const dom = installFakeDom();
    const chart = new AtlasChart(createHost(), { feed: snapshotFeed() });
    await chart.whenReady();

    expect(chart.getState().persistence).toEqual({ enabled: false, key: null });
    chart.destroy();

    expect(dom.window.localStorage.length).toBe(0);
  });
});
