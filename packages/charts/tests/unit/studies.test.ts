import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { NativeStudyRuntime, STUDY_DEFINITIONS, StudyRegistry, studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine, StudyGraph, StudyWorkerClient } from "../../src/core/study-engine.js";
import type { StudyContext, StudyDefinition } from "../../src/core/study-types.js";
import { effectiveStudyConfig } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 320);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 100, to: 299 },
};

describe("study framework", () => {
  it("registers all 42 built-ins with unique ids and valid defaults", () => {
    expect(STUDY_DEFINITIONS).toHaveLength(42);
    const ids = STUDY_DEFINITIONS.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(42);
    for (const definition of STUDY_DEFINITIONS) {
      expect(definition.name.length).toBeGreaterThan(0);
      const emitsStructuredData =
        definition.category === "profile" || definition.id === "levels" || definition.id === "pivots";
      expect(definition.plots.length + (emitsStructuredData ? 1 : 0)).toBeGreaterThan(0);
      for (const input of definition.inputs) {
        expect(input.default).not.toBeUndefined();
      }
    }
  });

  it("evaluates every built-in without throwing and preserves aligned output", () => {
    const engine = new StudyEngine();
    for (const definition of STUDY_DEFINITIONS) {
      // Compare's plot is hydrated from the chart feed after native evaluation.
      if (definition.id === "compare") continue;
      const instance = studyRegistry.create(definition.id);
      const evaluation = engine.evaluateOne(instance, context);
      expect(evaluation.error, `${definition.id}: ${evaluation.error?.message ?? ""}`).toBeNull();
      for (const plot of definition.plots) {
        const values = seriesMap(evaluation)[plot.id]?.values;
        expect(values, `${definition.id}.${plot.id} missing`).toBeDefined();
        expect(values?.length).toBe(bars.length);
        expect(values?.some((value) => value != null && Number.isFinite(value)), `${definition.id}.${plot.id} has no finite values`).toBe(true);
      }
      if (definition.category === "profile") {
        expect(profileOutput(evaluation)?.bins.length).toBeGreaterThan(0);
        expect(profileOutput(evaluation)?.pointOfControl).not.toBeNull();
      }
    }
  });

  it("computes representative formulas against the source series", () => {
    const engine = new StudyEngine();
    const smaInstance = studyRegistry.create("sma");
    const smaResult = seriesMap(engine.evaluateOne(smaInstance, context)).sma?.values ?? [];
    const expected = bars.slice(0, 20).reduce((sum, bar) => sum + bar.c, 0) / 20;
    expect(smaResult[18]).toBeNull();
    expect(smaResult[19]).toBeCloseTo(expected, 8);

    const macdResult = seriesMap(engine.evaluateOne(studyRegistry.create("macd"), context));
    const macdLine = macdResult.macd?.values ?? [];
    const signal = macdResult.signal?.values ?? [];
    const histogram = macdResult.histogram?.values ?? [];
    const index = histogram.findIndex((value) => value != null);
    expect(index).toBeGreaterThan(0);
    expect(histogram[index]).toBeCloseTo((macdLine[index] ?? 0) - (signal[index] ?? 0), 8);

    const rsiResult = seriesMap(engine.evaluateOne(studyRegistry.create("rsi"), context)).rsi?.values ?? [];
    for (const value of rsiResult) {
      if (value != null) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
    }

    const atrResult = seriesMap(engine.evaluateOne(studyRegistry.create("atr"), context)).atr?.values ?? [];
    for (const value of atrResult) {
      if (value != null) expect(value).toBeGreaterThan(0);
    }
  });

  it("exposes profile point of control and value area inside the range", () => {
    const evaluation = new StudyEngine().evaluateOne(studyRegistry.create("vpvr"), context);
    const profile = profileOutput(evaluation);
    expect(profile).not.toBeUndefined();
    if (!profile) throw new Error("expected a profile");
    expect(profile.pointOfControl).not.toBeNull();
    const prices = profile.bins.map((bin) => bin.price);
    expect(profile.pointOfControl).toBeGreaterThanOrEqual(Math.min(...prices));
    expect(profile.pointOfControl).toBeLessThanOrEqual(Math.max(...prices));
    expect(profile.valueAreaHigh).not.toBeNull();
    expect(profile.valueAreaLow).not.toBeNull();
  });

  it("isolates unknown and invalid studies", () => {
    const engine = new StudyEngine();
    const unknown = engine.evaluateOne({ id: "x", type: "does-not-exist", inputs: {} }, context);
    expect(unknown.error?.code).toBe("not-found");
    expect(seriesMap(unknown)).toEqual({});

    const invalid = engine.evaluateOne({ id: "y", type: "sma", inputs: { length: 0 } }, context);
    expect(invalid.error?.code).toBe("invalid-input");
    expect(seriesMap(invalid)).toEqual({});
  });

  it("resolves per-instance visibility, pane, scale, and plot styles", () => {
    const definition = studyRegistry.get("ema");
    if (!definition) throw new Error("missing EMA definition");
    const instance = {
      id: "ema-config",
      type: "ema",
      inputs: { length: 10 },
      visible: false,
      pane: "separate" as const,
      scale: "percent" as const,
      plots: { ema: { color: "#ff0000", width: 3, dash: "dashed" as const, visible: true } },
    };
    const config = effectiveStudyConfig(instance, definition);
    expect(config.visible).toBe(false);
    expect(config.pane).toBe("separate");
    expect(config.scale).toBe("percent");
    expect(config.plots.ema).toEqual({ type: "line", color: "#ff0000", width: 3, dash: "dashed", visible: true, opacity: 1 });
    const defaults = effectiveStudyConfig({ id: "x", type: "ema", inputs: {} }, definition);
    expect(defaults.visible).toBe(true);
    expect(defaults.pane).toBe(definition.pane);
    expect(defaults.scale).toBe(definition.scale);
  });

  it("orders dependencies topologically and returns the native runtime result", () => {
    const base: StudyDefinition = {
      id: "base-study",
      name: "Base",
      shortName: "BASE",
      category: "custom",
      inputs: [],
      plots: [],
      pane: "main",
      scale: "price",
      warmup: 0,
      calculate: () => ({ series: {} }),
    };
    const dependent: StudyDefinition = {
      ...base,
      id: "dependent-study",
      name: "Dependent",
      shortName: "DEP",
      requires: ["base-study"],
    };
    const registry = new StudyRegistry([base, dependent]);
    const graph = new StudyGraph(registry);
    const ordered = graph.order([
      { id: "dep", type: "dependent-study", inputs: {} },
      { id: "base", type: "base-study", inputs: {} },
    ]);
    expect(ordered.map((instance) => instance.id)).toEqual(["base", "dep"]);

    const runtime = new NativeStudyRuntime();
    const result = runtime.execute(base, {
      bars,
      symbol: context.symbol,
      timeframe: context.timeframe,
      session: context.session,
      visible: context.visible,
      inputs: {},
    });
    expect(result.meta.runtime).toBe("native");
    expect(result.meta.version).toBe("1.0.0");
  });

  it("falls back to native evaluation when no worker is supplied", async () => {
    const client = new StudyWorkerClient();
    const evaluation = await client.execute(studyRegistry.create("ema"), context);
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).ema?.values.length).toBe(bars.length);
    client.dispose();
  });
});
