import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/PineEngine.js";
import type { Bar, StudyContext } from "@terminal/charts/core";
import { StudyEngine } from "@terminal/charts/core";
import type { PineOutputCapture } from "./support/pine-output.js";
import { executeWithOutput } from "./support/pine-output.js";
const bars: Bar[] = Array.from({ length: 80 }, (_, index) => {
  const close = 100 + index * 0.7 + Math.sin(index / 4) * 3;
  return {
    t: Date.UTC(2024, 0, 1 + index),
    o: close - 0.4,
    h: close + 1.2,
    l: close - 1.1,
    c: close,
    v: 1_000 + (index % 7) * 120,
  };
});
const context: StudyContext = {
  bars,
  symbol: { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: { timezone: "UTC", open: "00:00", close: "23:59", weekdays: [1, 2, 3, 4, 5, 6, 7] },
  visible: { from: 0, to: bars.length - 1 },
};
async function run(source: string, inputs: Record<string, number> = {}): Promise<PineOutputCapture> {
  const engine = new PineEngine({ sourceResolver: async () => ({ source }) });
  const prepared = await engine.prepare({ engine: "pine", scriptId: "parity" }, "parity");
  let model: PineOutputCapture | null = null;
  let failure: Error | null = null;
  executeWithOutput(engine, {
    prepared,
    market: { symbol: "NVDA", timeframe: "1D", symbolInfo: context.symbol },
    bars,
    inputs,
    mode: "static",
    historyState: "complete",
  }, {
    onCapture: (next) => { model = next; },
    onError: (error) => { failure = error; },
  });
  await new Promise<void>((resolve) => setTimeout(resolve, 120));
  if (failure) throw failure;
  if (!model) throw new Error("Pine model was not emitted.");
  return model;
}
function plotValues(model: PineOutputCapture, title: string): (number | null)[] {
  const plot = model.study.plots.find((item) => item.title === title) ?? model.study.plots[0];
  if (!plot) return [];
  return model.series[plot.id]?.values ?? [];
}
function expectParity(
  model: PineOutputCapture,
  nativeValues: readonly (number | null)[],
  title: string,
  tolerance = 1e-6,
): void {
  const pineValues = plotValues(model, title);
  expect(pineValues).toHaveLength(nativeValues.length);
  for (let index = 0; index < nativeValues.length; index += 1) {
    const pine = pineValues[index];
    const native = nativeValues[index];
    if (pine == null || native == null) {
      expect(pine ?? null).toBe(native ?? null);
      continue;
    }
    expect(pine).toBeCloseTo(native, tolerance);
  }
}function nativeValues(evaluation: ReturnType<StudyEngine["evaluateOne"]>, key: string): (number | null)[] {
  const series = evaluation.outputDraft?.series.find((item) => item.family === "value" && item.key === key);
  return series?.family === "value" ? series.points.map((point) => point.value) : [];
}

describe("native vs Pine parity", () => {
  it("matches EMA", async () => {
    const model = await run(`//@version=6
indicator("EMA", overlay=true)
len = input.int(10, "Length")
plot(ta.ema(close, len), "EMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "ema", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "ema"), "EMA");
  });
  it("matches RSI", async () => {
    const model = await run(`//@version=6
indicator("RSI", overlay=false)
len = input.int(14, "Length")
plot(ta.rsi(close, len), "RSI")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "rsi", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "rsi"), "RSI", 1e-5);
  });
  it("matches MACD plots", async () => {
    const model = await run(`//@version=6
indicator("MACD", overlay=false)
[macdLine, signalLine, histLine] = ta.macd(close, 12, 26, 9)
plot(macdLine, "MACD")
plot(signalLine, "Signal")
plot(histLine, "Histogram", style=plot.style_histogram)
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "macd", inputs: {} }, context);
    expectParity(model, nativeValues(native, "macd"), "MACD", 1e-5);
    expectParity(model, nativeValues(native, "signal"), "Signal", 1e-5);
    expectParity(model, nativeValues(native, "histogram"), "Histogram", 1e-5);
  });
  it("matches HMA", async () => {
    const model = await run(`//@version=6
indicator("HMA", overlay=true)
len = input.int(20, "Length")
plot(ta.hma(close, len), "HMA")
`, { len: 20 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "hma", inputs: { length: 20 } }, context);
    expectParity(model, nativeValues(native, "hma"), "HMA", 1e-5);
  });
  it("matches OBV", async () => {
    const model = await run(`//@version=6
indicator("OBV", overlay=false)
plot(ta.obv, "OBV")
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "obv", inputs: {} }, context);
    expectParity(model, nativeValues(native, "obv"), "OBV", 1e-6);
  });
  it("matches Stochastic", async () => {
    const model = await run(`//@version=6
indicator("Stochastic", overlay=false)
k = ta.stoch(close, high, low, 14)
d = ta.sma(k, 3)
plot(k, "%K")
plot(d, "%D")
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "stochastic", inputs: {} }, context);
    expectParity(model, nativeValues(native, "k"), "%K", 1e-4);
    expectParity(model, nativeValues(native, "d"), "%D", 1e-4);
  });
  it("matches WMA", async () => {
    const model = await run(`//@version=6
indicator("WMA", overlay=true)
len = input.int(10, "Length")
plot(ta.wma(close, len), "WMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "wma", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "wma"), "WMA");
  });
  it("matches VWMA", async () => {
    const model = await run(`//@version=6
indicator("VWMA", overlay=true)
len = input.int(10, "Length")
plot(ta.vwma(close, len), "VWMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "vwma", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "vwma"), "VWMA");
  });
  it("matches ROC", async () => {
    const model = await run(`//@version=6
indicator("ROC", overlay=false)
len = input.int(12, "Length")
plot(ta.roc(close, len), "ROC", style=plot.style_histogram)
`, { len: 12 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "roc", inputs: { length: 12 } }, context);
    expectParity(model, nativeValues(native, "roc"), "ROC", 1e-5);
  });
  it("matches CCI", async () => {
    const model = await run(`//@version=6
indicator("CCI", overlay=false)
len = input.int(20, "Length")
plot(ta.cci(close, len), "CCI")
`, { len: 20 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "cci", inputs: { length: 20 } }, context);
    expectParity(model, nativeValues(native, "cci"), "CCI", 1e-4);
  });
  it("matches Williams %R", async () => {
    const model = await run(`//@version=6
indicator("WPR", overlay=false)
len = input.int(14, "Length")
plot(ta.wpr(len), "%R")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "wpr", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "wpr"), "%R", 1e-5);
  });
  it("matches Bollinger Bands", async () => {
    const model = await run(`//@version=6
indicator("BB", overlay=true)
len = input.int(20, "Length")
mult = input.float(2.0, "Mult")
basis = ta.sma(close, len)
dev = mult * ta.stdev(close, len)
plot(basis + dev, "Upper")
plot(basis, "Basis")
plot(basis - dev, "Lower")
`, { len: 20, mult: 2 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "bollinger", inputs: { length: 20, multiplier: 2 } }, context);
    expectParity(model, nativeValues(native, "upper"), "Upper", 1e-5);
    expectParity(model, nativeValues(native, "middle"), "Basis", 1e-5);
    expectParity(model, nativeValues(native, "lower"), "Lower", 1e-5);
  });
  it("matches ATR", async () => {
    const model = await run(`//@version=6
indicator("ATR", overlay=false)
len = input.int(14, "Length")
plot(ta.atr(len), "ATR")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "atr", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "atr"), "ATR", 1e-5);
  });
});

describe("native vs Pine parity", () => {
  it("matches EMA", async () => {
    const model = await run(`//@version=6
indicator("EMA", overlay=true)
len = input.int(10, "Length")
plot(ta.ema(close, len), "EMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "ema", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "ema"), "EMA");
  });
  it("matches RSI", async () => {
    const model = await run(`//@version=6
indicator("RSI", overlay=false)
len = input.int(14, "Length")
plot(ta.rsi(close, len), "RSI")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "rsi", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "rsi"), "RSI", 1e-5);
  });
  it("matches MACD plots", async () => {
    const model = await run(`//@version=6
indicator("MACD", overlay=false)
[macdLine, signalLine, histLine] = ta.macd(close, 12, 26, 9)
plot(macdLine, "MACD")
plot(signalLine, "Signal")
plot(histLine, "Histogram", style=plot.style_histogram)
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "macd", inputs: {} }, context);
    expectParity(model, nativeValues(native, "macd"), "MACD", 1e-5);
    expectParity(model, nativeValues(native, "signal"), "Signal", 1e-5);
    expectParity(model, nativeValues(native, "histogram"), "Histogram", 1e-5);
  });
  it("matches HMA", async () => {
    const model = await run(`//@version=6
indicator("HMA", overlay=true)
len = input.int(20, "Length")
plot(ta.hma(close, len), "HMA")
`, { len: 20 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "hma", inputs: { length: 20 } }, context);
    expectParity(model, nativeValues(native, "hma"), "HMA", 1e-5);
  });
  it("matches OBV", async () => {
    const model = await run(`//@version=6
indicator("OBV", overlay=false)
plot(ta.obv, "OBV")
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "obv", inputs: {} }, context);
    expectParity(model, nativeValues(native, "obv"), "OBV", 1e-6);
  });
  it("matches Stochastic", async () => {
    const model = await run(`//@version=6
indicator("Stochastic", overlay=false)
k = ta.stoch(close, high, low, 14)
d = ta.sma(k, 3)
plot(k, "%K")
plot(d, "%D")
`, {});
    const native = new StudyEngine().evaluateOne({ id: "n", type: "stochastic", inputs: {} }, context);
    expectParity(model, nativeValues(native, "k"), "%K", 1e-4);
    expectParity(model, nativeValues(native, "d"), "%D", 1e-4);
  });
  it("matches WMA", async () => {
    const model = await run(`//@version=6
indicator("WMA", overlay=true)
len = input.int(10, "Length")
plot(ta.wma(close, len), "WMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "wma", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "wma"), "WMA");
  });
  it("matches VWMA", async () => {
    const model = await run(`//@version=6
indicator("VWMA", overlay=true)
len = input.int(10, "Length")
plot(ta.vwma(close, len), "VWMA")
`, { len: 10 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "vwma", inputs: { length: 10 } }, context);
    expectParity(model, nativeValues(native, "vwma"), "VWMA");
  });
  it("matches ROC", async () => {
    const model = await run(`//@version=6
indicator("ROC", overlay=false)
len = input.int(12, "Length")
plot(ta.roc(close, len), "ROC", style=plot.style_histogram)
`, { len: 12 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "roc", inputs: { length: 12 } }, context);
    expectParity(model, nativeValues(native, "roc"), "ROC", 1e-5);
  });
  it("matches CCI", async () => {
    const model = await run(`//@version=6
indicator("CCI", overlay=false)
len = input.int(20, "Length")
plot(ta.cci(close, len), "CCI")
`, { len: 20 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "cci", inputs: { length: 20 } }, context);
    expectParity(model, nativeValues(native, "cci"), "CCI", 1e-4);
  });
  it("matches Williams %R", async () => {
    const model = await run(`//@version=6
indicator("WPR", overlay=false)
len = input.int(14, "Length")
plot(ta.wpr(len), "%R")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "wpr", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "wpr"), "%R", 1e-5);
  });
  it("matches Bollinger Bands", async () => {
    const model = await run(`//@version=6
indicator("BB", overlay=true)
len = input.int(20, "Length")
mult = input.float(2.0, "Mult")
basis = ta.sma(close, len)
dev = mult * ta.stdev(close, len)
plot(basis + dev, "Upper")
plot(basis, "Basis")
plot(basis - dev, "Lower")
`, { len: 20, mult: 2 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "bollinger", inputs: { length: 20, multiplier: 2 } }, context);
    expectParity(model, nativeValues(native, "upper"), "Upper", 1e-5);
    expectParity(model, nativeValues(native, "middle"), "Basis", 1e-5);
    expectParity(model, nativeValues(native, "lower"), "Lower", 1e-5);
  });
  it("matches ATR", async () => {
    const model = await run(`//@version=6
indicator("ATR", overlay=false)
len = input.int(14, "Length")
plot(ta.atr(len), "ATR")
`, { len: 14 });
    const native = new StudyEngine().evaluateOne({ id: "n", type: "atr", inputs: { length: 14 } }, context);
    expectParity(model, nativeValues(native, "atr"), "ATR", 1e-5);
  });
});
