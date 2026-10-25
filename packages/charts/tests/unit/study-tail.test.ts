import { describe, expect, it } from "vitest";

import { SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { STUDY_DEFINITIONS, STUDY_DEFINITIONS as defs, StudyRegistry, studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import type { StudyContext, StudyDefinition, StudyInstance, StudyResult, StudyRuntime, StudyRuntimeResult } from "../../src/core/study-types.js";
import type { Bar } from "../../src/core/types.js";

function bars(length: number): Bar[] {
  return Array.from({ length }, (_, index) => {
    const close = 100 + Math.sin(index / 5) * 8 + index * 0.03;
    return {
      t: Date.UTC(2024, 0, 1) + index * 86_400_000,
      o: close - 0.4,
      h: close + 1.1,
      l: close - 1.2,
      c: close,
      v: 1_000 + (index % 17) * 50,
    };
  });
}

function context(barsValue: readonly Bar[], visible?: { from: number; to: number }): StudyContext {
  return {
    bars: barsValue,
    symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
    timeframe: "1D",
    session: SESSION_INFO,
    visible: visible ?? { from: 0, to: barsValue.length - 1 },
    revision: "fixture",
  };
}

function instance(id: string): StudyInstance {
  return studyRegistry.create(id);
}


function expectValuesClose(actual: unknown, expected: unknown, path = "root"): void {
  if (typeof actual === "number" && typeof expected === "number") {
    expect(actual, path).toBeCloseTo(expected, 9);
    return;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    expect(actual.length, `${path}.length`).toBe(expected.length);
    for (let index = 0; index < actual.length; index += 1) {
      expectValuesClose(actual[index], expected[index], `${path}[${index}]`);
    }
    return;
  }
  if (actual && expected && typeof actual === "object" && typeof expected === "object") {
    for (const key of Object.keys(expected as Record<string, unknown>)) {
      expectValuesClose(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
    }
    return;
  }
  expect(actual, path).toEqual(expected);
}

function values(result: StudyResult): unknown {
  return Object.fromEntries(
    Object.entries(result.plots).map(([id, plot]) => [id, {
      values: plot.values,
      colors: plot.colors,
      open: plot.open,
      high: plot.high,
      low: plot.low,
      close: plot.close,
    }]),
  );
}

describe("incremental study tail", () => {
  it("matches full evaluation on append and replace for windowed studies", () => {
    const all = bars(320);
    const first = all.slice(0, 300);
    const appended = all.slice(0, 301);
    const replaced = first.slice();
    const last = replaced[replaced.length - 1]!;
    replaced[replaced.length - 1] = { ...last, c: last.c + 0.75, h: last.h + 1, v: last.v + 1 };

    const definitions = STUDY_DEFINITIONS.filter((definition) => definition.tailLookback);
    expect(definitions.length).toBeGreaterThan(0);
    for (const definition of definitions) {
      const call = instance(definition.id);
      const engine = new StudyEngine();
      engine.evaluateOne(call, context(first));
      const tailAppend = engine.evaluateOne(call, context(appended));
      const fullAppend = new StudyEngine().evaluateOne(call, context(appended));
      expectValuesClose(values(tailAppend.result), values(fullAppend.result), `${definition.id} append`);

      const replaceEngine = new StudyEngine();
      replaceEngine.evaluateOne(call, context(first));
      const tailReplace = replaceEngine.evaluateOne(call, context(replaced));
      const fullReplace = new StudyEngine().evaluateOne(call, context(replaced));
      expectValuesClose(values(tailReplace.result), values(fullReplace.result), `${definition.id} replace`);
    }
  });

  it("calls a windowed runtime with only the tail suffix", () => {
    const lengths: number[] = [];
    const definition: StudyDefinition = {
      id: "tail-window-test",
      name: "Tail Window Test",
      shortName: "TAIL",
      category: "custom",
      inputs: [],
      plots: [{ id: "p", title: "P", type: "line", color: "series" }],
      pane: "main",
      scale: "price",
      warmup: 0,
      tailLookback: () => 3,
      calculate: (ctx) => {
        lengths.push(ctx.bars.length);
        return { plots: { p: { values: ctx.bars.map((bar) => bar.c) } } };
      },
    };
    const registry = new StudyRegistry([definition]);
    const engine = new StudyEngine({ registry });
    const call = { id: "tail-1", type: definition.id, inputs: {} };
    const all = bars(40);
    engine.evaluateOne(call, context(all.slice(0, 30)));
    engine.evaluateOne(call, context(all.slice(0, 31)));
    expect(lengths[0]).toBe(30);
    expect(lengths[1]).toBe(5);
  });

  it("does not tail recursive/custom studies without a lookback", () => {
    const lengths: number[] = [];
    const definition: StudyDefinition = {
      id: "full-test",
      name: "Full Test",
      shortName: "FULL",
      category: "custom",
      inputs: [],
      plots: [{ id: "p", title: "P", type: "line", color: "series" }],
      pane: "main",
      scale: "price",
      warmup: 0,
      calculate: (ctx) => {
        lengths.push(ctx.bars.length);
        return { plots: { p: { values: ctx.bars.map((bar) => bar.c) } } };
      },
    };
    const engine = new StudyEngine({ registry: new StudyRegistry([definition]) });
    const call = { id: "full-1", type: definition.id, inputs: {} };
    const all = bars(40);
    engine.evaluateOne(call, context(all.slice(0, 30)));
    engine.evaluateOne(call, context(all.slice(0, 31)));
    expect(lengths).toEqual([30, 31]);
  });
});
