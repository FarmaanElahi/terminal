import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import { barCoordinate } from "../src/pine/normalize.js";
import type { Bar, ExecutionHandlers } from "@terminal/charts/core";
import type { PineOutputCapture, TestHandlers } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 103 + index,
  l: 98 + index,
  c: 101 + index,
  v: 1_000 + index,
}));
const source = `//@version=6
indicator("Outputs", overlay=true)
a = plot(close, "Close")
b = plot(open, "Open")
fill(a, b, color.new(color.blue, 80))
hline(100, "Level")
bgcolor(close > open ? color.new(color.green, 85) : na)
barcolor(close > open ? color.green : color.red)
plotshape(close > open, "Up", shape.triangleup, location.abovebar, color.green)
plotchar(close > open, "Dn", "▼", location.belowbar, color.red)
plotshape(close, "Absolute", shape.circle, location.absolute, color.blue)
label.new(bar_index, high, "Label")
box.new(bar_index - 1, high, bar_index, low)
l1 = line.new(bar_index - 2, low, bar_index, high)
l2 = line.new(bar_index - 2, high, bar_index, low)
linefill.new(l1, l2, color.new(color.blue, 70))
var table t = table.new(position.top_right, 1, 1)
table.cell(t, 0, 0, "Cell", tooltip = "Cell detail")
`;
describe("PineEngine outputs", () => {
  it("maps fill styles, arrow heights, curved polylines, and box extension", async () => {
    const fidelitySource = `//@version=6
indicator("Fidelity", overlay=true)
p1 = plot(close, "Close")
p2 = plot(open, "Open")
plot(close, "Force", force_overlay = true)
fill(p1, p2, close > open ? color.new(color.green, 80) : color.new(color.red, 80), fillgaps = true)
plotarrow(close - open, colorup = color.green, colordown = color.red, minheight = 10, maxheight = 50)
if barstate.islast
    polyline.new(array.from(chart.point.from_index(bar_index - 2, low), chart.point.from_index(bar_index - 1, high), chart.point.from_index(bar_index, low)), curved = true, line_style = line.style_arrow_right)
    box.new(bar_index - 3, high, bar_index, low, extend = extend.right)
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: fidelitySource }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "fidelity" }, "fidelity");
    const model = await new Promise<PineOutputCapture>((resolve, reject) => {
      executeWithOutput(engine, {
        prepared,
        market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
        bars,
        inputs: {},
        mode: "static",
        historyState: "complete",
      }, { onCapture: resolve, onError: reject });
    });
    const fill = model.fills[0];
    expect(fill?.points?.some((point) => point.color != null)).toBe(true);
    expect(model.markers.some((marker) => marker.points.some((point) => point.pixelHeight === 50))).toBe(true);
    expect(model.study.plots.some((plot) => plot.overlay === true)).toBe(true);
    expect(model.drawings.some((drawing) =>
      drawing.family === "polyline" && drawing.curved === true && drawing.arrowRight === true
    )).toBe(true);
  });
  it("maps a gradient fill's top/bottom stops", async () => {
    const gradientSource = `//@version=6
indicator("Gradient", overlay=true)
a = plot(close, "A")
b = plot(open, "B")
fill(a, b, 200, 100, color.new(color.red, 50), color.new(color.blue, 50))
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: gradientSource }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "gradient" }, "gradient");
    const model = await new Promise<PineOutputCapture>((resolve, reject) => {
      executeWithOutput(engine, {
        prepared,
        market: { symbol: "NVDA", timeframe: "1D", symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" } },
        bars,
        inputs: {},
        mode: "static",
        historyState: "complete",
      }, { onCapture: resolve, onError: reject });
    });
    const fill = model.fills[0];
    expect(fill?.points?.length).toBe(bars.length);
    expect(fill?.points?.[0]).toMatchObject({ topValue: 200, bottomValue: 100 });
    expect(fill?.points?.[0]?.topColor).toContain("#F23645");
    expect(fill?.points?.[0]?.bottomColor).toContain("#2962FF");
  });
  it("projects future bar_index and bar_time drawing coordinates", () => {
    expect(barCoordinate(bars, bars.length + 12, "bar_index")).toBe(bars.length + 12);
    const last = bars.at(-1)!;
    const step = last.t - bars[bars.length - 2]!.t;
    expect(barCoordinate(bars, last.t + step * 8, "bar_time")).toBe(bars.length - 1 + 8);
  });
  it("applies input.source choices to plot values", async () => {
    const sourceInput = `//@version=6
indicator("Source input", overlay=true)
src = input.source(close, "Source")
plot(src, "Source")
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: sourceInput }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "source-input" }, "source-input");
    const run = (inputs: Record<string, string>) => new Promise<PineOutputCapture>((resolve, reject) => {
      executeWithOutput(engine, {
        prepared,
        market: {
          symbol: "NVDA",
          timeframe: "1D",
          symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
        },
        bars,
        inputs,
        mode: "static",
        historyState: "complete",
      }, {
        onCapture: resolve,
        onError: reject,
      });
    });
    const closeModel = await run({});
    const openModel = await run({ src: "open" });
    const plotId = closeModel.study.plots[0]!.id;
    expect(closeModel.series[plotId]?.values).toEqual(bars.map((bar) => bar.c));
    expect(openModel.series[plotId]?.values).toEqual(bars.map((bar) => bar.o));
    expect(closeModel.study.inputs[0]?.id).toBe("src");
    expect(closeModel.study.inputs[0]?.options).toContain("open");
  });
  it("resolves syminfo for a secondary request.security symbol", async () => {
    const syminfoSource = `//@version=6
indicator("Secondary syminfo")
isSpy = request.security("SPY", "1D", syminfo.ticker == "SPY" ? 1 : 0)
plot(isSpy, "Is SPY")
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: syminfoSource }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "secondary-syminfo" }, "secondary-syminfo");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: {
        symbol: "NVDA",
        timeframe: "1D",
        symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
      },
      bars,
      fetchSeries: async () => bars,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    if (failure) throw failure;
    expect(model).not.toBeNull();
    const plotId = model!.study.plots[0]!.id;
    expect(model!.series[plotId]?.values.at(-1)).toBe(1);
  });
  it("maps strategy fills for chart trade markers", async () => {
    const strategySource = `//@version=6
strategy("Trade probe", overlay=true)
if bar_index == 2
    strategy.entry("Long", strategy.long)
if bar_index == 7
    strategy.close("Long")
`;
    const engine = new PineEngine({ sourceResolver: async () => ({ source: strategySource }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "strategy-trades" }, "strategy-trades");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    executeWithOutput(engine, {
      prepared,
      market: {
        symbol: "NVDA",
        timeframe: "1D",
        symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
      },
      bars,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    if (failure) throw failure;
    expect(model).not.toBeNull();
    expect(model!.trades).toHaveLength(2);
    const [entry, exit] = model!.trades;
    expect(entry).toMatchObject({ kind: "entry", side: "buy", qty: 1, price: 103 });
    expect(exit).toMatchObject({ kind: "exit", side: "sell", qty: 1, price: 108 });
    expect((exit?.price ?? 0) - (entry?.price ?? 0)).toBe(5);
  });
  it("maps fills, levels, backgrounds, markers, and drawings", async () => {
    const engine = new PineEngine({ sourceResolver: async () => ({ source }) });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "outputs" }, "outputs");
    let model: PineOutputCapture | null = null;
    let failure: Error | null = null;
    const handlers: TestHandlers = {
      onCapture: (next) => { model = next; },
      onError: (error) => { failure = error; },
    };
    executeWithOutput(engine, {
      prepared,
      market: {
        symbol: "NVDA",
        timeframe: "1D",
        symbolInfo: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
      },
      bars,
      inputs: {},
      mode: "static",
      historyState: "complete",
    }, handlers);
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
    if (failure) throw failure;
    expect(model).not.toBeNull();
    expect(model!.fills?.length).toBeGreaterThan(0);
    expect(model!.output.overlays.some((overlay) => overlay.family === "priceLine")).toBe(true);
    expect(Object.values(model!.study.plots).some((plot) => plot.type === "bgcolor")).toBe(true);
    const barColor = model!.study.plots.find((plot) => plot.type === "barcolor");
    expect(barColor).toBeDefined();
    expect(model!.series[barColor!.id]?.colors?.some((color) => color != null)).toBe(true);
    const marker = model!.study.plots.find((plot) => plot.type === "marker" && plot.markerLocation === "above_bar");
    expect(marker?.scaleContribution).toBe("none");
    const absolute = model!.study.plots.find((plot) => plot.type === "marker" && plot.markerLocation === "absolute");
    expect(absolute?.scaleContribution).toBe("price");
    expect(Object.values(model!.study.plots).some((plot) => plot.type === "chars")).toBe(true);
    expect(model!.drawings.some((drawing) => drawing.family === "label")).toBe(true);
    expect(model!.drawings.some((drawing) => drawing.family === "box")).toBe(true);
    expect(model!.drawings.some((drawing) => drawing.family === "table")).toBe(true);
    expect(model!.drawings.some((drawing) => drawing.family === "linefill")).toBe(true);
    const table = model!.drawings.find((drawing) => drawing.family === "table");
    expect(table?.family).toBe("table");
    if (table?.family === "table") expect(table.cells.flat()[0]?.tooltip).toBe("Cell detail");
  });
});
