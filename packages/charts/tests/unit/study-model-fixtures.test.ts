import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

type JsonObject = Record<string, unknown>;

function loadFixture(relativePath: string): unknown {
  return JSON.parse(
    readFileSync(new URL(relativePath, import.meta.url), "utf8"),
  ) as unknown;
}

function asObject(value: unknown, label: string): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as JsonObject;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`);
  }
  return value;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

function assertAscendingUniqueTimes(values: unknown[], label: string): void {
  const times = values.map((value, index) =>
    asNumber(asObject(value, `${label}[${index}]`).time, `${label}[${index}].time`),
  );

  for (let index = 1; index < times.length; index += 1) {
    const previous = times[index - 1];
    const current = times[index];
    if (previous === undefined || current === undefined || current <= previous) {
      throw new Error(`${label} times must be strictly ascending and unique`);
    }
  }
}

function collectKeys(value: unknown, keys: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectKeys(entry, keys);
    }
    return;
  }

  if (value === null || typeof value !== "object") {
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    keys.add(key);
    collectKeys(entry, keys);
  }
}

describe("study-model mixed fixture", () => {
  const run = asObject(loadFixture("../fixtures/study-model/mixed-run.json"), "run");
  const output = asObject(run.output, "run.output");

  it("covers every output family and keeps top-level ids unique", () => {
    expect(output.contractVersion).toBe("atlas.study-output/1");
    expect(output.instanceId).toBe(run.instanceId);

    const series = asArray(output.series, "output.series").map((entry) =>
      asObject(entry, "series entry"),
    );
    const markers = asArray(output.markers, "output.markers").map((entry) =>
      asObject(entry, "marker entry"),
    );
    const overlays = asArray(output.overlays, "output.overlays").map((entry) =>
      asObject(entry, "overlay entry"),
    );
    const drawings = asArray(output.drawings, "output.drawings").map((entry) =>
      asObject(entry, "drawing entry"),
    );
    const barColors = asArray(output.barColors, "output.barColors").map((entry) =>
      asObject(entry, "bar color entry"),
    );
    const trades = asArray(output.trades, "output.trades").map((entry) =>
      asObject(entry, "trade entry"),
    );
    const profiles = asArray(output.profiles, "output.profiles").map((entry) =>
      asObject(entry, "profile entry"),
    );

    expect(series.filter((entry) => entry.family === "value")).toHaveLength(10);
    expect(series.filter((entry) => entry.family === "candle")).toHaveLength(2);
    expect(markers).toHaveLength(3);
    expect(overlays.filter((entry) => entry.family === "fill")).toHaveLength(2);
    expect(overlays.filter((entry) => entry.family === "background")).toHaveLength(2);
    expect(overlays.filter((entry) => entry.family === "priceLine")).toHaveLength(2);
    expect(overlays.filter((entry) => entry.family === "band")).toHaveLength(2);
    expect(drawings.map((entry) => entry.family)).toEqual([
      "line",
      "box",
      "label",
      "polyline",
      "linefill",
      "table",
    ]);
    expect(barColors).toHaveLength(1);
    expect(trades).toHaveLength(2);
    expect(profiles).toHaveLength(1);

    const topLevelIds = [
      ...series,
      ...markers,
      ...overlays,
      ...drawings,
      ...barColors,
      ...trades,
      ...profiles,
    ].map((entry, index) => asString(entry.id, `element[${index}].id`));

    expect(new Set(topLevelIds).size).toBe(topLevelIds.length);
    expect(topLevelIds).not.toContain("lf-line-1");
    expect(topLevelIds).not.toContain("lf-line-2");
  });

  it("keeps bar-aligned points strictly ascending and unique", () => {
    const series = asArray(output.series, "output.series").map((entry) =>
      asObject(entry, "series entry"),
    );
    const barColors = asArray(output.barColors, "output.barColors").map((entry) =>
      asObject(entry, "bar color entry"),
    );

    for (const entry of series) {
      assertAscendingUniqueTimes(
        asArray(entry.points, "series points"),
        `series ${String(entry.id)}`,
      );
    }

    for (const entry of barColors) {
      assertAscendingUniqueTimes(
        asArray(entry.points, "bar color points"),
        `barColors ${String(entry.id)}`,
      );
    }
  });

  it("resolves fill anchors and keeps table merges inside the grid", () => {
    const series = asArray(output.series, "output.series").map((entry) =>
      asObject(entry, "series entry"),
    );
    const overlays = asArray(output.overlays, "output.overlays").map((entry) =>
      asObject(entry, "overlay entry"),
    );
    const drawings = asArray(output.drawings, "output.drawings").map((entry) =>
      asObject(entry, "drawing entry"),
    );

    const seriesIds = new Set(series.map((entry) => asString(entry.id, "series.id")));
    const priceLineIds = new Set(
      overlays
        .filter((entry) => entry.family === "priceLine")
        .map((entry) => asString(entry.id, "priceLine.id")),
    );

    for (const fill of overlays.filter((entry) => entry.family === "fill")) {
      for (const side of ["from", "to"] as const) {
        const anchor = asObject(fill[side], `fill.${side}`);
        if (anchor.kind === "series") {
          expect(seriesIds.has(asString(anchor.seriesId, `fill.${side}.seriesId`))).toBe(true);
        }
        if (anchor.kind === "priceLine") {
          expect(priceLineIds.has(asString(anchor.priceLineId, `fill.${side}.priceLineId`))).toBe(
            true,
          );
        }
      }
    }

    for (const table of drawings.filter((entry) => entry.family === "table")) {
      const columns = asNumber(table.columns, "table.columns");
      const rows = asNumber(table.rows, "table.rows");
      const merges = asArray(table.merges, "table.merges");

      for (const mergeValue of merges) {
        const merge = asObject(mergeValue, "table.merge");
        const startCol = asNumber(merge.startCol, "merge.startCol");
        const startRow = asNumber(merge.startRow, "merge.startRow");
        const endCol = asNumber(merge.endCol, "merge.endCol");
        const endRow = asNumber(merge.endRow, "merge.endRow");

        expect(startCol).toBeGreaterThanOrEqual(0);
        expect(startRow).toBeGreaterThanOrEqual(0);
        expect(endCol).toBeLessThan(columns);
        expect(endRow).toBeLessThan(rows);
        expect(endCol).toBeGreaterThanOrEqual(startCol);
        expect(endRow).toBeGreaterThanOrEqual(startRow);
      }
    }
  });

  it("keeps run sidecars on StudyRun and out of StudyOutput", () => {
    expect(output).not.toHaveProperty("alerts");
    expect(output).not.toHaveProperty("warnings");
    expect(output).not.toHaveProperty("diagnostics");
    expect(output).not.toHaveProperty("logs");
    expect(output).not.toHaveProperty("strategy");
    expect(output).not.toHaveProperty("dataTrace");

    expect(asArray(run.alerts, "run.alerts")).toHaveLength(2);
    expect(asArray(run.warnings, "run.warnings")).toHaveLength(1);
    expect(asArray(run.diagnostics, "run.diagnostics")).toHaveLength(1);
    expect(asArray(run.logs, "run.logs")).toHaveLength(1);
    expect(asArray(run.roundedTrades, "run.roundedTrades")).toHaveLength(1);
    expect(asArray(run.dataTrace, "run.dataTrace")).toHaveLength(1);
    expect(asObject(run.strategy, "run.strategy").position).toBe(10);
    expect(asObject(run.engine, "run.engine").language).toBe("pine");
  });

  it("keeps band scale contribution explicit", () => {
    const overlays = asArray(output.overlays, "output.overlays").map((entry) =>
      asObject(entry, "overlay entry"),
    );
    const bands = overlays.filter((entry) => entry.family === "band");

    expect(bands.map((entry) => entry.scaleContribution)).toEqual(["none", "price"]);
    expect(bands.map((entry) => entry.axisLabel)).toEqual([false, true]);
  });

  it("contains no deleted output fields", () => {
    const keys = new Set<string>();
    collectKeys(output, keys);

    for (const forbidden of [
      "plots",
      "valueShape",
      "inputValues",
      "propValues",
      "paneId",
      "ownScale",
      "anchorTime",
      "_compareSeries",
      "_injectCompareResults",
      "compareRestoreMode",
    ]) {
      expect(keys).not.toContain(forbidden);
    }

    const invalid = asObject(
      loadFixture("../fixtures/study-model/invalid/legacy-plot-ohlc.json"),
      "invalid fixture",
    );
    const invalidKeys = new Set<string>();
    collectKeys(invalid, invalidKeys);

    expect(invalidKeys).toContain("plots");
    expect(invalidKeys).toContain("valueShape");
    expect(invalidKeys).toContain("open");
    expect(invalidKeys).toContain("high");
    expect(invalidKeys).toContain("low");
    expect(invalidKeys).toContain("close");
  });
});
