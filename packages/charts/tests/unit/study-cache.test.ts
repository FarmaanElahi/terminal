import { describe, expect, it, vi } from "vitest";

import { StudyEngine } from "../../src/core/study-engine.js";
import { StudyRegistry } from "../../src/core/study-definitions.js";
import type {
  StudyContext,
  StudyDefinition,
  StudyRuntime,
  StudyRuntimeResult,
} from "../../src/core/study-types.js";
import type { Bar, SessionInfo, SymbolInfo } from "../../src/core/types.js";
import { SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

const definition: StudyDefinition = {
  id: "cache-fixture",
  name: "Cache fixture",
  shortName: "CACHE",
  category: "custom",
  inputs: [],
  plots: [{ id: "value", title: "Value", type: "line", color: "#fff" }],
  pane: "main",
  scale: "price",
  warmup: 0,
  calculate: (context) => ({
    plots: { value: { values: context.bars.map((bar) => bar.c) } },
  }),
};

function makeRuntime(): StudyRuntime {
  return {
    id: "spy",
    version: "1",
    execute: vi.fn((): StudyRuntimeResult => ({
      result: { plots: { value: { values: bars.map((bar) => bar.c) } } },
      meta: { runtime: "spy", version: "1", durationMs: 0 },
    })),
  };
}

function makeContext(revision: string | number = "r1", visible = { from: 0, to: bars.length - 1 }): StudyContext {
  return {
    bars,
    symbol: (SYMBOL_INFO.NVDA ?? {
      symbol: "NVDA",
      name: "NVDA",
      exchange: "SIM",
      currency: "USD",
      type: "equity",
    }) as SymbolInfo,
    timeframe: "1D",
    session: SESSION_INFO as SessionInfo,
    visible,
    revision,
  };
}

function makeEngine(runtime: StudyRuntime, cacheSize = 16): StudyEngine {
  return new StudyEngine({ registry: new StudyRegistry([definition]), runtime, cacheSize });
}

describe("study engine cache", () => {
  it("reuses an unchanged evaluation and only runs the changed instance", () => {
    const runtime = makeRuntime();
    const engine = makeEngine(runtime);
    const first = { id: "one", type: "cache-fixture", inputs: {} };
    const second = { id: "two", type: "cache-fixture", inputs: {} };
    const context = makeContext();

    engine.evaluate([first, second], context);
    engine.evaluate([first, second], context);
    expect(runtime.execute).toHaveBeenCalledTimes(2);
    expect(engine.cacheStats()).toMatchObject({ size: 2, hits: 2, misses: 2 });

    engine.evaluate([first, { ...second, inputs: { period: 9 } }], context);
    expect(runtime.execute).toHaveBeenCalledTimes(3);
    expect(engine.cacheStats().evictions).toBe(0);
  });

  it("invalidates by revision, visible range, and source data identity", () => {
    const runtime = makeRuntime();
    const engine = makeEngine(runtime);
    const instance = { id: "one", type: "cache-fixture", inputs: {} };

    engine.evaluate([instance], makeContext("r1"));
    engine.evaluate([instance], makeContext("r2"));
    engine.evaluate([instance], makeContext("r2", { from: 10, to: 20 }));
    engine.evaluate([instance], makeContext("r2", { from: 10, to: 20 }));
    expect(runtime.execute).toHaveBeenCalledTimes(3);
    expect(engine.cacheStats().hits).toBe(1);
  });

  it("evicts the least-recently-used entry and can be cleared", () => {
    const runtime = makeRuntime();
    const engine = makeEngine(runtime, 1);
    const one = { id: "one", type: "cache-fixture", inputs: {} };
    const two = { id: "two", type: "cache-fixture", inputs: {} };
    const context = makeContext();

    engine.evaluateOne(one, context);
    engine.evaluateOne(two, context);
    expect(engine.cacheStats()).toMatchObject({ size: 1, evictions: 1 });
    engine.evaluateOne(two, context);
    expect(runtime.execute).toHaveBeenCalledTimes(2);
    engine.clearCache();
    expect(engine.cacheStats()).toEqual({ size: 0, hits: 0, misses: 0, evictions: 0 });
  });
});
