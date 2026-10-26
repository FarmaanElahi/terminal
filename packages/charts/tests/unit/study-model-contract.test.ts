import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  inspectOutput,
  inspectRun,
  resolveBarIndex,
  stableId,
  stampOutput,
  stampOutputSafe,
  validateOutput,
  validateRun,
} from "../../src/core/study-model/index.js";
import type {
  CandleSeriesOutput,
  DrawingTable,
  FillOutput,
  ProfileOutput,
  StudyOutput,
  StudyOutputDraft,
  StudyRun,
  ValueSeriesOutput,
} from "../../src/core/study-model/index.js";

function loadJson(relativePath: string): unknown {
  return JSON.parse(
    readFileSync(new URL(relativePath, import.meta.url), "utf8"),
  ) as unknown;
}

function mixedRun(): StudyRun {
  return loadJson("../fixtures/study-model/mixed-run.json") as StudyRun;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function firstValue(output: StudyOutput): ValueSeriesOutput {
  const series = output.series.find((entry): entry is ValueSeriesOutput => entry.family === "value");
  if (series === undefined) {
    throw new Error("fixture has no value series");
  }
  return series;
}

function firstCandle(output: StudyOutput): CandleSeriesOutput {
  const series = output.series.find((entry): entry is CandleSeriesOutput => entry.family === "candle");
  if (series === undefined) {
    throw new Error("fixture has no candle series");
  }
  return series;
}

function firstFill(output: StudyOutput): FillOutput {
  const fill = output.overlays.find((entry): entry is FillOutput => entry.family === "fill");
  if (fill === undefined) {
    throw new Error("fixture has no fill");
  }
  return fill;
}

function firstTable(output: StudyOutput): DrawingTable {
  const table = output.drawings.find((entry): entry is DrawingTable => entry.family === "table");
  if (table === undefined) {
    throw new Error("fixture has no table");
  }
  return table;
}

function firstProfile(output: StudyOutput): ProfileOutput {
  const profile = output.profiles[0];
  if (profile === undefined) {
    throw new Error("fixture has no profile");
  }
  return profile;
}

describe("study-model contract", () => {
  it("validates the mixed output and returns a deep clone", () => {
    const output = mixedRun().output;
    const result = validateOutput(output);

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    if (result.value === null) {
      throw new Error("valid output returned null");
    }
    expect(result.value).toEqual(output);
    expect(result.value).not.toBe(output);
  });

  it("inspects every family and run sidecar", () => {
    const run = mixedRun();
    const outputResult = validateOutput(run.output);
    const runResult = validateRun(run);

    expect(outputResult.ok).toBe(true);
    expect(runResult.ok).toBe(true);
    if (outputResult.value === null || runResult.value === null) {
      throw new Error("valid fixture returned null");
    }

    const outputInspection = inspectOutput(outputResult.value);
    expect(outputInspection.familyCounts).toEqual({
      valueSeries: 10,
      candleSeries: 2,
      markers: 3,
      fills: 2,
      backgrounds: 2,
      priceLines: 2,
      bands: 2,
      lines: 1,
      boxes: 1,
      labels: 1,
      polylines: 1,
      linefills: 1,
      tables: 1,
      barColors: 1,
      trades: 2,
      profiles: 1,
    });
    expect(outputInspection.ids).toHaveLength(33);
    expect(outputInspection.paneIntents.study).toBeGreaterThan(0);
    expect(outputInspection.paneIntents.price).toBeGreaterThan(0);
    expect(outputInspection.scaleContributors).toBe(16);
    const label = outputResult.value.drawings.find((drawing) => drawing.family === "label");
    const marker = outputResult.value.markers[0]?.points[0];
    if (label !== undefined && marker !== undefined) {
      expect(label.x).toBe(marker.time);
    }

    const hiddenOutput = clone(outputResult.value);
    const hiddenSeries = firstValue(hiddenOutput);
    hiddenSeries.display = { pane: false, priceScale: false };
    expect(inspectOutput(hiddenOutput).scaleContributors).toBe(15);

    const relativeMarkerOutput = clone(outputResult.value);
    const relativeMarker = relativeMarkerOutput.markers[0];
    if (relativeMarker !== undefined) {
      relativeMarker.scale = "auto";
    }
    expect(inspectOutput(relativeMarkerOutput).scaleContributors).toBe(16);

    const table = outputResult.value.drawings.find((drawing) => drawing.family === "table");
    if (table !== undefined && table.family === "table") {
      expect(table.cells[0]?.[1]).toBeNull();
    }

    const withoutScaleBand = clone(outputResult.value);
    const scaleBand = withoutScaleBand.overlays.find(
      (overlay) => overlay.family === "band" && overlay.id === "band-scale",
    );
    if (scaleBand !== undefined && scaleBand.family === "band") {
      scaleBand.scaleContribution = "none";
      scaleBand.axisLabel = false;
    }
    expect(inspectOutput(withoutScaleBand).scaleContributors).toBe(15);

    const runInspection = inspectRun(runResult.value);
    expect(runInspection.alerts).toBe(2);
    expect(runInspection.warnings).toBe(1);
    expect(runInspection.diagnostics).toBe(1);
    expect(runInspection.logs).toBe(1);
    expect(runInspection.dataRequests).toBe(1);
  });

  it("stamps a draft without changing the draft or the scene", () => {
    const output = mixedRun().output;
    const draft = clone(output) as StudyOutputDraft;
    delete draft.instanceId;
    delete draft.revision;
    delete draft.barSpace.startIndex;
    delete draft.barSpace.endIndex;
    delete draft.barSpace.chartBarCount;

    const stamped = stampOutput(draft, {
      instanceId: output.instanceId,
      revision: output.revision,
      barSpace: {
        startIndex: output.barSpace.startIndex,
        endIndex: output.barSpace.endIndex,
        chartBarCount: output.barSpace.chartBarCount,
      },
    });

    expect(stamped).toEqual(output);
    expect(draft.instanceId).toBeUndefined();
    expect(draft.revision).toBeUndefined();
    expect(draft.barSpace.startIndex).toBeUndefined();

    const placeholders = clone(output) as StudyOutputDraft;
    placeholders.instanceId = "placeholder-instance";
    placeholders.revision = {
      runId: "placeholder-run",
      sequence: 99,
      dataRevision: "placeholder-data",
    };
    placeholders.barSpace.startIndex = 99;
    placeholders.barSpace.endIndex = 100;
    placeholders.barSpace.chartBarCount = 101;
    const overwritten = stampOutput(placeholders, {
      instanceId: output.instanceId,
      revision: output.revision,
      barSpace: {
        startIndex: output.barSpace.startIndex,
        endIndex: output.barSpace.endIndex,
        chartBarCount: output.barSpace.chartBarCount,
      },
    });
    expect(overwritten).toEqual(output);
  });

  it("rejects the legacy plot shape fixture", () => {
    const result = validateOutput(
      loadJson("../fixtures/study-model/invalid/legacy-plot-ohlc.json"),
    );

    expect(result.ok).toBe(false);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "legacy-field")).toBe(true);
  });

  it("rejects duplicate ids, duplicate times, bad candles, unresolved fills, bad tables, bad profiles, and limits", () => {
    const cases: Array<{ label: string; mutate: (output: StudyOutput) => void; code: string }> = [
      {
        label: "duplicate id",
        code: "duplicate-id",
        mutate: (output) => {
          const value = firstValue(output);
          const marker = output.markers[0];
          if (marker !== undefined) {
            marker.id = value.id;
          }
        },
      },
      {
        label: "duplicate time",
        code: "duplicate-time",
        mutate: (output) => {
          const points = firstValue(output).points;
          const first = points[0];
          const second = points[1];
          if (first !== undefined && second !== undefined) {
            second.time = first.time;
          }
        },
      },
      {
        label: "invalid candle",
        code: "invalid-candle",
        mutate: (output) => {
          const point = firstCandle(output).points[0];
          if (point !== undefined) {
            point.high = point.close - 1;
          }
        },
      },
      {
        label: "infinite value",
        code: "non-finite",
        mutate: (output) => {
          const point = firstValue(output).points[0];
          if (point !== undefined) {
            point.value = Number.POSITIVE_INFINITY;
          }
        },
      },
      {
        label: "duplicate value id",
        code: "duplicate-id",
        mutate: (output) => {
          const first = output.series[0];
          const second = output.series[1];
          if (first !== undefined && second !== undefined) {
            second.id = first.id;
          }
        },
      },
      {
        label: "legacy value-series OHLC",
        code: "legacy-field",
        mutate: (output) => {
          (firstValue(output) as unknown as Record<string, unknown>).open = 100;
        },
      },
      {
        label: "numeric key",
        code: "invalid-field",
        mutate: (output) => {
          const marker = output.markers[0];
          if (marker !== undefined) {
            (marker as unknown as Record<string, unknown>).key = 3;
          }
        },
      },
      {
        label: "non-finite value",
        code: "non-finite",
        mutate: (output) => {
          const point = firstValue(output).points[0];
          if (point !== undefined) {
            point.value = Number.NaN;
          }
        },
      },
      {
        label: "unresolved fill",
        code: "unresolved-anchor",
        mutate: (output) => {
          firstFill(output).from = { kind: "series", seriesId: "missing-series" };
        },
      },
      {
        label: "cross-pane fill",
        code: "cross-pane-fill",
        mutate: (output) => {
          firstFill(output).to = { kind: "priceLine", priceLineId: "pl-upper" };
        },
      },
      {
        label: "bad table merge",
        code: "invalid-merge",
        mutate: (output) => {
          const merge = firstTable(output).merges[0];
          if (merge !== undefined) {
            merge.endCol = 99;
          }
        },
      },
      {
        label: "bad profile anchor",
        code: "invalid-profile-anchor",
        mutate: (output) => {
          firstProfile(output).pointOfControl = 104;
        },
      },
      {
        label: "outside bar space",
        code: "outside-bar-space",
        mutate: (output) => {
          const point = firstValue(output).points[0];
          if (point !== undefined) {
            point.time = 1;
          }
        },
      },
      {
        label: "outside bar index",
        code: "outside-bar-space",
        mutate: (output) => {
          const line = output.drawings.find((entry) => entry.family === "line");
          if (line !== undefined && line.family === "line") {
            line.xloc = "bar_index";
            line.x1 = 9_999;
            line.x2 = 9_999;
          }
        },
      },
      {
        label: "fractional bar index",
        code: "invalid-bar-index",
        mutate: (output) => {
          const line = output.drawings.find((entry) => entry.family === "line");
          if (line !== undefined && line.family === "line") {
            line.xloc = "bar_index";
            line.x1 = 0.5;
            line.x2 = 1.5;
          }
        },
      },
    ];

    for (const testCase of cases) {
      const output = clone(mixedRun().output);
      testCase.mutate(output);
      const result = validateOutput(output);
      expect(result.ok, testCase.label).toBe(false);
      expect(
        result.diagnostics.some((diagnostic) => diagnostic.code === testCase.code),
        testCase.label,
      ).toBe(true);
    }

    const limited = validateOutput(mixedRun().output, { limits: { maxDrawings: 1 } });
    expect(limited.ok).toBe(false);
    expect(limited.diagnostics.some((diagnostic) => diagnostic.code === "limit-exceeded")).toBe(true);

    const lineLimited = validateOutput(mixedRun().output, { limits: { maxLines: 0 } });
    expect(lineLimited.ok).toBe(false);
    expect(lineLimited.diagnostics.some((diagnostic) => diagnostic.code === "limit-exceeded")).toBe(true);

    const explicitUndefined = validateOutput(mixedRun().output, {
      limits: { maxDrawings: undefined },
    });
    expect(explicitUndefined.ok).toBe(true);
  });

  it("rejects non-serializable values and scene sidecars without throwing", () => {
    const sidecarOutput = clone(mixedRun().output);
    (sidecarOutput as unknown as Record<string, unknown>).alerts = [];
    (sidecarOutput as unknown as Record<string, unknown>).token = "engine-token";
    const sidecarResult = validateOutput(sidecarOutput);
    expect(sidecarResult.ok).toBe(false);
    expect(sidecarResult.diagnostics.some((diagnostic) => diagnostic.code === "legacy-field")).toBe(true);

    const functionOutput = clone(mixedRun().output);
    (functionOutput as unknown as Record<string, unknown>).bad = () => undefined;
    expect(() => validateOutput(functionOutput)).not.toThrow();
    expect(validateOutput(functionOutput).ok).toBe(false);

    const promiseOutput = clone(mixedRun().output);
    (promiseOutput as unknown as Record<string, unknown>).bad = Promise.resolve();
    expect(() => validateOutput(promiseOutput)).not.toThrow();
    expect(validateOutput(promiseOutput).ok).toBe(false);

    const run = clone(mixedRun());
    (run as unknown as Record<string, unknown>).bad = () => undefined;
    expect(() => validateRun(run)).not.toThrow();
    expect(validateRun(run).ok).toBe(false);

    const arrayExtra = clone(mixedRun().output);
    (arrayExtra.series as unknown as Record<string, unknown>).token = { secret: 1 };
    expect(validateOutput(arrayExtra).ok).toBe(false);

    const arrayClass = clone(mixedRun().output);
    (arrayClass.series as unknown as Record<string, unknown>).extra = new Date();
    expect(validateOutput(arrayClass).ok).toBe(false);

    const arrayLargeKey = clone(mixedRun().output);
    (arrayLargeKey.series as unknown as Record<number, unknown>)[4_294_967_295] = { secret: 1 };
    expect(validateOutput(arrayLargeKey).ok).toBe(false);

    const arrayCycle = clone(mixedRun().output);
    (arrayCycle.series as unknown as Record<string, unknown>).self = arrayCycle.series;
    expect(() => validateOutput(arrayCycle)).not.toThrow();
    expect(validateOutput(arrayCycle).ok).toBe(false);

    const runWithSession = clone(mixedRun());
    (runWithSession as unknown as Record<string, unknown>).session = {};
    expect(validateRun(runWithSession).ok).toBe(false);

    const runWithAst = clone(mixedRun());
    (runWithAst as unknown as Record<string, unknown>).ast = { nodes: [] };
    expect(validateRun(runWithAst).ok).toBe(false);

    const runWithTraceExtra = clone(mixedRun());
    (runWithTraceExtra as unknown as Record<string, unknown>).dataTraceExtra = { session: {} };
    expect(validateRun(runWithTraceExtra).ok).toBe(false);
  });

  it("checks the host primary timeline and resolves bar indices", () => {
    const output = clone(mixedRun().output);
    const times = [
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ];

    expect(validateOutput(output, { barTimes: times }).ok).toBe(true);

    const mismatched = clone(output);
    const wrongTimes = [...times];
    const firstTime = wrongTimes[0];
    if (firstTime !== undefined) {
      wrongTimes[0] = firstTime + 1;
    }
    const mismatchResult = validateOutput(mismatched, { barTimes: wrongTimes });
    expect(mismatchResult.ok).toBe(false);
    expect(mismatchResult.diagnostics.some((diagnostic) => diagnostic.code === "bar-space-mismatch")).toBe(true);

    const offset = clone(output);
    const point = firstValue(offset).points[0];
    if (point !== undefined) {
      point.time = output.barSpace.startTime + 12_345;
    }
    const offsetResult = validateOutput(offset, { barTimes: times });
    expect(offsetResult.ok).toBe(false);
    expect(offsetResult.diagnostics.some((diagnostic) => diagnostic.code === "off-primary-timeline")).toBe(true);

    expect(resolveBarIndex({ startIndex: 100 }, 5)).toBe(105);
    expect(resolveBarIndex({ startIndex: 100 }, -5)).toBe(95);
  });

  it("rejects run identity mismatches, unknown alert series, and bad sidecars", () => {
    const run = clone(mixedRun());
    run.runId = "different-run";
    const identityResult = validateRun(run);
    expect(identityResult.ok).toBe(false);
    expect(identityResult.diagnostics.some((diagnostic) => diagnostic.code === "identity-mismatch")).toBe(true);

    const alertRun = clone(mixedRun());
    const alert = alertRun.alerts[0];
    if (alert !== undefined) {
      alert.seriesId = "missing-series";
    }
    const alertResult = validateRun(alertRun);
    expect(alertResult.ok).toBe(false);
    expect(
      alertResult.diagnostics.some((diagnostic) => diagnostic.code === "unresolved-alert-series"),
    ).toBe(true);

    const strategyRun = clone(mixedRun());
    if (strategyRun.strategy !== undefined) {
      strategyRun.strategy.position = Number.NaN;
    }
    const strategyResult = validateRun(strategyRun);
    expect(strategyResult.ok).toBe(false);
    expect(strategyResult.diagnostics.some((diagnostic) => diagnostic.code === "non-finite")).toBe(true);

    const traceRun = clone(mixedRun());
    const trace = traceRun.dataTrace?.[0];
    if (trace !== undefined) {
      (trace as unknown as Record<string, unknown>).kind = "fundamental";
    }
    const traceResult = validateRun(traceRun);
    expect(traceResult.ok).toBe(false);
    expect(traceResult.diagnostics.some((diagnostic) => diagnostic.code === "invalid-value")).toBe(true);
  });

  it("rejects unknown non-finite values, bad limits, and engine/context fields", () => {
    const nonFinite = clone(mixedRun().output);
    (nonFinite as unknown as Record<string, unknown>).extra = Number.NaN;
    expect(validateOutput(nonFinite).ok).toBe(false);

    const badLimit = validateOutput(mixedRun().output, {
      limits: { maxDrawings: Number.NaN },
    });
    expect(badLimit.ok).toBe(false);
    expect(badLimit.diagnostics.some((diagnostic) => diagnostic.code === "invalid-limit")).toBe(true);

    const astOutput = clone(mixedRun().output);
    (astOutput as unknown as Record<string, unknown>).ast = { nodes: [] };
    expect(validateOutput(astOutput).ok).toBe(false);

    const candleLegacy = clone(mixedRun().output);
    const candle = firstCandle(candleLegacy);
    (candle as unknown as Record<string, unknown>).open = [100, 101];
    expect(validateOutput(candleLegacy).ok).toBe(false);
  });

  it("accepts plain shared references and rejects time outside interval slots", () => {
    const shared = clone(mixedRun().output);
    const first = shared.series[0];
    const second = shared.series[1];
    if (first !== undefined && second !== undefined && first.family === "value" && second.family === "value") {
      second.style = first.style;
    }
    expect(validateOutput(shared).ok).toBe(true);

    const future = clone(mixedRun().output);
    const point = firstValue(future).points[0];
    if (point !== undefined) {
      point.time = future.barSpace.endTime + 12_345;
    }
    const futureResult = validateOutput(future);
    expect(futureResult.ok).toBe(false);
    expect(futureResult.diagnostics.some((diagnostic) => diagnostic.code === "off-primary-timeline")).toBe(true);

    const alignedFuture = clone(mixedRun().output);
    const alignedPoint = firstValue(alignedFuture).points[firstValue(alignedFuture).points.length - 1];
    if (alignedPoint !== undefined) {
      alignedPoint.time = alignedFuture.barSpace.endTime + alignedFuture.barSpace.intervalMs * 2;
    }
    expect(validateOutput(alignedFuture).ok).toBe(true);

    const historical = clone(mixedRun().output);
    const historicalPoint = firstValue(historical).points[0];
    if (historicalPoint !== undefined) {
      historicalPoint.time = historical.barSpace.startTime + 12_345;
    }
    const historicalResult = validateOutput(historical);
    expect(historicalResult.ok).toBe(false);
    expect(historicalResult.diagnostics.some((diagnostic) => diagnostic.code === "off-primary-timeline")).toBe(true);
  });

  it("rejects bar-aligned points before the run window when startIndex is nonzero", () => {
    const output = clone(mixedRun().output);
    output.barSpace.startIndex = 100;
    output.barSpace.endIndex = 103;
    output.barSpace.chartBarCount = 104;
    const point = firstValue(output).points[0];
    if (point !== undefined) {
      point.time = output.barSpace.startTime - output.barSpace.intervalMs;
    }
    const result = validateOutput(output);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === "outside-run-range")).toBe(true);

    const drawing = output.drawings.find((entry) => entry.family === "line");
    if (drawing !== undefined && drawing.family === "line") {
      drawing.xloc = "bar_time";
      drawing.x1 = output.barSpace.startTime - output.barSpace.intervalMs;
      drawing.x2 = output.barSpace.startTime;
    }
    expect(validateOutput(output).diagnostics.some(
      (diagnostic) => diagnostic.path.startsWith("output.drawings") && diagnostic.code === "outside-run-range",
    )).toBe(false);
  });

  it("resolves a valid bar_index against a non-zero host start index", () => {
    const output = clone(mixedRun().output);
    output.barSpace.startIndex = 100;
    output.barSpace.endIndex = 103;
    output.barSpace.chartBarCount = 104;
    const line = output.drawings.find((entry) => entry.family === "line");
    if (line !== undefined && line.family === "line") {
      line.xloc = "bar_index";
      line.x1 = 0;
      line.x2 = 3;
    }
    const result = validateOutput(output);
    expect(result.ok).toBe(true);
  });

  it("does not throw on clone-hostile values and rejects them with diagnostics", () => {
    const proxy = new Proxy(clone(mixedRun().output), {});
    expect(() => validateOutput(proxy)).not.toThrow();
    expect(validateOutput(proxy).ok).toBe(false);

    const accessor = clone(mixedRun().output);
    Object.defineProperty(accessor, "bad", {
      enumerable: true,
      get: () => () => undefined,
    });
    expect(() => validateOutput(accessor)).not.toThrow();
    expect(validateOutput(accessor).ok).toBe(false);

    const proxyRun = new Proxy(clone(mixedRun()), {});
    expect(() => validateRun(proxyRun)).not.toThrow();
    expect(validateRun(proxyRun).ok).toBe(false);

    const draft = clone(mixedRun().output) as StudyOutputDraft;
    const proxyDraft = new Proxy(draft, {});
    expect(() => stampOutput(proxyDraft, {
      instanceId: "study-mixed-1",
      revision: mixedRun().output.revision,
      barSpace: {
        startIndex: 0,
        endIndex: 3,
        chartBarCount: 4,
      },
    })).toThrow("structured-cloneable");

    const safeStamp = stampOutputSafe(proxyDraft, {
      instanceId: "study-mixed-1",
      revision: mixedRun().output.revision,
      barSpace: {
        startIndex: 0,
        endIndex: 3,
        chartBarCount: 4,
      },
    });
    expect(safeStamp.ok).toBe(false);
    expect(safeStamp.value).toBeNull();

    const goodDraft = clone(mixedRun().output) as StudyOutputDraft;
    expect(() => stampOutput(goodDraft, {
      instanceId: "study-mixed-1",
      revision: new Proxy(mixedRun().output.revision, {}),
      barSpace: {
        startIndex: 0,
        endIndex: 3,
        chartBarCount: 4,
      },
    })).toThrow("structured-cloneable");

    const stampWithThrowingGetter = {
      get instanceId(): string {
        throw new Error("bad stamp");
      },
      revision: mixedRun().output.revision,
      barSpace: {
        startIndex: 0,
        endIndex: 3,
        chartBarCount: 4,
      },
    };
    expect(() => stampOutput(goodDraft, stampWithThrowingGetter)).toThrow("structured-cloneable");
  });

  it("validates alert references, round-trip state, and data-trace limits", () => {
    const drawingAlert = clone(mixedRun());
    const alert = drawingAlert.alerts[0];
    if (alert !== undefined) {
      alert.seriesId = "draw-line";
    }
    const alertResult = validateRun(drawingAlert);
    expect(alertResult.ok).toBe(false);
    expect(alertResult.diagnostics.some((diagnostic) => diagnostic.code === "unresolved-alert-series")).toBe(true);

    const badRoundTrip = clone(mixedRun());
    const trade = badRoundTrip.roundedTrades?.[0];
    if (trade !== undefined) {
      trade.open = true;
    }
    const tradeResult = validateRun(badRoundTrip);
    expect(tradeResult.ok).toBe(false);
    expect(tradeResult.diagnostics.some((diagnostic) => diagnostic.code === "invalid-trade")).toBe(true);

    const traceLimit = validateRun(mixedRun(), { limits: { maxDataRequestsPerRun: 0 } });
    expect(traceLimit.ok).toBe(false);
    expect(traceLimit.diagnostics.some((diagnostic) => diagnostic.code === "limit-exceeded")).toBe(true);
  });

  it("mints stable ids independent of object key order", () => {
    const first = stableId({ instanceId: "i", family: "value", title: "EMA", ordinal: 0 });
    const reordered = stableId({ ordinal: 0, title: "EMA", family: "value", instanceId: "i" });
    const next = stableId({ instanceId: "i", family: "value", title: "EMA", ordinal: 1 });

    expect(first).toBe(reordered);
    expect(first).not.toBe(next);
    expect(first).toMatch(/^st_[0-9a-f]{16}$/);

    const draft = clone(mixedRun().output) as StudyOutputDraft;
    delete draft.instanceId;
    delete draft.revision;
    delete draft.barSpace.startIndex;
    delete draft.barSpace.endIndex;
    delete draft.barSpace.chartBarCount;
    const stamp = {
      instanceId: mixedRun().output.instanceId,
      revision: mixedRun().output.revision,
      barSpace: {
        startIndex: 0,
        endIndex: 3,
        chartBarCount: 4,
      },
    };
    const firstBuild = stampOutput(draft, stamp);
    const secondBuild = stampOutput(draft, stamp);
    expect(firstBuild.series.map((series) => series.id)).toEqual(
      secondBuild.series.map((series) => series.id),
    );
    expect(firstBuild).toEqual(secondBuild);
  });
});
