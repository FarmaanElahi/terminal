import { describe, expect, it } from "vitest";

import {
  STUDY_INSTANCE_CONTRACT,
  StudyPersistenceError,
  applyPersistedPresentation,
  assertSupportedStudyDocument,
  parsePersistedStudyInstance,
  instanceToPersistedStudy,
  persistedStudyToInstance,
  serializePersistedStudyInstance,
} from "../../src/core/study-model/persistence.js";
import { calculateNativeStudyOutput } from "../../src/study-native/adapter.js";
import { assembleStudyRun } from "../../src/core/study-model/index.js";
import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import type { PersistedStudyInstance } from "../../src/core/study-model/persistence.js";
import { effectiveStudyConfig } from "../../src/core/study-types.js";
import type { StudyContext, StudyDefinition } from "../../src/core/study-types.js";
import { studyRegistry } from "../../src/core/study-definitions.js";

const bars = generateDailyBars("NVDA", 40);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA!,
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: 39 },
};

const definition: StudyDefinition = {
  id: "persist-native",
  name: "Persist native",
  shortName: "PN",
  category: "custom",
  inputs: [{ id: "length", label: "Length", type: "number", default: 5 }],
  plots: [{ id: "line", title: "Line", type: "line", color: "#2962ff", width: 1 }],
  pane: "separate",
  scale: "price",
  warmup: 0,
  calculate: (_context, inputs) => ({
    series: { line: { values: bars.map((bar) => bar.c + Number(inputs.length)) } },
  }),
};

const persisted: PersistedStudyInstance = {
  id: "study-1",
  definitionId: "persist-native",
  definitionVersion: "1",
  contractVersion: STUDY_INSTANCE_CONTRACT,
  language: "native",
  inputs: { length: 7 },
  visible: true,
  paneId: "study-pane-1",
  scaleId: "scale-1",
  styleOverrides: { "series-id": { color: "#ff0000", width: 3 } },
  outputVisibility: { "hidden-id": false },
};

describe("persisted study instance", () => {
  it("round-trips configuration and recomputes output", () => {
    const parsed = parsePersistedStudyInstance(JSON.parse(serializePersistedStudyInstance(persisted)));
    expect(parsed).toEqual(persisted);
    const instance = persistedStudyToInstance(parsed);
    expect(instance).toMatchObject({
      id: "study-1",
      type: "persist-native",
      inputs: { length: 7 },
      paneId: "study-pane-1",
      scaleId: "scale-1",
    });
    const result = calculateNativeStudyOutput(definition, instance, context);
    const run = assembleStudyRun(result.output, {
      instanceId: parsed.id,
      runId: "persist-run",
      sequence: 0,
      cause: "initial",
      mode: "static",
      dataRevision: "persist-data",
      barTimes: bars.map((bar) => bar.t),
      startedAt: 0,
    });
    expect(run.run).not.toBeNull();
    const applied = applyPersistedPresentation(run.run!.output, parsed);
    expect(applied.unknownIds).toEqual(["hidden-id", "series-id"]);
    expect(applied.output.series[0]?.id).toBe(result.output.series[0]?.id);
  });

  it("applies matching style and visibility overrides by stable id", () => {
    const result = calculateNativeStudyOutput(
      definition,
      { id: "study-2", type: "persist-native", inputs: { length: 2 } },
      context,
    );
    const id = result.output.series[0]!.id;
    const applied = applyPersistedPresentation(
      {
        ...result.output,
        instanceId: "study-2",
        revision: { runId: "r", sequence: 0, dataRevision: "d" },
        barSpace: {
          ...result.output.barSpace,
          startIndex: 0,
          endIndex: bars.length - 1,
          chartBarCount: bars.length,
        },
      },
      {
        ...persisted,
        styleOverrides: { [id]: { color: "#ff0000", width: 3 } },
        outputVisibility: {},
      },
    );
    expect(applied.unknownIds).toEqual([]);
    expect(applied.output.series[0]).toMatchObject({
      id,
      style: { color: "#ff0000", width: 3 },
    });
    const hidden = applyPersistedPresentation(
      {
        ...result.output,
        instanceId: "study-2",
        revision: { runId: "r", sequence: 0, dataRevision: "d" },
        barSpace: {
          ...result.output.barSpace,
          startIndex: 0,
          endIndex: bars.length - 1,
          chartBarCount: bars.length,
        },
      },
      { ...persisted, styleOverrides: {}, outputVisibility: { [id]: false } },
    );
    expect(hidden.output.series).toHaveLength(0);
  });

  it("restores persisted plot styles into the effective settings config", () => {
    const definition = studyRegistry.get("sma");
    expect(definition).toBeTruthy();
    if (!definition) return;
    const instance = {
      ...studyRegistry.create("sma", { length: 20 }),
      plots: { sma: { color: "#b54ba8" } },
    };
    const stored = instanceToPersistedStudy(instance);
    const restored = persistedStudyToInstance(stored);
    expect(restored.plots).toBeUndefined();
    expect(effectiveStudyConfig(restored, definition).plots.sma?.color).toBe("#b54ba8");

    const updated = effectiveStudyConfig({
      ...restored,
      plots: { sma: { color: "#00ff00" } },
    }, definition);
    expect(updated.plots.sma?.color).toBe("#00ff00");
  });

  it("rejects legacy OHLC and Compare documents", () => {
    expect(() => parsePersistedStudyInstance({ ...persisted, series: { line: { valueShape: "scalar" } } }))
      .toThrowError(StudyPersistenceError);
    try {
      parsePersistedStudyInstance({ ...persisted, _compareSeries: { SPY: [] } });
    } catch (error) {
      expect((error as StudyPersistenceError).code).toBe("schema-unsupported");
    }
    expect(() => assertSupportedStudyDocument({ output: { series: [] } })).toThrowError(
      expect.objectContaining({ code: "schema-unsupported" }),
    );
    expect(() => assertSupportedStudyDocument({
      version: 1,
      studies: [{ plots: [{ open: [1], high: [2], low: [1], close: [2] }] }],
    })).toThrowError(expect.objectContaining({ code: "schema-unsupported" }));
  });

  it("rejects contract mismatches and persisted output", () => {
    expect(() => parsePersistedStudyInstance({ ...persisted, contractVersion: "atlas.study-instance/2" }))
      .toThrowError(expect.objectContaining({ code: "contract-unsupported" }));
    expect(() => parsePersistedStudyInstance({ ...persisted, output: { series: [] } }))
      .toThrowError(expect.objectContaining({ code: "schema-unsupported" }));
  });
});
