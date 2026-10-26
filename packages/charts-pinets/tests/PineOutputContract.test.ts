import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { PineEngine } from "../src/PineEngine.js";
import { PineWorkerEngine } from "../src/PineWorkerEngine.js";
import { installPineWorker } from "../src/worker/index.js";
import type { PineWorkerIn, PineWorkerLike, PineWorkerOut } from "../src/worker/protocol.js";
import { StudySessionHost, assembleStudyRun } from "@terminal/charts/core";
import type { Bar, StudyOutputDraft, StudyRun } from "@terminal/charts/core";
import { installFakeDom } from "../../charts/tests/helpers/fake-dom.js";
import { fakeMarket } from "../../charts/tests/helpers/study-model-session-fixture.js";
import { executeWithOutput } from "./support/pine-output.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string =>
  readFileSync(path.join(here, "interface", "fixtures", name), "utf8");

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 103 + index,
  l: 98 + index,
  c: 101 + index,
  v: 1_000 + index,
}));

interface RunResult {
  draft: StudyOutputDraft;
  warnings: string[];
}

async function runInProcess(
  source: string,
  barsForRun: readonly Bar[] = bars,
  inputs: Record<string, number | string | boolean> = {},
): Promise<RunResult> {
  const engine = new PineEngine({ sourceResolver: async () => ({ source, revision: "output-v1" }) });
  const prepared = await engine.prepare({ engine: "pine", scriptId: "output-contract" }, "output-in-process");
  const warnings: string[] = [];
  let draft: StudyOutputDraft | null = null;
  await new Promise<void>((resolve, reject) => {
    executeWithOutput(engine, {
      prepared,
      market: fakeMarket,
      bars: barsForRun,
      inputs,
      mode: "static",
      historyState: "complete",
    }, {
      onOutput: (next) => { draft = next; },
      onWarning: (warning) => { warnings.push(warning.message); },
      onDone: () => resolve(),
      onError: reject,
    });
  });
  if (!draft) throw new Error("Pine draft was not emitted");
  return { draft, warnings };
}

class LocalWorker implements PineWorkerLike {
  private mainListener: ((event: { data: PineWorkerOut }) => void) | null = null;
  private workerListener: ((event: { data: PineWorkerIn }) => void) | null = null;

  constructor() {
    installPineWorker({
      postMessage: (message) => queueMicrotask(() => this.mainListener?.({ data: message })),
      addEventListener: (_type, listener) => { this.workerListener = listener; },
    });
  }

  postMessage(message: unknown): void {
    queueMicrotask(() => this.workerListener?.({ data: message as PineWorkerIn }));
  }

  addEventListener(_type: "message", listener: (event: { data: PineWorkerOut }) => void): void {
    this.mainListener = listener;
  }
}

async function runWorker(
  source: string,
  barsForRun: readonly Bar[] = bars,
  inputs: Record<string, number | string | boolean> = {},
): Promise<RunResult> {
  const engine = new PineWorkerEngine({
    sourceResolver: async () => ({ source, revision: "output-v1" }),
    createWorker: () => new LocalWorker(),
  });
  const prepared = await engine.prepare({ engine: "pine", scriptId: "output-contract" }, "output-worker");
  const warnings: string[] = [];
  let draft: StudyOutputDraft | null = null;
  await new Promise<void>((resolve, reject) => {
    executeWithOutput(engine, {
      prepared,
      market: fakeMarket,
      bars: barsForRun,
      inputs,
      mode: "static",
      historyState: "complete",
    }, {
      onOutput: (next) => { draft = next; },
      onWarning: (warning) => { warnings.push(warning.message); },
      onDone: () => resolve(),
      onError: reject,
    });
  });
  if (!draft) throw new Error("Pine worker draft was not emitted");
  return { draft, warnings };
}

function assemble(draft: StudyOutputDraft, barsForRun: readonly Bar[] = bars): StudyRun {
  const result = assembleStudyRun(draft, {
    instanceId: "pine-contract",
    runId: "pine-contract:0",
    sequence: 0,
    cause: "initial",
    mode: "static",
    dataRevision: "output-v1",
    barTimes: barsForRun.map((bar) => bar.t),
    startedAt: 0,
  });
  if (!result.run) {
    throw new Error(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n"));
  }
  return result.run;
}

installFakeDom();

describe("Pine study output contract", () => {
  it("maps every current Pine output family into a valid StudyOutputDraft", async () => {
    const { draft } = await runInProcess(`//@version=6
indicator("Outputs", overlay=true)
a = plot(close, "Close")
b = plot(open, "Open")
fill(a, b, color.new(color.blue, 80))
hline(100, "Level")
bgcolor(close > open ? color.new(color.green, 85) : na)
barcolor(close > open ? color.green : color.red)
plotshape(close > open, "Up", shape.triangleup, location.abovebar, color.green)
plotchar(close < open, "Dn", "▼", location.belowbar, color.red)
plotshape(close, "Absolute", shape.circle, location.absolute, color.blue)
label.new(bar_index, high, "Label")
box.new(bar_index - 1, high, bar_index, low)
l1 = line.new(bar_index - 2, low, bar_index, high)
l2 = line.new(bar_index - 2, high, bar_index, low)
linefill.new(l1, l2, color.new(color.blue, 70))
var table t = table.new(position.top_right, 1, 1)
table.cell(t, 0, 0, "Cell", tooltip = "Cell detail")
`);
    const run = assemble(draft);
    expect(run.output.series.length).toBeGreaterThanOrEqual(2);
    expect(run.output.markers.length).toBeGreaterThanOrEqual(2);
    expect(run.output.barColors).toHaveLength(1);
    expect(run.output.overlays.some((overlay) => overlay.family === "fill")).toBe(true);
    expect(run.output.overlays.some((overlay) => overlay.family === "background")).toBe(true);
    expect(run.output.overlays.some((overlay) => overlay.family === "priceLine")).toBe(true);
    expect(run.output.drawings.some((drawing) => drawing.family === "label")).toBe(true);
    expect(run.output.drawings.some((drawing) => drawing.family === "box")).toBe(true);
    expect(run.output.drawings.some((drawing) => drawing.family === "line")).toBe(true);
    expect(run.output.drawings.some((drawing) => drawing.family === "linefill")).toBe(true);
    expect(run.output.drawings.some((drawing) => drawing.family === "table")).toBe(true);
  });

  it("maps candle/bar, colors, display, force_overlay, offset, show_last, and hline", async () => {
    const candle = await runInProcess(fixture("candles-colors.pine"));
    const candleRun = assemble(candle.draft);
    expect(candleRun.output.series.some((series) => series.family === "candle" && series.render === "candle")).toBe(true);
    expect(candleRun.output.series.some((series) => series.family === "candle" && series.render === "ohlcBar")).toBe(true);
    expect(candleRun.output.barColors).toHaveLength(1);
    expect(candleRun.output.overlays.some((overlay) => overlay.family === "background")).toBe(true);

    const styles = await runInProcess(fixture("plot-styles.pine"), bars, { length: 4, offset: 2, baseline: 0.5 });
    const styleRun = assemble(styles.draft);
    const close = styleRun.output.series.find((series) => series.family === "value" && series.title === "Close");
    const openBreak = styleRun.output.series.find((series) => series.family === "value" && series.title === "Open break");
    const delta = styleRun.output.series.find((series) => series.family === "value" && series.title === "Delta columns");
    expect(close?.family).toBe("value");
    expect(close?.family === "value" ? close.style.width : null).toBe(2);
    expect(openBreak?.family === "value" ? openBreak.render : null).toBe("lineBreaks");
    expect(openBreak?.family === "value" ? openBreak.points.filter((point) => point.value !== null).length : 0).toBe(6);
    expect(delta?.family === "value" ? delta.baseline : null).toBe(0.5);
    expect(styleRun.output.overlays.some((overlay) => overlay.family === "priceLine")).toBe(true);
  });

  it("maps display targets, force_overlay, offset retiming, and hline style", async () => {
    const { draft } = await runInProcess(`//@version=6
indicator("Presentation", overlay=false)
plot(close, "Hidden", display = display.none)
plot(close, "Scale only", display = display.price_scale)
plot(close, "Legend only", display = display.status_line)
plot(close, "Forced", force_overlay = true)
plot(close, "Shifted", offset = 2)
hline(105, "Dotted", linestyle = hline.style_dotted)
`);
    const run = assemble(draft);
    const hidden = run.output.series.find((series) => series.title === "Hidden");
    expect(hidden?.display).toEqual({ pane: false, priceScale: false, legend: false, dataWindow: false });
    const scale = run.output.series.find((series) => series.title === "Scale only");
    expect(scale?.display).toMatchObject({ pane: false, priceScale: true });
    const legend = run.output.series.find((series) => series.title === "Legend only");
    expect(legend?.display).toMatchObject({ pane: false, legend: true });
    const forced = run.output.series.find((series) => series.title === "Forced");
    expect(forced?.pane).toBe("price");
    const shifted = run.output.series.find((series) => series.title === "Shifted");
    expect(shifted?.family === "value" ? shifted.points.at(-1)?.time : null).toBe(
      bars[bars.length - 1]!.t + 2 * (bars[1]!.t - bars[0]!.t),
    );
    expect(run.output.overlays.find((overlay) => overlay.family === "priceLine")).toMatchObject({
      title: "Dotted",
      lineStyle: "dotted",
    });
  });

  it("maps marker text semantics and force_overlay panes", async () => {
    const { draft } = await runInProcess(fixture("shapes-text.pine"));
    const run = assemble(draft);
    const triangle = run.output.markers.find((marker) => marker.title === "Triangle");
    expect(triangle?.points[0]?.text).toBe("UP\n");
    expect(triangle?.pane).toBe("price");
    const star = run.output.markers.find((marker) => marker.title === "Star");
    expect(star?.points[0]?.text).toBe("★");
    expect(run.output.drawings.find((drawing) => drawing.family === "label")).toMatchObject({
      text: "Label\nBold",
      style: "label_up",
      yloc: "abovebar",
      bold: true,
    });
  });

  it("maps gradient fills, arrow pixel heights, and merged tables", async () => {
    const gradient = await runInProcess(`//@version=6
indicator("Gradient", overlay=true)
a = plot(close, "A")
b = plot(open, "B")
fill(a, b, 200, 100, color.new(color.red, 50), color.new(color.blue, 50))
`);
    const gradientRun = assemble(gradient.draft);
    const fill = gradientRun.output.overlays.find((overlay) => overlay.family === "fill");
    expect(fill?.family === "fill" ? fill.points?.[0] : null).toMatchObject({
      topValue: 200,
      bottomValue: 100,
    });

    const arrows = await runInProcess(`//@version=6
indicator("Arrows", overlay=true)
plotarrow(close - open, "Arrow", colorup = color.green, colordown = color.red, minheight = 10, maxheight = 50)
`);
    const arrowRun = assemble(arrows.draft);
    expect(arrowRun.output.markers[0]?.points.some((point) => point.pixelHeight === 50)).toBe(true);

    const drawings = await runInProcess(fixture("drawings-table.pine"));
    const drawingRun = assemble(drawings.draft);
    const table = drawingRun.output.drawings.find((drawing) => drawing.family === "table");
    expect(table?.family).toBe("table");
    if (table?.family === "table") {
      expect(table.merges).toContainEqual({
        startCol: 0,
        startRow: 0,
        endCol: 1,
        endRow: 0,
      });
      expect(table.cells[0]?.[0]?.text).toBe("Merged header");
      expect(table.cells[1]?.[1]?.text).toBe("123.45");
      expect(table.cells[1]?.[1]?.hAlign).toBe("right");
    }
  });

  it("produces identical drafts in-process and through the worker", async () => {
    const source = fixture("plot-styles.pine");
    const inputs = { length: 4, offset: 2, baseline: 0.5 };
    const [inProcess, worker] = await Promise.all([
      runInProcess(source, bars, inputs),
      runWorker(source, bars, inputs),
    ]);
    expect(worker.draft).toEqual(inProcess.draft);
    assemble(worker.draft);
  });

  it("keeps worker parity for candle, marker, fill, and drawing families", async () => {
    const source = `//@version=6
indicator("Parity families", overlay=true)
a = plot(close, "Close")
b = plot(open, "Open")
fill(a, b, color.new(color.blue, 80))
plotcandle(open, high, low, close, "Candle", color = color.green, wickcolor = color.lime, bordercolor = color.teal)
plotshape(close > open, "Up", shape.triangleup, location.abovebar, color.green)
barcolor(close > open ? color.green : color.red)
bgcolor(close > open ? color.new(color.blue, 85) : na)
label.new(bar_index, high, "Label", style = label.style_label_up)
`;
    const [inProcess, worker] = await Promise.all([
      runInProcess(source),
      runWorker(source),
    ]);
    expect(worker.draft).toEqual(inProcess.draft);
    const run = assemble(worker.draft);
    expect(run.output.series.some((series) => series.family === "candle")).toBe(true);
    expect(run.output.markers.length).toBeGreaterThan(0);
    expect(run.output.drawings.some((drawing) => drawing.family === "label")).toBe(true);
  });

  it("drives the Phase 4 session host with a host-stamped Pine run", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: fixture("plot-styles.pine"), revision: "host-v1" }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "host-session" }, "host-session");
    const runs: StudyRun[] = [];
    const host = new StudySessionHost({
      engine,
      prepared,
      instanceId: "pine-host-session",
      getBars: () => bars,
      getMarket: () => fakeMarket,
      dataRevision: () => "host-v1",
      inputs: { length: 4, offset: 2, baseline: 0.5 },
      onRun: (run) => runs.push(run),
    });
    host.start();
    await vi.waitFor(() => { expect(runs).toHaveLength(1); }, { timeout: 5_000, interval: 20 });
    const run = runs[0]!;
    expect(run.instanceId).toBe("pine-host-session");
    expect(run.output.revision.sequence).toBe(0);
    expect(run.output.barSpace.startIndex).toBe(0);
    expect(run.output.barSpace.chartBarCount).toBe(bars.length);
    expect(run.output.series.length).toBeGreaterThan(0);
    host.stop();
  });

  it("respects study-pane backgrounds, show_last colors, and invisible drawing styles", async () => {
    const background = await runInProcess(`//@version=6
indicator("Study background", overlay=false)
plot(close, "Close")
bgcolor(color.new(color.red, 80), show_last = 5)
barcolor(color.new(color.blue, 80), show_last = 5)
`);
    const backgroundRun = assemble(background.draft);
    const bg = backgroundRun.output.overlays.find((overlay) => overlay.family === "background");
    expect(bg).toMatchObject({ pane: "study" });
    expect(bg?.family === "background" ? bg.runs.length : 0).toBe(1);
    expect(backgroundRun.output.barColors[0]?.points.length).toBe(5);

    const invisible = await runInProcess(`//@version=6
indicator("Invisible styles", overlay=true)
if barstate.islast
    line.new(bar_index - 3, low, bar_index, high, color = na)
    label.new(bar_index, high, "No bubble", color = na)
`);
    const invisibleRun = assemble(invisible.draft);
    expect(invisibleRun.output.drawings.find((drawing) => drawing.family === "line")).toMatchObject({
      invisible: true,
    });
    expect(invisibleRun.output.drawings.find((drawing) => drawing.family === "label")).toMatchObject({
      noFill: true,
    });
  });

  it("keeps a force-overlaid linefill and its child lines on the price pane", async () => {
    const { draft } = await runInProcess(`//@version=6
indicator("Overlay linefill", overlay=false)
if barstate.islast
    l1 = line.new(bar_index - 3, low, bar_index, high, force_overlay = true)
    l2 = line.new(bar_index - 3, high, bar_index, low, force_overlay = true)
    linefill.new(l1, l2, color.new(color.blue, 70))
`);
    const run = assemble(draft);
    const fill = run.output.drawings.find((drawing) => drawing.family === "linefill");
    expect(fill?.pane).toBe("price");
    if (fill?.family === "linefill") {
      expect(fill.line1.pane).toBe("price");
      expect(fill.line2.pane).toBe("price");
    }
  });

  it("preserves pre-run drawing indices for suffix runs and per-arrow outputs", async () => {
    const suffixSource = `//@version=6
indicator("Suffix drawing", overlay=true)
if barstate.islast
    line.new(bar_index - 24, low, bar_index - 23, high)
`;
    const fullTimeline = Array.from({ length: 30 }, (_, index) => ({
      ...bars[0]!,
      t: bars[0]!.t + index * 86_400_000,
    }));
    const suffix = await runInProcess(suffixSource, fullTimeline.slice(10));
    const suffixRun = assemble(suffix.draft, fullTimeline);
    const line = suffixRun.output.drawings.find((drawing) => drawing.family === "line");
    expect(line?.xloc).toBe("bar_index");
    expect(line?.family === "line" ? line.x1 : null).toBe(-5);

    const arrows = await runInProcess(`//@version=6
indicator("Multiple arrows", overlay=true)
plotarrow(close - open, "Up arrow", colorup = color.green, colordown = color.red)
plotarrow(open - close, "Down arrow", colorup = color.blue, colordown = color.orange)
`);
    const arrowRun = assemble(arrows.draft);
    expect(arrowRun.output.markers.map((marker) => marker.title)).toEqual(["Up arrow", "Down arrow"]);
    expect(new Set(arrowRun.output.markers.map((marker) => marker.id)).size).toBe(2);

    const offsetFill = await runInProcess(`//@version=6
indicator("Offset fill", overlay=true)
a = plot(close, "A", offset = 2)
b = plot(open, "B", offset = 2)
fill(a, b, color.new(color.blue, 80))
`);
    const offsetRun = assemble(offsetFill.draft);
    const fill = offsetRun.output.overlays.find((overlay) => overlay.family === "fill");
    expect(fill?.family === "fill" ? fill.points?.at(-1)?.time : null).toBe(
      bars[bars.length - 1]!.t + 2 * 86_400_000,
    );
  });

  it("exposes strategy state and trades through the context sidecar", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: `//@version=6
strategy("Trade context", overlay=true)
if bar_index == 2
    strategy.entry("Long", strategy.long)
if bar_index == 7
    strategy.close("Long")
`, revision: "strategy-v1" }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "strategy-context" }, "strategy-context");
    let session: ReturnType<PineEngine["execute"]> | null = null;
    let draft: StudyOutputDraft | null = null;
    await new Promise<void>((resolve, reject) => {
      session = executeWithOutput(engine, {
        prepared,
        market: fakeMarket,
        bars,
        inputs: {},
        mode: "static",
        historyState: "complete",
      }, {
        onOutput: (next) => { draft = next; resolve(); },
        onError: reject,
      });
    });
    expect(draft).not.toBeNull();
    const snapshot = await session!.getContext!(["strategy", "trades"]);
    expect(snapshot?.strategy).toBeDefined();
    expect(snapshot?.trades?.[0]).toMatchObject({
      side: "long",
      entryPrice: 103,
      exitPrice: 108,
    });
    session!.stop();
  });

  it("defers a Pine static run created during backfill until history completes", async () => {
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: fixture("candles-colors.pine"), revision: "backfill-v1" }),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "backfill" }, "backfill");
    const runs: StudyRun[] = [];
    const host = new StudySessionHost({
      engine,
      prepared,
      instanceId: "pine-backfill",
      getBars: () => bars,
      getMarket: () => fakeMarket,
      dataRevision: () => "backfill-v1",
      historyState: "backfill",
      onRun: (run) => runs.push(run),
    });
    host.start();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(runs).toHaveLength(0);
    host.notifyBars("complete");
    await vi.waitFor(() => { expect(runs).toHaveLength(1); }, { timeout: 5_000, interval: 20 });
    expect(runs[0]?.cause).toBe("backfill");
    expect(runs[0]?.output.barSpace.completeness).toBe("complete");
    host.stop();
  });

  it("maps strategy trades and keeps streaming points unique", async () => {
    const { draft } = await runInProcess(`//@version=6
strategy("Trade probe", overlay=true)
if bar_index == 2
    strategy.entry("Long", strategy.long)
if bar_index == 7
    strategy.close("Long")
`);
    const run = assemble(draft);
    expect(run.output.trades).toHaveLength(2);
    expect(run.output.trades[0]).toMatchObject({ side: "buy", kind: "entry" });
    expect(run.output.trades[1]).toMatchObject({ side: "sell", kind: "exit" });

    const engine = new PineEngine({
      sourceResolver: async () => ({ source: fixture("plot-styles.pine"), revision: "stream-v1" }),
      streamIntervalMs: 20,
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "stream-dedupe" }, "stream-dedupe");
    const liveBars = [...bars];
    const drafts: StudyOutputDraft[] = [];
    const session = executeWithOutput(engine, {
      prepared,
      market: fakeMarket,
      bars: liveBars,
      getBars: () => liveBars,
      inputs: { length: 4, offset: 0, baseline: 0 },
      mode: "live",
      historyState: "complete",
    }, {
      onOutput: (next) => { drafts.push(next); },
    });
    await vi.waitFor(() => { expect(drafts.length).toBeGreaterThan(0); }, { timeout: 5_000, interval: 25 });
    const last = liveBars[liveBars.length - 1]!;
    liveBars[liveBars.length - 1] = { ...last, c: last.c + 4, h: Math.max(last.h, last.c + 4) };
    session.notifyBars();
    await vi.waitFor(() => {
      const latest = drafts.at(-1);
      const close = latest?.series.find((series) => series.family === "value" && series.title === "Close");
      expect(close?.family === "value" ? close.points.at(-1)?.value : null).toBe(last.c + 4);
    }, { timeout: 5_000, interval: 25 });
    const latest = drafts.at(-1)!;
    for (const series of latest.series) {
      const times = series.points.map((point) => point.time);
      expect(new Set(times).size).toBe(times.length);
    }
    for (const marker of latest.markers) {
      const times = marker.points.map((point) => point.time);
      expect(new Set(times).size).toBe(times.length);
    }
    session.stop();
  });
});
