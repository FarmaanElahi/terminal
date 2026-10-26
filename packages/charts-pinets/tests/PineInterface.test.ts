import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar, EngineWarning } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string =>
  readFileSync(path.join(here, "interface", "fixtures", name), "utf8");
const bars: Bar[] = Array.from({ length: 24 }, (_, index) => {
  const close = 100 + index * 1.25 + (index % 3) * 0.5;
  return {
    t: Date.UTC(2024, 0, 1 + index),
    o: close - 0.75,
    h: close + 1.5,
    l: close - 1.25,
    c: close,
    v: 1_000 + index * 50,
  };
});
const symbolInfo = {
  symbol: "NVDA",
  name: "NVIDIA",
  exchange: "NASDAQ",
  currency: "USD",
  type: "equity",
} as const;
async function runFixture(
  filename: string,
  inputs: Record<string, number | string | boolean> = {},
): Promise<{ model: PineOutputCapture; warnings: EngineWarning[] }> {
  const source = fixture(filename);
  const engine = new PineEngine({
    sourceResolver: async () => ({ source, revision: "interface-v1" }),
  });
  const prepared = await engine.prepare(
    { engine: "pine", scriptId: filename.replace(/\.pine$/, "") },
    filename,
  );
  let model: PineOutputCapture | null = null;
  let failure: Error | null = null;
  const warnings: EngineWarning[] = [];
  executeWithOutput(engine, {
    prepared,
    market: { symbol: "NVDA", timeframe: "1D", symbolInfo },
    bars,
    inputs,
    mode: "static",
    historyState: "complete",
  }, {
    onCapture: (next) => { model = next; },
    onWarning: (warning) => { warnings.push(warning); },
    onError: (error) => { failure = error; },
  });
  await vi.waitFor(() => {
    if (failure) throw failure;
    if (!model) throw new Error("Pine model was not emitted");
  }, { timeout: 5_000, interval: 10 });
  if (!model) throw new Error("Pine model was not emitted");
  return { model, warnings };
}
/**
 * Stable subset of the engine output that the chart consumes. This intentionally
 * excludes timing and engine internals; a failure means a change in the
 * PineTS-to-Atlas contract, not a change in PineTS arithmetic.
 */
function contract(model: PineOutputCapture, warnings: readonly EngineWarning[]) {
  return {
    language: model.language,
    meta: model.meta,
    inputs: model.inputs,
    inputValues: model.inputValues,
    study: model.study,
    series: model.series,
    fills: model.fills,
    markers: model.markers,
    drawings: model.drawings,
    trades: model.trades,
    warnings,
  };
}
function plotByTitle(model: PineOutputCapture, title: string) {
  const plot = model.study.plots.find((item) => item.title === title);
  if (!plot) throw new Error(`Missing plot "${title}"`);
  return plot;
}
function resultByTitle(model: PineOutputCapture, title: string) {
  const plot = plotByTitle(model, title);
  const result = model.series[plot.id];
  if (!result) throw new Error(`Missing result for plot "${title}"`);
  return result;
}
describe("PineTS to Atlas interface contract", () => {
  it("maps plot styles, inputs, offsets, colors, and levels", async () => {
    const { model, warnings } = await runFixture("plot-styles.pine", {
      length: 4,
      offset: 2,
      baseline: 0.5,
    });
    expect(model.meta.overlay).toBe(true);
    expect(model.study.pane).toBe("main");
    expect(model.study.shortName).toBe(model.meta.title);
    expect(model.study.inputs.map((input) => [input.id, input.type, input.default])).toEqual([
      ["length", "number", 3],
      ["offset", "number", 1],
      ["baseline", "number", 0],
    ]);
    expect(plotByTitle(model, "Close")).toMatchObject({ type: "line", width: 2, color: "#2962FF" });
    expect(plotByTitle(model, "Open break")).toMatchObject({ type: "line-breaks", offset: 2 });
    expect(plotByTitle(model, "Delta columns")).toMatchObject({ type: "columns", baseline: 0.5 });
    expect(plotByTitle(model, "Average")).toMatchObject({ type: "stepline", width: 1 });
    expect(plotByTitle(model, "Histogram")).toMatchObject({ type: "histogram" });
    expect(plotByTitle(model, "Area")).toMatchObject({ type: "area" });
    expect(plotByTitle(model, "Circles")).toMatchObject({ type: "circles" });
    expect(plotByTitle(model, "Cross")).toMatchObject({ type: "cross" });
    expect(resultByTitle(model, "Average").colors?.every((color) => color === "#2962ff")).toBe(true);
    const level = model.output.overlays.find((overlay) => overlay.family === "priceLine");
    expect(level).toMatchObject({ title: "Reference", price: 100, lineStyle: "dashed" });
    expect(contract(model, warnings)).toMatchSnapshot();
  });
  it("maps synthetic candle/bar colors and background/bar colors", async () => {
    const { model, warnings } = await runFixture("candles-colors.pine");
    expect(model.meta.overlay).toBe(true);
    expect(model.study.pane).toBe("main");
    expect(plotByTitle(model, "Synthetic candle").type).toBe("candle");
    expect(plotByTitle(model, "OHLC bars").type).toBe("ohlc");
    expect(model.study.plots.find((plot) => plot.type === "barcolor")?.type).toBe("barcolor");
    expect(model.study.plots.find((plot) => plot.type === "bgcolor")?.type).toBe("bgcolor");
    expect(resultByTitle(model, "Synthetic candle").bodyColors?.[0]).toBe("#4CAF50");
    expect(resultByTitle(model, "Synthetic candle").wickColors?.[0]).toBe("#00E676");
    expect(resultByTitle(model, "Synthetic candle").borderColors?.[0]).toBe("#089981");
    const barColor = model.study.plots.find((plot) => plot.type === "barcolor");
    expect(barColor && resultByTitle(model, barColor.title).colors?.[0]).toBe("#4CAF50");
    const background = model.study.plots.find((plot) => plot.type === "bgcolor");
    expect(background && resultByTitle(model, background.title).colors?.[0]).toBe("#2962FF26");
    expect(contract(model, warnings)).toMatchSnapshot();
  });
  it("maps shape marks, chars, arrows, and label text semantics", async () => {
    const { model, warnings } = await runFixture("shapes-text.pine");
    expect(model.meta.overlay).toBe(true);
    expect(model.study.pane).toBe("main");
    expect(plotByTitle(model, "Triangle")).toMatchObject({
      type: "marker",
      markerShape: "triangle_up",
      markerLocation: "above_bar",
      size: 13,
    });
    expect(plotByTitle(model, "Star")).toMatchObject({
      type: "chars",
      markerLocation: "below_bar",
      size: 10,
    });
    expect(resultByTitle(model, "Triangle").texts?.find((text) => text != null)).toBe("UP\n");
    expect(resultByTitle(model, "Star").texts?.find((text) => text != null)).toBe("★");
    expect(model.markers.some((marker) => marker.points.some((point) => point.shape === "arrowUp"))).toBe(true);
    expect(model.drawings.find((drawing) => drawing.family === "label")).toMatchObject({
      text: "Label\nBold",
      style: "label_up",
      yloc: "abovebar",
      size: "large",
      bold: true,
      textAlign: "left",
      tooltip: "label tip",
    });
    expect(contract(model, warnings)).toMatchSnapshot();
  });
  it("maps lines, linefills, boxes, labels, merged tables, and formatting", async () => {
    const { model, warnings } = await runFixture("drawings-table.pine");
    expect(model.meta.overlay).toBe(true);
    expect(model.study.pane).toBe("main");
    const drawings = model.drawings ?? [];
    expect(drawings.filter((drawing) => drawing.family === "line")).toHaveLength(2);
    expect(drawings.some((drawing) => drawing.family === "linefill")).toBe(true);
    expect(drawings.find((drawing) => drawing.family === "box")).toMatchObject({
      text: "Box\ntext",
      hAlign: "center",
      vAlign: "center",
      textSize: "normal",
    });
    expect(drawings.find((drawing) => drawing.family === "label")).toMatchObject({
      text: "Shape circle",
      style: "circle",
      yloc: "belowbar",
      size: "normal",
    });
    const table = drawings.find((drawing) => drawing.family === "table");
    if (!table || table.family !== "table") throw new Error("expected mapped table");
    expect(table.position).toBe("top_right");
    expect(table.cells.flat().find((cell) => cell?.text === "Merged header")).toMatchObject({
      hAlign: "center",
      vAlign: "center",
      textSize: "normal",
    });
    expect(table.merges).toContainEqual({ startCol: 0, startRow: 0, endCol: 1, endRow: 0 });
    expect(table.cells.flat().find((cell) => cell?.text === "123.45")).toMatchObject({
      hAlign: "right",
      textSize: "small",
    });
    expect(contract(model, warnings)).toMatchSnapshot();
  });
});
