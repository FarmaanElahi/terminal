import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type {
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  PreparedScript,
  ScriptingEngine,
  ScriptStudySchema,
  ScriptTrade,
} from "../../src/core/script-engine.js";
import type { StudyOutputDraft } from "../../src/core/study-model/types.js";
import type { StudyInputSchema } from "../../src/core/study-types.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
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

const studyInputs: StudyInputSchema[] = [
  { id: "length", label: "Length", type: "number", default: 2 },
];
const schema = {
  id: "fake-script",
  name: "Fake Script",
  shortName: "FAKE",
  category: "custom" as const,
  inputs: studyInputs,
  plots: [{ id: "line", title: "Line", type: "line" as const, color: "series" }],
  pane: "main" as const,
  scale: "price" as const,
  warmup: 0,
};

function scriptOutput(
  values: readonly number[],
  sourceBars: readonly Bar[],
  meta: { title: string; shortTitle?: string },
  tradeOutputs: StudyOutputDraft["trades"] = [],
): StudyOutputDraft {
  const startTime = sourceBars[0]!.t;
  const endTime = sourceBars[sourceBars.length - 1]!.t;
  return {
    contractVersion: "atlas.study-output/1",
    meta: { title: meta.title, ...(meta.shortTitle ? { shortTitle: meta.shortTitle } : {}), overlay: true, legend: true },
    barSpace: {
      startIndex: 0,
      endIndex: Math.max(0, values.length - 1),
      startTime,
      endTime,
      intervalMs: sourceBars[1]!.t - sourceBars[0]!.t,
      chartBarCount: values.length,
      completeness: "complete",
    },
    series: [{
      id: "line",
      key: "line",
      title: "Line",
      pane: "price",
      scale: "auto",
      family: "value",
      render: "line",
      points: values.map((value, index) => ({ time: sourceBars[index]!.t, value })),
      style: { color: "#2962ff", width: 1.5, lineStyle: "solid" },
    }],
    markers: [],
    overlays: [],
    drawings: [],
    barColors: [],
    trades: tradeOutputs,
    profiles: [],
  };
}

class FakeEngine implements ScriptingEngine {
  readonly language = "fake";
  readonly capabilities = { streaming: false, visibleRange: true, inputs: true };
  readonly sessions: ExecutionSession[] = [];
  readonly prepareCalls: string[] = [];
  readonly requests: ExecutionRequest[] = [];
  readonly fetchedSeries: Bar[][] = [];
  fetchPrimary = false;
  modelStudy: ScriptStudySchema | null = null;
  modelTrades: readonly ScriptTrade[] | undefined;

  async prepare(reference: { engine: string; scriptId: string }, instanceId: string): Promise<PreparedScript> {
    this.prepareCalls.push(instanceId);
    return {
      language: this.language,
      reference: { ...reference, engine: this.language },
      inputs: [{ key: "length", title: "Length", type: "int", defval: 2 }],
      meta: { title: "Fake Script", shorttitle: "FAKE", overlay: true },
      reactsToViewport: true,
      token: { source: reference.scriptId },
      study: schema,
    };
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    this.requests.push(request);
    if (this.fetchPrimary) {
      void request.fetchSeries?.("NVDA", "1D", { limit: 2 }).then((bars) => {
        this.fetchedSeries.push([...bars]);
      });
    }
    let stopped = false;
    const emit = (): void => {
      if (stopped) return;
      const currentBars = request.getBars?.() ?? request.bars;
      const study = this.modelStudy ?? request.prepared.study;
      handlers.onOutput?.(scriptOutput(currentBars.map((bar) => bar.c), currentBars, {
        title: study.name,
        shortTitle: study.shortName,
      }, this.modelTrades?.flatMap((trade, index) => [
        { id: `trade-${index}-entry`, time: trade.entryTime, price: trade.entryPrice, side: "buy" as const, kind: "entry" as const, qty: trade.qty, tradeId: `trade-${index}` },
        ...(trade.exitTime !== undefined && trade.exitPrice !== undefined
          ? [{ id: `trade-${index}-exit`, time: trade.exitTime, price: trade.exitPrice, side: "sell" as const, kind: "exit" as const, qty: trade.qty, tradeId: `trade-${index}` }]
          : []),
      ]) ?? []));
    };
    const session: ExecutionSession = {
      stop: vi.fn(() => {
        stopped = true;
      }),
      update: vi.fn(emit),
      setVisibleRange: vi.fn(),
      notifyBars: vi.fn(emit),
      getContext: async () => null,
    };
    this.sessions.push(session);
    queueMicrotask(emit);
    return session;
  }
}

beforeEach(() => {
  installFakeDom();
});

function scriptLineValues(evaluation: ReturnType<AtlasChart["getStudyEvaluations"]>[number] | undefined): (number | null)[] {
  const series = evaluation?.output?.series.find((item) => item.family === "value" && item.key === "line");
  return series?.family === "value" ? series.points.map((point) => point.value) : [];
}

describe("chart script engine host", () => {
  it("can refine the study schema from the first script model", async () => {
    const engine = new FakeEngine();
    engine.modelStudy = { ...schema, name: "Refined Script", ...(schema.plots ? { plots: [...schema.plots] } : {}) };
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await vi.waitFor(() => {
      const record = chart.getIndicatorRecord(id);
      expect(record?.kind).toBe("script");
    });
    expect(chart.getStudyCatalog().find((entry) => entry.id === `script:fake:fake-script`)?.name).toBe("Refined Script");
    chart.destroy();
  });

  it("renders a script study through the existing evaluation pipeline", async () => {
    const engine = new FakeEngine();
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({
      reference: { engine: "fake", scriptId: "fake-script" },
      inputs: { length: 5 },
    });
    await Promise.resolve();
    await Promise.resolve();

    const record = chart.getIndicatorRecord(id);
    expect(record?.kind).toBe("script");
    if (record?.kind !== "script") throw new Error("expected script record");
    expect(record.reference.scriptId).toBe("fake-script");
    expect(record.prepared?.study.id).toBe("fake-script");
    expect(chart.studyInstances.map((instance) => instance.id)).toContain(id);
    const catalogEntry = chart.getStudyCatalog().find((entry) => entry.id === record.instance.type);
    expect(catalogEntry?.kind).toBe("script");
    expect(catalogEntry?.engine).toBe("fake");
    expect(catalogEntry?.capabilities?.visibleRange).toBe(true);
    expect(chart.getCapabilities().customStudies).toBe(true);
    expect(chart.getCapabilities().scriptEngines).toContain("fake");
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(scriptLineValues(evaluation)).toEqual(bars.map((bar) => bar.c));
    expect(evaluation && "calculate" in evaluation.definition).toBe(false);
    chart.destroy();
  });

  it("keeps strategy fills on the script evaluation for the renderer", async () => {
    const engine = new FakeEngine();
    engine.modelTrades = [{
      entryTime: bars[2]!.t,
      entryPrice: bars[2]!.c,
      side: "long",
      qty: 1,
      exitTime: bars[7]!.t,
      exitPrice: bars[7]!.c,
      pnl: 5,
    }];
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await vi.waitFor(() => {
      expect(chart.getStudyOutput(id)?.trades).toHaveLength(2);
    });
    expect(chart.getStudyOutput(id)?.trades[0]).toMatchObject({ side: "buy", kind: "entry", qty: 1 });
    expect(chart.getStudyOutput(id)?.trades[1]).toMatchObject({ side: "sell", kind: "exit", qty: 1 });
    chart.destroy();
  });

  it("persists the script reference rather than source or tokens", async () => {
    const engine = new FakeEngine();
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" }, props: { length: 9 } });
    chart.updateStudyProps((chart.studyInstances[0]!).id, { length: 11 });
    const document = JSON.parse(chart.exportStateString());
    const study = document.studies.find((item: { definitionId: string }) => item.definitionId.startsWith("script:"));
    expect(study?.script).toEqual({ engine: "fake", scriptId: "fake-script" });
    expect(study?.props).toEqual({ length: 11 });
    expect(JSON.stringify(study)).not.toContain("source");
    const restored = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [new FakeEngine()],
    });
    await restored.whenReady();
    expect(restored.importState(chart.exportStateString())).toBe(true);
    await vi.waitFor(() => {
      expect(restored.getIndicatorRecords().some((record) => record.kind === "script")).toBe(true);
    });
    chart.destroy();
    restored.destroy();
  });

  it("prefetches secondary data and exposes a run-ready data trace", async () => {
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    const trace = await chart.prefetchScriptData([{
      key: "spy-daily",
      symbol: "SPY",
      timeframe: "1D",
      lookback: 5,
    }]);
    expect(trace).toHaveLength(1);
    expect(trace[0]).toMatchObject({
      kind: "series",
      mode: "prefetch",
      status: "ready",
      symbol: "SPY",
      purpose: "spy-daily",
    });
    expect(trace[0]?.barCount).toBeGreaterThan(0);
    expect(chart.getScriptDataRevision()).toBeGreaterThan(0);
    expect(chart.getScriptDataTrace()).toHaveLength(1);
    expect(chart.drainScriptDataTrace()).toHaveLength(1);
    expect(chart.getScriptDataTrace()).toHaveLength(0);
    chart.destroy();
  });

  it("forwards secondary selectors to the feed and never refetches the primary series", async () => {
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => ({
      bars,
      requestId: request.requestId,
    }));
    const feed: ChartFeed = { loadBars };
    const engine = new FakeEngine();
    engine.fetchPrimary = true;
    const chart = new AtlasChart(createHost(), {
      feed,
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    loadBars.mockClear();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await vi.waitFor(() => {
      expect(engine.fetchedSeries).toHaveLength(1);
    });
    expect(engine.fetchedSeries[0]?.map((bar) => bar.c)).toEqual(bars.slice(-2).map((bar) => bar.c));
    expect(loadBars).not.toHaveBeenCalled();
    expect(engine.requests[0]?.fetchSeries).toBeDefined();

    await chart.prefetchScriptData([{
      key: "selector",
      symbol: "SPY",
      timeframe: "1D",
      lookback: 2,
      provider: "vendor",
      session: "extended",
      adjustments: "split",
      fields: ["close"],
    }]);
    expect(loadBars).toHaveBeenCalledWith(expect.objectContaining({
      symbol: "SPY",
      provider: "vendor",
      session: "extended",
      adjustments: "split",
      fields: ["close"],
    }));
    chart.removeStudy(id);
    chart.destroy();
  });

  it("invalidates secondary snapshots at replay transitions", async () => {
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => ({
      bars,
      requestId: request.requestId,
    }));
    const chart = new AtlasChart(createHost(), {
      feed: { loadBars },
      symbol: "NVDA",
      timeframe: "1D",
      studyData: { closedThrough: () => Infinity },
    });
    await chart.whenReady();
    loadBars.mockClear();
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    expect(loadBars).toHaveBeenCalledTimes(1);
    chart.startReplay(0);
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    expect(loadBars).toHaveBeenCalledTimes(2);
    chart.stopReplay();
    chart.destroy();
  });

  it("canonicalizes Pine numeric timeframes at the host boundary", async () => {
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => ({
      bars,
      requestId: request.requestId,
    }));
    const loadFootprint = vi.fn(async () => []);
    const engine = new FakeEngine();
    const chart = new AtlasChart(createHost(), {
      feed: { loadBars },
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
      studyData: { loadFootprint },
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await Promise.resolve();
    const request = engine.requests[0]!;
    loadBars.mockClear();
    await request.fetchSeries!("SPY", "60" as never, { limit: 1 });
    expect(loadBars).toHaveBeenCalledWith(expect.objectContaining({ timeframe: "1h" }));
    await request.fetchLowerTimeframe!("NVDA", "60", {});
    expect(loadBars).toHaveBeenLastCalledWith(expect.objectContaining({ timeframe: "1h" }));
    await request.fetchFootprint!("NVDA", "60", {});
    expect(loadFootprint).toHaveBeenCalledWith(expect.objectContaining({ timeframe: "1h" }));
    await expect(request.fetchSeries!("NVDA", "1D", { limit: -1 }))
      .rejects.toMatchObject({ code: "invalid" });
    await expect(request.fetchSeries!("NVDA", "1D", { limit: 0 })).resolves.toEqual([]);
    chart.removeStudy(id);
    chart.destroy();
  });

  it("clears secondary snapshots synchronously when the provider resets", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    let reset: (() => void) | undefined;
    let failPrimary = false;
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => {
      if (failPrimary && request.symbol === "NVDA" && request.firstDataRequest) {
        throw new Error("reset reload failed");
      }
      return { bars, requestId: request.requestId };
    });
    const chart = new AtlasChart(createHost(), {
      feed: {
        loadBars,
        subscribeBars: (subscription) => {
          reset = subscription.onResetCacheNeeded;
          return () => {};
        },
      },
      symbol: "NVDA",
      timeframe: "1D",
      studyData: { closedThrough: () => Infinity },
    });
    await chart.whenReady();
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    const beforeReset = loadBars.mock.calls.length;
    failPrimary = true;
    expect(reset).toBeDefined();
    reset!();
    await Promise.resolve();
    const afterReset = loadBars.mock.calls.length;
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    expect(loadBars.mock.calls.length).toBe(afterReset + 1);
    expect(loadBars.mock.calls.at(-1)?.[0].symbol).toBe("SPY");
    chart.destroy();
    consoleError.mockRestore();
  });

  it("clears secondary snapshots synchronously when the symbol changes", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    let failSymbol = false;
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => {
      if (failSymbol && request.symbol === "AAPL" && request.firstDataRequest) {
        throw new Error("symbol reload failed");
      }
      return { bars, requestId: request.requestId };
    });
    const chart = new AtlasChart(createHost(), {
      feed: { loadBars },
      symbol: "NVDA",
      timeframe: "1D",
      studyData: { closedThrough: () => Infinity },
    });
    await chart.whenReady();
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    const before = loadBars.mock.calls.length;
    failSymbol = true;
    chart.setSymbol("AAPL");
    await Promise.resolve();
    const afterChange = loadBars.mock.calls.length;
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    expect(loadBars.mock.calls.length).toBe(afterChange + 1);
    expect(loadBars.mock.calls.length).toBeGreaterThan(before);
    chart.destroy();
    consoleError.mockRestore();
  });

  it("clears secondary snapshots when the timeframe config changes without a timeframe switch", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    let failPrimary = false;
    const loadBars = vi.fn(async (request: Parameters<ChartFeed["loadBars"]>[0]) => {
      if (failPrimary && request.firstDataRequest) throw new Error("config reload failed");
      return { bars, requestId: request.requestId };
    });
    const feed: ChartFeed = {
      loadBars,
      timeframeConfig: { supportedTimeframes: ["1D"] },
    };
    const chart = new AtlasChart(createHost(), {
      feed,
      symbol: "NVDA",
      timeframe: "1D",
      studyData: { closedThrough: () => Infinity },
    });
    await chart.whenReady();
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    failPrimary = true;
    feed.timeframeConfig = { supportedTimeframes: ["1D", "5m"] };
    chart.refreshTimeframeConfig();
    await Promise.resolve();
    const afterRefresh = loadBars.mock.calls.length;
    await chart.prefetchScriptData([{ key: "spy", symbol: "SPY", timeframe: "1D", lookback: 2 }]);
    expect(loadBars.mock.calls.length).toBe(afterRefresh + 1);
    chart.destroy();
    consoleError.mockRestore();
  });

  it("assigns a new data-run identity for each script invocation", async () => {
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [new FakeEngine()],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await Promise.resolve();
    const runtime = (chart as unknown as {
      _scriptSessions: Map<string, { dataRunId: string }>;
    })._scriptSessions.get(id);
    if (!runtime) throw new Error("missing script runtime");
    const first = runtime.dataRunId;
    chart.pushBar({ t: Date.UTC(2024, 0, 25), o: 130, h: 131, l: 129, c: 130, v: 1_000 });
    expect(runtime.dataRunId).not.toBe(first);
    chart.updateStudy(id, { length: 4 });
    expect(runtime.dataRunId).not.toBe(first);
    chart.destroy();
  });

  it("suspends and resumes a hidden script session", async () => {
    const engine = new FakeEngine();
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await Promise.resolve();
    await Promise.resolve();
    const first = engine.sessions[0]!;
    chart.updateStudyConfig(id, { visible: false });
    expect(first.stop).toHaveBeenCalled();
    chart.updateStudyConfig(id, { visible: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.sessions.length).toBe(2);
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(scriptLineValues(evaluation)).toEqual(bars.map((bar) => bar.c));
    chart.destroy();
  });

  it("notifies a live script session on primary bar append and stops it on removal", async () => {
    const engine = new FakeEngine();
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      scriptEngines: [engine],
    });
    await chart.whenReady();
    const id = await chart.addScriptStudy({ reference: { engine: "fake", scriptId: "fake-script" } });
    await Promise.resolve();
    await Promise.resolve();
    const session = engine.sessions[0]!;
    chart.updateStudy(id, { length: 7 });
    expect(session.update).toHaveBeenCalled();
    chart.pushBar({ t: Date.UTC(2024, 0, 21), o: 120, h: 121, l: 119, c: 120, v: 2_000 });
    expect(session.notifyBars).toHaveBeenCalled();
    await Promise.resolve();
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(scriptLineValues(evaluation)).toHaveLength(bars.length + 1);
    chart.removeStudy(id);
    expect(session.stop).toHaveBeenCalled();
    expect(chart.getIndicatorRecord(id)).toBeUndefined();
    chart.destroy();
  });
});
