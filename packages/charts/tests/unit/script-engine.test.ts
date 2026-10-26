import { describe, expect, it, vi } from "vitest";

import {
  ScriptingEngineHost,
  ScriptingEngineRegistry,
  mergeScriptInputs,
  scriptInputDefaults,
} from "../../src/core/script-engine.js";
import type {
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  InputSchema,
  PreparedScript,
  ScriptingEngine,
  ScriptStudySchema,
} from "../../src/core/script-engine.js";
import type { Bar, SymbolInfo } from "../../src/core/types.js";
import type { StudyOutputDraft } from "../../src/core/study-model/types.js";

const bars: Bar[] = Array.from({ length: 4 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index,
  v: 1_000 + index,
}));

const symbol: SymbolInfo = {
  symbol: "NVDA",
  name: "NVIDIA",
  exchange: "NASDAQ",
  currency: "USD",
  type: "equity",
};

const scriptInputs: readonly InputSchema[] = [
  { key: "length", title: "Length", type: "int", defval: 2 },
];
const studySchema: ScriptStudySchema = {
  id: "mock-script",
  name: "Mock Script",
  shortName: "MOCK",
  category: "custom",
  inputs: [{ id: "length", label: "Length", type: "number", default: 2 }],
  plots: [{ id: "line", title: "Line", type: "line", color: "series" }],
  pane: "main",
  scale: "price",
  warmup: 0,
};
const ref = { engine: "mock", scriptId: "mock-script", revision: "1" } as const;
const prepared: PreparedScript = {
  language: "mock",
  reference: ref,
  inputs: scriptInputs,
  meta: { title: "Mock Script", shorttitle: "MOCK", overlay: true },
  reactsToViewport: true,
  token: { source: "mock" },
  study: studySchema,
};

function mockDraft(values: readonly number[]): StudyOutputDraft {
  const startTime = bars[0]!.t;
  const endTime = bars[bars.length - 1]!.t;
  return {
    contractVersion: "atlas.study-output/1",
    meta: { title: "Mock", overlay: true, legend: true },
    barSpace: {
      startIndex: 0,
      endIndex: Math.max(0, values.length - 1),
      startTime,
      endTime,
      intervalMs: bars[1]!.t - bars[0]!.t,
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
      points: values.map((value, index) => ({ time: bars[index]!.t, value })),
      style: { color: "#2962ff", width: 1.5, lineStyle: "solid" },
    }],
    markers: [],
    overlays: [],
    drawings: [],
    barColors: [],
    trades: [],
    profiles: [],
  };
}

class MockEngine implements ScriptingEngine {
  readonly language = "mock";
  readonly capabilities = { streaming: true, visibleRange: true, inputs: true, props: true };
  readonly requests: ExecutionRequest[] = [];
  readonly session: ExecutionSession = {
    stop: vi.fn(),
    update: vi.fn(),
    setVisibleRange: vi.fn(),
    notifyBars: vi.fn(),
    getContext: vi.fn(async () => ({
      language: "mock",
      phase: "idle" as const,
      barIndex: 0,
      meta: prepared.meta,
      plots: {},
      variables: {},
      warnings: [],
    })),
  };

  async prepare(_reference: { engine: string; scriptId: string }, _instanceId: string): Promise<PreparedScript> {
    return prepared;
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    this.requests.push(request);
    handlers.onOutput?.(mockDraft(request.bars?.map((bar) => bar.c) ?? []));
    handlers.onWarning?.({ message: "mock warning", bar: 0 });
    return this.session;
  }
}

describe("scripting engine port", () => {
  it("registers engines by language and rejects missing languages", async () => {
    const registry = new ScriptingEngineRegistry();
    const engine = new MockEngine();
    registry.register(engine);
    expect(registry.get("mock")).toBe(engine);
    expect(registry.list()).toEqual([engine]);
    expect(registry.unregister("mock")).toBe(true);
    expect(registry.get("mock")).toBeNull();

    const host = new ScriptingEngineHost(registry, {
      getBars: () => bars,
      getMarket: () => ({ symbol: symbol.symbol, timeframe: "1D", symbolInfo: symbol }),
    });
    await expect(host.prepare("missing", ref, "instance")).rejects.toThrow(
      'No scripting engine registered for language "missing".',
    );
  });

  it("passes chart-owned bars, market metadata, inputs, props, and handlers to an engine", async () => {
    const registry = new ScriptingEngineRegistry();
    const engine = new MockEngine();
    registry.register(engine);
    const onOutput = vi.fn();
    const onWarning = vi.fn();
    const host = new ScriptingEngineHost(registry, {
      getBars: () => bars,
      getMarket: () => ({ symbol: symbol.symbol, timeframe: "1D", symbolInfo: symbol }),
      getVisibleRange: () => ({ left: 0, right: 3 }),
    });

    const preparedScript = await host.prepare("mock", ref, "instance");
    const execution = host.execute(
      preparedScript,
      "instance",
      { length: 2 },
      { onOutput, onWarning },
      { props: { precision: 2 }, mode: "live" },
    );
    expect(execution).toBe(engine.session);
    expect(engine.requests).toHaveLength(1);
    const request = engine.requests[0]!;
    expect(request.bars).toBe(bars);
    expect(request.getBars?.()).toBe(bars);
    expect(request.market.symbol).toBe(symbol.symbol);
    expect(request.market.timeframe).toBe("1D");
    expect(request.inputs).toEqual({ length: 2 });
    expect(request.props).toEqual({ precision: 2 });
    expect(request.visibleRange).toEqual({ left: 0, right: 3 });
    expect(request.mode).toBe("live");
    expect(request.historyState).toBe("complete");
    expect(onOutput).toHaveBeenCalled();
    expect(onWarning).toHaveBeenCalledWith({ message: "mock warning", bar: 0 });
  });

  it("passes secondary, lower-timeframe, and footprint gateways through the host", async () => {
    const registry = new ScriptingEngineRegistry();
    const engine = new MockEngine();
    registry.register(engine);
    const fetchSeries = vi.fn(async () => bars);
    const fetchLowerTimeframe = vi.fn(async () => ({
      symbol: "NVDA",
      timeframe: "1m",
      bars,
    }));
    const fetchFootprint = vi.fn(async () => [{
      time: bars[0]!.t,
      levels: [{ price: 100, bid: 10, ask: 20, volume: 30 }],
    }]);
    const host = new ScriptingEngineHost(registry, {
      getBars: () => bars,
      getMarket: () => ({ symbol: symbol.symbol, timeframe: "1D", symbolInfo: symbol }),
      fetchSeries,
      fetchLowerTimeframe,
      fetchFootprint,
    });
    const preparedScript = await host.prepare("mock", ref, "instance");
    let runId = "run-1";
    host.execute(preparedScript, "instance", {}, {}, { runId: () => runId });
    const request = engine.requests[0]!;
    expect(request.fetchSeries).toBeDefined();
    expect(request.fetchLowerTimeframe).toBeDefined();
    expect(request.fetchFootprint).toBeDefined();
    await expect(request.fetchLowerTimeframe!("NVDA", "1m", {})).resolves.toMatchObject({
      symbol: "NVDA",
      timeframe: "1m",
    });
    expect(fetchLowerTimeframe).toHaveBeenCalledTimes(1);
    expect(fetchLowerTimeframe).toHaveBeenCalledWith("NVDA", "1m", {}, "run-1");
    await expect(request.fetchSeries!("SPY", "1D", {})).resolves.toEqual(bars);
    expect(fetchSeries).toHaveBeenCalledWith("SPY", "1D", {}, "run-1");
    runId = "run-2";
    await expect(request.fetchSeries!("SPY", "1D", {})).resolves.toEqual(bars);
    expect(fetchSeries).toHaveBeenLastCalledWith("SPY", "1D", {}, "run-2");
    await expect(request.fetchFootprint!("NVDA", "1m", {})).resolves.toHaveLength(1);
  });

  it("returns a safe no-op session when execution cannot start", async () => {
    const registry = new ScriptingEngineRegistry();
    const engine: ScriptingEngine = {
      language: "broken",
      capabilities: { streaming: false, visibleRange: false, inputs: false },
      prepare: async () => ({ ...prepared, language: "broken", study: { ...studySchema, id: "broken" } }),
      execute: () => {
        throw new Error("boom");
      },
    };
    registry.register(engine);
    const host = new ScriptingEngineHost(registry, {
      getBars: () => bars,
      getMarket: () => ({ symbol: symbol.symbol, timeframe: "1D", symbolInfo: symbol }),
    });
    const preparedScript = await host.prepare("broken", ref, "instance");
    const onError = vi.fn();
    const execution = host.execute(preparedScript, "instance", {}, { onError });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "boom" }));
    expect(() => execution.stop()).not.toThrow();
    expect(() => execution.notifyBars()).not.toThrow();
  });

  it("merges neutral input defaults without inventing unknown keys", () => {
    expect(scriptInputDefaults(scriptInputs)).toEqual({ length: 2 });
    expect(mergeScriptInputs(scriptInputs, { length: 5, unknown: 9 })).toEqual({ length: 5 });
  });
});
