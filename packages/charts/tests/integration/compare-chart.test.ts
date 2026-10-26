import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { generateDailyBars } from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const primary = generateDailyBars("NVDA", 320);
const secondary = generateDailyBars("SPY", 320);

function compareFeed(overrides: Partial<Record<string, readonly Bar[]>> = {}): ChartFeed {
  return {
    loadBars: async (request) => ({
      bars: overrides[request.symbol] ?? (request.symbol === "SPY" ? secondary : primary),
      requestId: request.requestId,
    }),
  };
}

async function waitFor(predicate: () => boolean, timeout = 1_000): Promise<void> {
  const start = Date.now();
  while (!predicate() && Date.now() - start < timeout) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(predicate()).toBe(true);
}

beforeEach(() => {
  installFakeDom();
});

describe("Compare chart source", () => {
  it("hydrates a secondary series and aligns it to the primary timestamps", async () => {
    const chart = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "new-scale");
    expect(id).toBeTruthy();
    await waitFor(() => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      return !!seriesMap(evaluation).compare?.values?.some((value) => value != null);
    });
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(seriesMap(evaluation).compare?.values).toHaveLength(primary.length);
    expect(seriesMap(evaluation).compare?.values?.[0]).toBe(secondary[0]?.c);
    chart.destroy();
  });

  it("uses a main-scale percent lease for Same % and restores the prior mode", async () => {
    const chart = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    expect(chart.scaleMode).toBe("linear");
    const first = chart.addCompare("SPY", "same-percent");
    expect(chart.scaleMode).toBe("percent");
    expect(chart.priceScale.mode).toBe("percent");
    const second = chart.addCompare("AAPL", "same-percent");
    expect(chart.scaleMode).toBe("percent");
    chart.removeStudy(first!);
    expect(chart.scaleMode).toBe("percent");
    expect(chart.priceScale.mode).toBe("percent");
    chart.removeStudy(second!);
    expect(chart.scaleMode).toBe("linear");
    expect(chart.priceScale.mode).toBe("normal");
    chart.destroy();
  });

  it("maps Same % Compare into the primary percentage domain", async () => {
    const flat = primary.map((bar) => ({ ...bar, o: 100, h: 100, l: 100, c: 100 }));
    const chart = new AtlasChart(createHost(), {
      feed: compareFeed({ SPY: flat }),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "same-percent");
    await waitFor(() => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      return (seriesMap(evaluation).compare?.values?.filter((value) => value != null).length ?? 0) > 0;
    });
    const values = seriesMap(chart.getStudyEvaluations()
      .find((item) => item.instance.id === id)).compare?.values?.filter((value): value is number => value != null) ?? [];
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => value === 100)).toBe(true);
    expect(chart.scaleMode).toBe("percent");
    const distinct = new Set(values.map((value) => value.toFixed(6)));
    expect(distinct.size).toBe(1);
    chart.destroy();
  });

  it("releases the Same % lease when Compare moves to a new scale", async () => {
    const chart = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "same-percent");
    expect(chart.scaleMode).toBe("percent");
    expect(chart.createStudyScale(id!, "right", "price")).toBe(true);
    const study = chart.getStudies().find((item) => item.id === id);
    expect(study?.scaleId).not.toBe("scale-main-price");
    expect(chart.scaleMode).toBe("linear");
    expect(chart.priceScale.mode).toBe("normal");
    chart.destroy();
  });

  it("restores the Same % lease metadata through chart persistence", async () => {
    const first = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await first.whenReady();
    const id = first.addCompare("SPY", "same-percent");
    const study = first.getStudies().find((item) => item.id === id);
    first.destroy();

    const restored = new AtlasChart(createHost(), {
      feed: compareFeed(),
      symbol: "NVDA",
      timeframe: "1D",
      studyInstances: study ? [study] : [],
    });
    await restored.whenReady();
    expect(restored.scaleMode).toBe("percent");
    expect(restored.getStudies().find((item) => item.id === id)).toBeDefined();
    restored.removeStudy(id!);
    expect(restored.scaleMode).toBe("linear");
    restored.destroy();
  });

  it("creates a new price scale in the main pane and cleans it up", async () => {
    const chart = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const mainBefore = chart.getPaneLayout().panes.find((pane) => pane.main);
    const id = chart.addCompare("SPY", "new-scale");
    const study = chart.getStudies().find((item) => item.id === id);
    const mainAfter = chart.getPaneLayout().panes.find((pane) => pane.main);
    expect(mainAfter?.scales).toHaveLength((mainBefore?.scales.length ?? 0) + 1);
    expect(study?.scaleId).not.toBe(mainBefore?.scales[0]?.id);
    expect(chart.scaleMode).toBe("linear");
    chart.removeStudy(id!);
    const cleaned = chart.getPaneLayout().panes.find((pane) => pane.main);
    expect(cleaned?.scales).toHaveLength(mainBefore?.scales.length ?? 1);
    chart.destroy();
  });

  it("creates a new pane and removes it with the Compare source", async () => {
    const chart = new AtlasChart(createHost(), { feed: compareFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const before = chart.getPaneLayout().panes.length;
    const id = chart.addCompare("SPY", "new-pane");
    expect(chart.getPaneLayout().panes.length).toBe(before + 1);
    const study = chart.getStudies().find((item) => item.id === id);
    expect(study?.paneId).not.toBe("main");
    chart.removeStudy(id!);
    expect(chart.getPaneLayout().panes).toHaveLength(before);
    chart.destroy();
  });

  it("does not refetch the primary series for same-symbol Compare", async () => {
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => ({
      bars: request.symbol === "SPY" ? secondary : primary,
      requestId: request.requestId,
    }));
    const chart = new AtlasChart(createHost(), {
      feed: { loadBars },
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    loadBars.mockClear();
    const id = chart.addCompare("NVDA", "new-scale");
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values.length === primary.length && values[0] === primary[0]?.c;
    });
    expect(loadBars).not.toHaveBeenCalled();
    chart.destroy();
  });

  it("blanks stale Compare output during a delayed config-reset reload and rehydrates fresh data", async () => {
    let secondaryBars = secondary;
    let releasePrimary: (() => void) | undefined;
    const feed: ChartFeed = {
      loadBars: async (request) => {
        if (request.firstDataRequest && releasePrimary !== undefined) {
          await new Promise<void>((resolve) => { releasePrimary = resolve; });
        }
        return {
          bars: request.symbol === "SPY" ? secondaryBars : primary,
          requestId: request.requestId,
        };
      },
      timeframeConfig: { supportedTimeframes: ["1D"] },
    };
    const chart = new AtlasChart(createHost(), { feed, symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "new-scale");
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === secondary[0]?.c;
    });
    secondaryBars = secondary.map((bar) => ({ ...bar, c: bar.c + 50 }));
    feed.timeframeConfig = { supportedTimeframes: ["1D", "5m"] };
    releasePrimary = () => {};
    chart.refreshTimeframeConfig();
    const release = releasePrimary;
    releasePrimary = undefined;
    release!();
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === secondaryBars[0]?.c;
    }, 2_000);
    chart.destroy();
  });

  it("invalidates chart-local Compare data when the provider resets", async () => {
    let reset: (() => void) | undefined;
    const feed: ChartFeed = {
      loadBars: async (request) => ({
        bars: request.symbol === "SPY" ? secondary : primary,
        requestId: request.requestId,
      }),
      subscribeBars: (subscription) => {
        reset = subscription.onResetCacheNeeded;
        return () => {};
      },
    };
    const chart = new AtlasChart(createHost(), { feed, symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addCompare("NVDA", "new-scale");
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === primary[0]?.c;
    });
    expect((chart as unknown as { _compareSeries?: unknown })._compareSeries).toBeUndefined();
    reset!();
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === primary[0]?.c;
    });
    chart.destroy();
  });

  it("uses a fresh hydration budget when the Compare symbol changes", async () => {
    const qqq = generateDailyBars("QQQ", 320);
    const chart = new AtlasChart(createHost(), {
      feed: compareFeed({ QQQ: qqq }),
      symbol: "NVDA",
      timeframe: "1D",
      studyData: { maxRequestsPerRun: 1 },
    });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "new-scale");
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === secondary[0]?.c;
    });
    chart.updateStudy(id!, { symbol: "QQQ" });
    await waitFor(() => {
      const values = seriesMap(chart.getStudyEvaluations().find((item) => item.instance.id === id)).compare?.values ?? [];
      return values[0] === qqq[0]?.c;
    }, 2_000);
    chart.destroy();
  });

  it("skips missing secondary bars instead of treating them as zero", async () => {
    const shifted = secondary.map((bar) => ({ ...bar, t: bar.t + 1 }));
    const chart = new AtlasChart(createHost(), {
      feed: compareFeed({ SPY: shifted }),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    const id = chart.addCompare("SPY", "new-scale");
    await waitFor(() => {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      return !!seriesMap(evaluation).compare?.values;
    });
    const values = seriesMap(chart.getStudyEvaluations()
      .find((item) => item.instance.id === id)).compare?.values ?? [];
    expect(values.length).toBe(primary.length);
    expect(values.every((value) => value == null)).toBe(true);
    expect(values).not.toContain(0);
    chart.destroy();
  });
});
