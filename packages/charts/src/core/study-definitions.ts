/** Built-in study registry. All calculators are pure and renderer-agnostic. */

import { bollinger, ema, rsi, sma, stdev } from "./indicators.js";
import {
  adx,
  alma,
  atr,
  baseSeries,
  cci,
  chaikinMoneyFlow,
  chaikinOscillator,
  compositeRsi,
  dema,
  hma,
  keltner,
  macd,
  onBalanceVolume,
  parabolicSar,
  rateOfChange,
  rollingHigh,
  rollingLow,
  stochastic,
  superTrend,
  tema,
  tsi,
  volumeProfile,
  vwma,
  volumeWeightedAveragePrice,
  williamsR,
  wma,
} from "./study-math.js";
import type { Bar, ChartTheme, SessionInfo } from "./types.js";
import { sessionDateKey } from "./session.js";
import { buildCompareStudyOutput } from "./study-model/compare.js";
import type {
  StudyDefinition,
  StudyInputs,
  StudyPlotSchema,
  NativeStudyResult,
  StudyRuntime,
  StudyRuntimeInput,
  StudyRuntimeResult,
} from "./study-types.js";
import {
  booleanInput,
  emptyPlot,
  numberInput,
  sourceSeries,
  stringInput,
  StudyPlotDisplayTarget,
} from "./study-types.js";

const sourceInput = {
  id: "source",
  label: "Source",
  type: "source" as const,
  default: "close",
};

const period = (id: string, label: string, fallback: number, min = 1, max = 500): {
  id: string;
  label: string;
  type: "number";
  default: number;
  min: number;
  max: number;
  step: number;
} => ({ id, label, type: "number", default: fallback, min, max, step: 1 });

const line = (id: string, title: string, color: string, width = 1.5): StudyPlotSchema => ({
  id,
  title,
  type: "line",
  color,
  width,
});

const columns = (id: string, title: string, color: string): StudyPlotSchema => ({
  id,
  title,
  type: "columns",
  color,
  width: 1,
});

const histogram = (id: string, title: string, color: string): StudyPlotSchema => ({
  id,
  title,
  type: "histogram",
  color,
  width: 1,
});

const seriesPlot = (id: string, title: string, color: string, type: StudyPlotSchema["type"] = "line"): StudyPlotSchema => ({
  id,
  title,
  type,
  color,
});

function nullable(values: readonly (number | null)[]): { values: (number | null)[] } {
  return { values: values.map((value) => (value != null && Number.isFinite(value) ? value : null)) };
}

function numbers(values: readonly number[]): { values: (number | null)[] } {
  return { values: values.map((value) => (Number.isFinite(value) ? value : null)) };
}

function average(a: readonly (number | null)[], b: readonly (number | null)[]): (number | null)[] {
  const output = emptyPlot(a.length);
  for (let index = 0; index < output.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (left == null || right == null) continue;
    output[index] = (left + right) / 2;
  }
  return output;
}

function shiftForward(values: readonly (number | null)[], amount: number): (number | null)[] {
  const output = emptyPlot(values.length);
  for (let index = 0; index < values.length; index += 1) {
    const target = index + amount;
    if (target >= output.length) break;
    output[target] = values[index] ?? null;
  }
  return output;
}

function stochasticOf(values: readonly (number | null)[], length = 14, smooth = 3): {
  k: (number | null)[];
  d: (number | null)[];
} {
  const k = emptyPlot(values.length);
  for (let index = length - 1; index < values.length; index += 1) {
    let high = -Infinity;
    let low = Infinity;
    let valid = true;
    for (let cursor = index - length + 1; cursor <= index; cursor += 1) {
      const value = values[cursor];
      if (value == null || !Number.isFinite(value)) {
        valid = false;
        break;
      }
      high = Math.max(high, value);
      low = Math.min(low, value);
    }
    if (!valid) continue;
    const current = values[index];
    if (current != null && Number.isFinite(high) && Number.isFinite(low)) {
      k[index] = high === low ? 50 : ((current - low) / (high - low)) * 100;
    }
  }
  return { k, d: sma(k, smooth) };
}

function dayKey(bar: Bar, session: SessionInfo): string {
  return sessionDateKey(bar.t, session);
}

function previousSessionLevels(bars: readonly Bar[], index: number, session: SessionInfo): { high: number; low: number; close: number } | null {
  const target = bars[index];
  if (!target) return null;
  const key = dayKey(target, session);
  let cursor = index - 1;
  while (cursor >= 0) {
    const bar = bars[cursor];
    if (!bar) break;
    if (dayKey(bar, session) !== key) {
      const sessionKey = dayKey(bar, session);
      let high = -Infinity;
      let low = Infinity;
      let close = bar.c;
      while (cursor >= 0) {
        const sessionBar = bars[cursor];
        if (!sessionBar || dayKey(sessionBar, session) !== sessionKey) break;
        high = Math.max(high, sessionBar.h);
        low = Math.min(low, sessionBar.l);
        close = sessionBar.c;
        cursor -= 1;
      }
      return Number.isFinite(high) ? { high, low, close } : null;
    }
    cursor -= 1;
  }
  return null;
}

const tailWindow = (id: string, fallback: number, extra = 0) =>
  (inputs: StudyInputs): number => Math.max(2, Math.trunc(numberInput(inputs, id, fallback)) + extra);

const definitions: StudyDefinition[] = [
  {
    id: "sma",
    name: "Simple Moving Average",
    shortName: "SMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("sma", "SMA", "sma20")],
    pane: "main",
    scale: "price",
    warmup: 20,
    tailLookback: tailWindow("length", 20),
    calculate: (context, inputs) => ({
      series: { sma: nullable(sma(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "ema",
    name: "Exponential Moving Average",
    shortName: "EMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("ema", "EMA", "sma50")],
    pane: "main",
    scale: "price",
    warmup: 20,
    calculate: (context, inputs) => ({
      series: { ema: nullable(ema(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "wma",
    name: "Weighted Moving Average",
    shortName: "WMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("wma", "WMA", "series")],
    pane: "main",
    scale: "price",
    warmup: 20,
    tailLookback: tailWindow("length", 20),
    calculate: (context, inputs) => ({
      series: { wma: nullable(wma(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "vwma",
    name: "Volume Weighted Moving Average",
    shortName: "VWMA",
    category: "volume",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("vwma", "VWMA", "accent")],
    pane: "main",
    scale: "price",
    warmup: 20,
    tailLookback: tailWindow("length", 20),
    calculate: (context, inputs) => ({
      series: {
        vwma: nullable(vwma(
          sourceSeries(context.bars, stringInput(inputs, "source", "close")),
          context.bars.map((bar) => bar.v),
          numberInput(inputs, "length", 20),
        )),
      },
    }),
  },
  {
    id: "dema",
    name: "Double EMA",
    shortName: "DEMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("dema", "DEMA", "sma20")],
    pane: "main",
    scale: "price",
    warmup: 40,
    calculate: (context, inputs) => ({
      series: { dema: nullable(dema(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "tema",
    name: "Triple EMA",
    shortName: "TEMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("tema", "TEMA", "sma50")],
    pane: "main",
    scale: "price",
    warmup: 60,
    calculate: (context, inputs) => ({
      series: { tema: nullable(tema(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "hma",
    name: "Hull Moving Average",
    shortName: "HMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 20)],
    plots: [line("hma", "HMA", "accent")],
    pane: "main",
    scale: "price",
    warmup: 22,
    tailLookback: (inputs) => Math.max(2, Math.trunc(numberInput(inputs, "length", 20) * 2)),
    plotWarmup: { hma: 22 },
    calculate: (context, inputs) => ({
      series: { hma: nullable(hma(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "alma",
    name: "Arnaud Legoux Moving Average",
    shortName: "ALMA",
    category: "trend",
    inputs: [sourceInput, period("length", "Length", 9), period("offset", "Offset", 85, 0, 100), period("sigma", "Sigma", 6, 1, 50)],
    plots: [line("alma", "ALMA", "series")],
    pane: "main",
    scale: "price",
    warmup: 9,
    tailLookback: tailWindow("length", 9),
    calculate: (context, inputs) => ({
      series: {
        alma: nullable(alma(
          sourceSeries(context.bars, stringInput(inputs, "source", "close")),
          numberInput(inputs, "length", 9),
          numberInput(inputs, "offset", 85) / 100,
          numberInput(inputs, "sigma", 6),
        )),
      },
    }),
  },
  {
    id: "gmma",
    name: "Guppy Multiple Moving Average",
    shortName: "GMMA",
    category: "trend",
    inputs: [sourceInput],
    plots: [12, 24, 36, 48, 60, 72].map((length, index) =>
      line(`ema${length}`, `EMA ${length}`, index < 3 ? "sma20" : "sma50", 1),
    ),
    pane: "main",
    scale: "price",
    warmup: 72,
    calculate: (context, inputs) => {
      const source = sourceSeries(context.bars, stringInput(inputs, "source", "close"));
      const series: NativeStudyResult["series"] = {};
      for (const length of [12, 24, 36, 48, 60, 72]) series[`ema${length}`] = nullable(ema(source, length));
      return { series };
    },
  },
  {
    id: "bollinger",
    name: "Bollinger Bands",
    shortName: "BB",
    category: "volatility",
    inputs: [sourceInput, period("length", "Length", 20), period("multiplier", "Std dev", 2, 0, 10)],
    plots: [
      line("upper", "Upper", "bbLine", 1),
      line("middle", "Basis", "sma20", 1.2),
      line("lower", "Lower", "bbLine", 1),
    ],
    fills: [{ from: "upper", to: "lower", color: "bbFill", opacity: 0.7 }],
    pane: "main",
    scale: "price",
    warmup: 20,
    tailLookback: tailWindow("length", 20),
    calculate: (context, inputs) => {
      const bands = bollinger(
        sourceSeries(context.bars, stringInput(inputs, "source", "close")),
        numberInput(inputs, "length", 20),
        numberInput(inputs, "multiplier", 2),
      );
      return { series: { upper: nullable(bands.upper), middle: nullable(bands.middle), lower: nullable(bands.lower) } };
    },
  },
  {
    id: "bbw",
    name: "Bollinger Band Width",
    shortName: "BBW",
    category: "volatility",
    inputs: [sourceInput, period("length", "Length", 20), period("multiplier", "Std dev", 2, 0, 10)],
    plots: [{ ...line("bbw", "BBW", "series"), format: "percent", valueDomain: "percent", unit: "%", warmup: 19 }],
    tailLookback: tailWindow("length", 20),
    pane: "separate",
    scale: "percent",
    valueDomain: "percent",
    unit: "%",
    precision: 2,
    warmup: 20,
    plotWarmup: { bbw: 19 },
    calculate: (context, inputs) => {
      const bands = bollinger(
        sourceSeries(context.bars, stringInput(inputs, "source", "close")),
        numberInput(inputs, "length", 20),
        numberInput(inputs, "multiplier", 2),
      );
      const values = emptyPlot(context.bars.length);
      for (let index = 0; index < values.length; index += 1) {
        const upper = bands.upper[index];
        const lower = bands.lower[index];
        const middle = bands.middle[index];
        if (upper == null || lower == null || middle == null || middle === 0) continue;
        values[index] = ((upper - lower) / Math.abs(middle)) * 100;
      }
      return { series: { bbw: { values } } };
    },
  },
  {
    id: "bbp",
    name: "Bollinger Band Percent",
    shortName: "BBP",
    category: "volatility",
    inputs: [sourceInput, period("length", "Length", 20), period("multiplier", "Std dev", 2, 0, 10)],
    plots: [{ ...line("bbp", "BBP", "accent"), format: "percent", valueDomain: "percent", unit: "%", warmup: 19 }],
    tailLookback: tailWindow("length", 20),
    pane: "separate",
    scale: "percent",
    valueDomain: "percent",
    unit: "%",
    precision: 2,
    warmup: 20,
    plotWarmup: { bbp: 19 },
    calculate: (context, inputs) => {
      const source = sourceSeries(context.bars, stringInput(inputs, "source", "close"));
      const bands = bollinger(source, numberInput(inputs, "length", 20), numberInput(inputs, "multiplier", 2));
      const values = emptyPlot(context.bars.length);
      for (let index = 0; index < values.length; index += 1) {
        const upper = bands.upper[index];
        const lower = bands.lower[index];
        const current = source[index];
        if (upper == null || lower == null || current == null || upper === lower) continue;
        values[index] = ((current - lower) / (upper - lower)) * 100;
      }
      return { series: { bbp: { values } } };
    },
  },
  {
    id: "keltner",
    name: "Keltner Channels",
    shortName: "KC",
    category: "volatility",
    inputs: [period("length", "Length", 20), period("multiplier", "ATR multiplier", 2, 0, 10)],
    plots: [line("upper", "Upper", "bbLine", 1), line("middle", "Basis", "sma20", 1.2), line("lower", "Lower", "bbLine", 1)],
    fills: [{ from: "upper", to: "lower", color: "bbFill", opacity: 0.5 }],
    pane: "main",
    scale: "price",
    warmup: 20,
    calculate: (context, inputs) => {
      const result = keltner(context.bars, numberInput(inputs, "length", 20), numberInput(inputs, "multiplier", 2));
      return { series: { upper: nullable(result.upper), middle: nullable(result.middle), lower: nullable(result.lower) } };
    },
  },
  {
    id: "supertrend",
    name: "SuperTrend",
    shortName: "ST",
    category: "volatility",
    inputs: [period("length", "ATR length", 10), period("multiplier", "Multiplier", 3, 0, 20)],
    plots: [
      { ...line("line", "SuperTrend", "accent"), valueDomain: "price", unit: "price" },
      {
        ...columns("direction", "Direction", "up"),
        structural: true,
        alertable: false,
        outputKind: "structural",
        display: StudyPlotDisplayTarget.None,
        valueDomain: "flag",
        unit: "flag",
        warmup: 0,
      },
    ],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    warmup: 10,
    plotWarmup: { line: 9, direction: 0 },
    calculate: (context, inputs) => {
      const result = superTrend(context.bars, numberInput(inputs, "length", 10), numberInput(inputs, "multiplier", 3));
      return { series: { line: nullable(result.line), direction: numbers(result.direction) } };
    },
  },
  {
    id: "psar",
    name: "Parabolic SAR",
    shortName: "PSAR",
    category: "volatility",
    inputs: [period("step", "Step %", 2, 0, 100), period("max", "Max %", 20, 0, 100)],
    plots: [line("psar", "PSAR", "accent")],
    pane: "main",
    scale: "price",
    warmup: 2,
    calculate: (context, inputs) => ({
      series: { psar: nullable(parabolicSar(context.bars, numberInput(inputs, "step", 2) / 100, numberInput(inputs, "max", 20) / 100)) },
    }),
  },
  {
    id: "volume",
    name: "Volume",
    shortName: "VOL",
    category: "volume",
    inputs: [
      { id: "colorByDirection", label: "Color by direction", type: "boolean", default: true },
      {
        id: "maType",
        label: "MA type",
        type: "enum",
        default: "SMA",
        options: ["SMA", "EMA"],
      },
      period("maLength", "MA length", 20, 1, 500),
      { id: "showMA", label: "Show MA", type: "boolean", default: true },
    ],
    plots: [
      { ...columns("volume", "Volume", "series"), opacity: 0.5, slotWidth: true, slotGap: 1 },
      { ...line("ma", "MA", "series"), opacity: 0.5, warmup: 20 },
    ],
    pane: "main",
    scale: "volume",
    band: true,
    warmup: 0,
    tailLookback: (inputs) => booleanInput(inputs, "showMA", true)
      ? Math.max(2, Math.trunc(numberInput(inputs, "maLength", 20)) + 1)
      : 1,
    calculate: (context, inputs) => {
      const volumes = context.bars.map((bar) => bar.v);
      const colorByDirection = booleanInput(inputs, "colorByDirection", true);
      const showMA = booleanInput(inputs, "showMA", true);
      const maLength = Math.max(1, Math.trunc(numberInput(inputs, "maLength", 20)));
      const series: NativeStudyResult["series"] = {
        volume: {
          ...numbers(volumes),
          ...(colorByDirection
            ? { colors: context.bars.map((bar) => bar.c >= bar.o ? "up" : "down") }
            : {}),
        },
      };
      if (showMA) {
        const values = stringInput(inputs, "maType", "SMA").toUpperCase() === "EMA"
          ? ema(volumes, maLength)
          : sma(volumes, maLength);
        series.ma = nullable(values);
      }
      return { series };
    },
  },
  {
    id: "vwap",
    name: "Volume Weighted Average Price",
    shortName: "VWAP",
    category: "volume",
    inputs: [sourceInput],
    plots: [line("vwap", "VWAP", "accent")],
    pane: "main",
    scale: "price",
    warmup: 1,
    calculate: (context) => ({
      series: { vwap: nullable(volumeWeightedAveragePrice(context.bars, 0)) },
    }),
  },
  {
    id: "avwap",
    name: "Anchored VWAP",
    shortName: "AVWAP",
    category: "volume",
    inputs: [
      {
        id: "anchor",
        label: "Anchor",
        type: "enum",
        default: "first-bar",
        options: ["first-bar", "visible-start"],
      },
      { id: "anchorTime", label: "Anchor time (ms, 0 = first bar)", type: "number", default: 0, min: 0, step: 1 },
    ],
    plots: [{ ...line("avwap", "Anchored VWAP", "sma20"), valueDomain: "price", unit: "price", warmup: 0 }],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    viewportDependency: "anchor",
    warmup: 1,
    plotWarmup: { avwap: 0 },
    calculate: (context, inputs) => {
      const anchorTime = numberInput(inputs, "anchorTime", 0);
      let anchor = 0;
      if (anchorTime > 0) {
        for (let index = context.bars.length - 1; index >= 0; index -= 1) {
          const bar = context.bars[index];
          if (bar && bar.t <= anchorTime) {
            anchor = index;
            break;
          }
        }
      } else if (stringInput(inputs, "anchor", "first-bar") === "visible-start") {
        anchor = context.visible.from;
      }
      return { series: { avwap: nullable(volumeWeightedAveragePrice(context.bars, anchor)) } };
    },
  },
  {
    id: "vpvr",
    name: "Visible Range Volume Profile",
    shortName: "VPVR",
    category: "profile",
    inputs: [period("bins", "Rows", 24, 4, 200)],
    plots: [],
    pane: "separate",
    scale: "volume",
    valueDomain: "price",
    unit: "price/volume",
    alertable: false,
    viewportDependency: "visible-range",
    warmup: 1,
    calculate: (context, inputs) => ({
      series: {},
      profile: volumeProfile(
        context.bars,
        numberInput(inputs, "bins", 24),
        context.visible.from,
        context.visible.to,
      ),
    }),
  },
  {
    id: "vpfr",
    name: "Fixed Range Volume Profile",
    shortName: "VPFR",
    category: "profile",
    inputs: [period("bins", "Rows", 24, 4, 200), period("lookback", "Lookback", 120, 1, 5000)],
    plots: [],
    pane: "separate",
    scale: "volume",
    valueDomain: "price",
    unit: "price/volume",
    alertable: false,
    viewportDependency: "visible-range",
    warmup: 1,
    calculate: (context, inputs) => {
      const end = context.visible.to;
      return {
        series: {},
        profile: volumeProfile(context.bars, numberInput(inputs, "bins", 24), Math.max(0, end - numberInput(inputs, "lookback", 120)), end),
      };
    },
  },
  {
    id: "svp",
    name: "Session Volume Profile",
    shortName: "SVP",
    category: "profile",
    inputs: [period("bins", "Rows", 24, 4, 200)],
    plots: [],
    pane: "separate",
    scale: "volume",
    valueDomain: "price",
    unit: "price/volume",
    alertable: false,
    viewportDependency: "visible-range",
    warmup: 1,
    calculate: (context, inputs) => ({
      series: {},
      profile: volumeProfile(context.bars, numberInput(inputs, "bins", 24), context.visible.from, context.visible.to),
    }),
  },
  {
    id: "highlow52",
    name: "52 Week High/Low",
    shortName: "52W",
    category: "breadth",
    inputs: [period("length", "Lookback bars", 252, 1, 5000)],
    plots: [line("high", "High", "up", 1), line("low", "Low", "down", 1)],
    pane: "main",
    scale: "price",
    warmup: 252,
    tailLookback: tailWindow("length", 252),
    calculate: (context, inputs) => {
      const length = numberInput(inputs, "length", 252);
      return {
        series: {
          high: nullable(rollingHigh(context.bars.map((bar) => bar.h), length)),
          low: nullable(rollingLow(context.bars.map((bar) => bar.l), length)),
        },
      };
    },
  },
  {
    id: "levels",
    name: "Price Levels",
    shortName: "LEVELS",
    category: "breadth",
    inputs: [],
    plots: [],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    alertable: false,
    warmup: 1,
    calculate: (context) => {
      const bars = context.bars;
      const last = bars[bars.length - 1];
      if (!last) return { series: {}, levels: [] };
      const high = Math.max(...bars.map((bar) => bar.h));
      const low = Math.min(...bars.map((bar) => bar.l));
      const pivot = (high + low + last.c) / 3;
      return {
        series: {},
        levels: [
          { value: pivot, label: "P", color: "accent" },
          { value: pivot + (high - low), label: "R1", color: "down" },
          { value: pivot - (high - low), label: "S1", color: "up" },
          { value: high, label: "H", color: "muted" },
          { value: low, label: "L", color: "muted" },
        ],
      };
    },
  },
  {
    id: "obv",
    name: "On Balance Volume",
    shortName: "OBV",
    category: "volume",
    inputs: [],
    plots: [{ ...line("obv", "OBV", "series"), format: "volume", valueDomain: "volume", unit: "volume", warmup: 0 }],
    pane: "separate",
    scale: "price",
    valueDomain: "volume",
    unit: "volume",
    warmup: 1,
    plotWarmup: { obv: 0 },
    calculate: (context) => ({ series: { obv: numbers(onBalanceVolume(context.bars)) } }),
  },
  {
    id: "cmf",
    name: "Chaikin Money Flow",
    shortName: "CMF",
    category: "volume",
    inputs: [period("length", "Length", 20)],
    plots: [{ ...histogram("cmf", "CMF", "series"), format: "number", valueDomain: "ratio", unit: "ratio", warmup: 19 }],
    tailLookback: tailWindow("length", 20),
    pane: "separate",
    scale: "price",
    valueDomain: "ratio",
    unit: "ratio",
    precision: 3,
    warmup: 20,
    plotWarmup: { cmf: 19 },
    calculate: (context, inputs) => ({
      series: { cmf: nullable(chaikinMoneyFlow(context.bars, numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "cho",
    name: "Chaikin Oscillator",
    shortName: "CHO",
    category: "volume",
    inputs: [period("fast", "Fast", 3), period("slow", "Slow", 10)],
    plots: [{ ...line("cho", "CHO", "series"), format: "volume", valueDomain: "volume", unit: "volume", warmup: 9 }],
    pane: "separate",
    scale: "price",
    valueDomain: "volume",
    unit: "volume",
    warmup: 10,
    plotWarmup: { cho: 9 },
    calculate: (context, inputs) => ({
      series: { cho: nullable(chaikinOscillator(context.bars, numberInput(inputs, "fast", 3), numberInput(inputs, "slow", 10))) },
    }),
  },
  {
    id: "ichimoku",
    name: "Ichimoku Cloud",
    shortName: "ICHI",
    category: "trend",
    inputs: [period("conversion", "Conversion", 9), period("base", "Base", 26), period("span", "Span", 52)],
    plots: [
      line("tenkan", "Tenkan", "sma20", 1),
      line("kijun", "Kijun", "sma50", 1),
      line("spanA", "Span A", "up", 1),
      line("spanB", "Span B", "down", 1),
    ],
    fills: [{ from: "spanA", to: "spanB", color: "seriesSoft", opacity: 0.6 }],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    warmup: 77,
    plotWarmup: { tenkan: 8, kijun: 25, spanA: 51, spanB: 77 },
    calculate: (context, inputs) => {
      const high = context.bars.map((bar) => bar.h);
      const low = context.bars.map((bar) => bar.l);
      const conversion = average(rollingHigh(high, numberInput(inputs, "conversion", 9)), rollingLow(low, numberInput(inputs, "conversion", 9)));
      const base = average(rollingHigh(high, numberInput(inputs, "base", 26)), rollingLow(low, numberInput(inputs, "base", 26)));
      const spanA = shiftForward(average(conversion, base), numberInput(inputs, "base", 26));
      const spanB = shiftForward(average(rollingHigh(high, numberInput(inputs, "span", 52)), rollingLow(low, numberInput(inputs, "span", 52))), numberInput(inputs, "base", 26));
      return { series: { tenkan: nullable(conversion), kijun: nullable(base), spanA: nullable(spanA), spanB: nullable(spanB) } };
    },
  },
  {
    id: "pivots",
    name: "Pivot Points",
    shortName: "PIVOT",
    category: "session",
    inputs: [],
    plots: [],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    alertable: false,
    warmup: 1,
    calculate: (context) => {
      const lastIndex = context.bars.length - 1;
      const previous = previousSessionLevels(context.bars, lastIndex, context.session);
      if (!previous) return { series: {}, levels: [] };
      const pivot = (previous.high + previous.low + previous.close) / 3;
      return {
        series: {},
        levels: [
          { value: pivot, label: "P", color: "accent" },
          { value: 2 * pivot - previous.low, label: "R1", color: "down" },
          { value: pivot + (previous.high - previous.low), label: "R2", color: "down" },
          { value: 2 * pivot - previous.high, label: "S1", color: "up" },
          { value: pivot - (previous.high - previous.low), label: "S2", color: "up" },
        ],
      };
    },
  },
  {
    id: "orb",
    name: "Opening Range Breakout",
    shortName: "ORB",
    category: "session",
    inputs: [period("bars", "Opening bars", 3, 1, 60)],
    plots: [line("high", "OR High", "up", 1), line("low", "OR Low", "down", 1)],
    pane: "main",
    scale: "price",
    warmup: 3,
    calculate: (context, inputs) => {
      const bars = numberInput(inputs, "bars", 3);
      const high = emptyPlot(context.bars.length);
      const low = emptyPlot(context.bars.length);
      let session = "";
      let sessionHigh = -Infinity;
      let sessionLow = Infinity;
      let count = 0;
      for (let index = 0; index < context.bars.length; index += 1) {
        const bar = context.bars[index];
        if (!bar) continue;
        const key = dayKey(bar, context.session);
        if (key !== session) {
          session = key;
          sessionHigh = -Infinity;
          sessionLow = Infinity;
          count = 0;
        }
        if (count < bars) {
          sessionHigh = Math.max(sessionHigh, bar.h);
          sessionLow = Math.min(sessionLow, bar.l);
          count += 1;
        }
        if (count > 0 && Number.isFinite(sessionHigh)) {
          high[index] = sessionHigh;
          low[index] = sessionLow;
        }
      }
      return { series: { high: { values: high }, low: { values: low } } };
    },
  },
  {
    id: "bases",
    name: "Base Detection",
    shortName: "BASE",
    category: "breadth",
    inputs: [period("lookback", "Lookback", 20), period("tolerance", "Tolerance %", 2, 0, 100)],
    plots: [{
      ...columns("base", "Base", "accent"),
      format: "number",
      valueDomain: "flag",
      unit: "flag",
      precision: 0,
      warmup: 19,
      structural: true,
      alertable: false,
      outputKind: "structural",
      display: StudyPlotDisplayTarget.None,
    }],
    pane: "separate",
    scale: "price",
    valueDomain: "flag",
    unit: "flag",
    precision: 0,
    warmup: 20,
    plotWarmup: { base: 19 },
    calculate: (context, inputs) => ({
      series: {
        base: nullable(baseSeries(
          context.bars.map((bar) => bar.c),
          numberInput(inputs, "lookback", 20),
          numberInput(inputs, "tolerance", 2) / 100,
        )),
      },
    }),
  },
  {
    id: "rsi",
    name: "Relative Strength Index",
    shortName: "RSI",
    category: "momentum",
    inputs: [sourceInput, period("length", "Length", 14)],
    plots: [line("rsi", "RSI", "rsi")],
    pane: "separate",
    scale: "bounded",
    warmup: 14,
    calculate: (context, inputs) => ({
      series: { rsi: nullable(rsi(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 14))) },
    }),
  },
  {
    id: "macd",
    name: "MACD",
    shortName: "MACD",
    category: "momentum",
    inputs: [sourceInput, period("fast", "Fast", 12), period("slow", "Slow", 26), period("signal", "Signal", 9)],
    plots: [
      { ...line("macd", "MACD", "series"), format: "number", valueDomain: "price", unit: "price", warmup: 25 },
      { ...line("signal", "Signal", "accent"), format: "number", valueDomain: "price", unit: "price", warmup: 33 },
      { ...histogram("histogram", "Histogram", "up"), format: "number", valueDomain: "price", unit: "price", warmup: 33 },
    ],
    pane: "separate",
    scale: "price",
    valueDomain: "price",
    unit: "price",
    precision: 2,
    warmup: 35,
    plotWarmup: { macd: 25, signal: 33, histogram: 33 },
    calculate: (context, inputs) => {
      const result = macd(
        sourceSeries(context.bars, stringInput(inputs, "source", "close")),
        numberInput(inputs, "fast", 12),
        numberInput(inputs, "slow", 26),
        numberInput(inputs, "signal", 9),
      );
      return { series: { macd: nullable(result.macd), signal: nullable(result.signal), histogram: nullable(result.histogram) } };
    },
  },
  {
    id: "stochastic",
    name: "Stochastic",
    shortName: "STOCH",
    category: "momentum",
    inputs: [period("length", "Length", 14), period("smooth", "Smooth", 3)],
    plots: [line("k", "%K", "series"), line("d", "%D", "accent")],
    pane: "separate",
    scale: "bounded",
    warmup: 14,
    tailLookback: (inputs) => Math.max(2, Math.trunc(numberInput(inputs, "length", 14) + numberInput(inputs, "smooth", 3))),
    calculate: (context, inputs) => {
      const result = stochastic(context.bars, numberInput(inputs, "length", 14), numberInput(inputs, "smooth", 3));
      return { series: { k: nullable(result.k), d: nullable(result.d) } };
    },
  },
  {
    id: "stochrsi",
    name: "Stochastic RSI",
    shortName: "STOCHRSI",
    category: "momentum",
    inputs: [sourceInput, period("rsiLength", "RSI length", 14), period("length", "Stochastic length", 14), period("smooth", "Smooth", 3)],
    plots: [{ ...line("k", "%K", "series"), warmup: 27 }, { ...line("d", "%D", "accent"), warmup: 29 }],
    pane: "separate",
    scale: "bounded",
    valueDomain: "oscillator",
    unit: "index",
    warmup: 29,
    plotWarmup: { k: 27, d: 29 },
    calculate: (context, inputs) => {
      const source = rsi(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "rsiLength", 14));
      const result = stochasticOf(source, numberInput(inputs, "length", 14), numberInput(inputs, "smooth", 3));
      return { series: { k: nullable(result.k), d: nullable(result.d) } };
    },
  },
  {
    id: "cci",
    name: "Commodity Channel Index",
    shortName: "CCI",
    category: "momentum",
    inputs: [period("length", "Length", 20)],
    plots: [{ ...line("cci", "CCI", "series"), format: "number", valueDomain: "oscillator", unit: "index", warmup: 19 }],
    tailLookback: tailWindow("length", 20),
    pane: "separate",
    scale: "price",
    valueDomain: "oscillator",
    unit: "index",
    precision: 1,
    warmup: 20,
    plotWarmup: { cci: 19 },
    calculate: (context, inputs) => ({
      series: { cci: nullable(cci(context.bars, numberInput(inputs, "length", 20))) },
    }),
  },
  {
    id: "atr",
    name: "Average True Range",
    shortName: "ATR",
    category: "volatility",
    inputs: [period("length", "Length", 14)],
    plots: [line("atr", "ATR", "series")],
    pane: "separate",
    scale: "price",
    warmup: 14,
    calculate: (context, inputs) => ({
      series: { atr: nullable(atr(context.bars, numberInput(inputs, "length", 14))) },
    }),
  },
  {
    id: "dmi",
    name: "Directional Movement Index",
    shortName: "DMI",
    category: "momentum",
    inputs: [period("length", "Length", 14)],
    plots: [line("plus", "+DI", "up"), line("minus", "-DI", "down"), line("adx", "ADX", "accent")],
    pane: "separate",
    scale: "bounded",
    warmup: 27,
    calculate: (context, inputs) => {
      const result = adx(context.bars, numberInput(inputs, "length", 14));
      return { series: { plus: nullable(result.plusDi), minus: nullable(result.minusDi), adx: nullable(result.adx) } };
    },
  },
  {
    id: "tsi",
    name: "True Strength Index",
    shortName: "TSI",
    category: "momentum",
    inputs: [sourceInput, period("long", "Long", 25), period("short", "Short", 13)],
    plots: [{ ...line("tsi", "TSI", "series"), format: "number", valueDomain: "oscillator", unit: "index", warmup: 37 }],
    pane: "separate",
    scale: "price",
    valueDomain: "oscillator",
    unit: "index",
    precision: 1,
    warmup: 38,
    plotWarmup: { tsi: 37 },
    calculate: (context, inputs) => ({
      series: {
        tsi: nullable(tsi(
          sourceSeries(context.bars, stringInput(inputs, "source", "close")),
          numberInput(inputs, "long", 25),
          numberInput(inputs, "short", 13),
        )),
      },
    }),
  },
  {
    id: "roc",
    name: "Rate of Change",
    shortName: "ROC",
    category: "momentum",
    inputs: [sourceInput, period("length", "Length", 12)],
    plots: [histogram("roc", "ROC", "accent")],
    pane: "separate",
    scale: "percent",
    warmup: 12,
    tailLookback: tailWindow("length", 12, 1),
    calculate: (context, inputs) => ({
      series: { roc: nullable(rateOfChange(sourceSeries(context.bars, stringInput(inputs, "source", "close")), numberInput(inputs, "length", 12))) },
    }),
  },
  {
    id: "crsi",
    name: "Composite RSI",
    shortName: "CRSI",
    category: "momentum",
    inputs: [sourceInput],
    plots: [line("crsi", "CRSI", "rsi")],
    pane: "separate",
    scale: "bounded",
    warmup: 100,
    calculate: (context, inputs) => ({
      series: { crsi: nullable(compositeRsi(sourceSeries(context.bars, stringInput(inputs, "source", "close")))) },
    }),
  },
  {
    id: "wpr",
    name: "Williams %R",
    shortName: "WPR",
    category: "momentum",
    inputs: [period("length", "Length", 14)],
    plots: [{ ...line("wpr", "%R", "series"), format: "number", valueDomain: "oscillator", unit: "%R", warmup: 13 }],
    tailLookback: tailWindow("length", 14),
    pane: "separate",
    scale: "price",
    valueDomain: "oscillator",
    unit: "%R",
    precision: 1,
    warmup: 14,
    plotWarmup: { wpr: 13 },
    calculate: (context, inputs) => ({
      series: { wpr: nullable(williamsR(context.bars, numberInput(inputs, "length", 14))) },
    }),
  },
  {
    id: "compare",
    name: "Compare",
    shortName: "CMP",
    category: "custom",
    inputs: [{ id: "symbol", label: "Symbol", type: "symbol", default: "SPY" }],
    plots: [line("compare", "Compare", "accent", 2)],
    pane: "main",
    scale: "price",
    valueDomain: "price",
    precision: 2,
    warmup: 0,
    dataRequirements: (inputs) => {
      const symbol = typeof inputs.symbol === "string" ? inputs.symbol.trim() : "";
      return symbol
        ? [{ key: `compare:${symbol}`, kind: "series", symbol, timeframe: "chart" }]
        : [];
    },
    calculate: (context, inputs) => {
      const symbol = typeof inputs.symbol === "string" ? inputs.symbol.trim() : "";
      if (!symbol) return { series: { compare: { values: context.bars.map(() => null) } } };
      const secondary = context.secondary?.get(`compare:${symbol}`) ?? [];
      const output = buildCompareStudyOutput(context.bars, secondary, { symbol });
      const series = output.output.series[0];
      return {
        series: {
          compare: {
            values: series?.family === "value"
              ? series.points.map((point) => point.value)
              : context.bars.map(() => null),
          },
        },
      };
    },
  },
];

export const STUDY_DEFINITIONS: readonly StudyDefinition[] = definitions;

let instanceSequence = 0;

export class StudyRegistry {
  private readonly map = new Map<string, StudyDefinition>();

  constructor(definitions: readonly StudyDefinition[] = STUDY_DEFINITIONS) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: StudyDefinition): void {
    if (this.map.has(definition.id)) throw new Error(`Study ${definition.id} is already registered`);
    this.map.set(definition.id, definition);
  }

  /** Replace an existing definition or add it if absent. */
  replace(definition: StudyDefinition): void {
    this.map.set(definition.id, definition);
  }

  get(id: string): StudyDefinition | null {
    return this.map.get(id) ?? null;
  }

  list(): StudyDefinition[] {
    return [...this.map.values()];
  }

  create(type: string, inputs: StudyInputs = {}): { id: string; type: string; inputs: StudyInputs } {
    const definition = this.get(type);
    if (!definition) throw new Error(`Unknown study ${type}`);
    const defaults: StudyInputs = {};
    for (const input of definition.inputs) defaults[input.id] = input.default;
    // Multiple instances of one type are a first-class case: never derive the
    // id from time alone, or two adds in the same millisecond collide.
    instanceSequence += 1;
    return {
      id: `${type}-${Date.now().toString(36)}-${instanceSequence.toString(36)}`,
      type,
      inputs: { ...defaults, ...inputs },
    };
  }
}

export const studyRegistry = new StudyRegistry();

/** Native runtime and worker seam share this result shape. */
export class NativeStudyRuntime implements StudyRuntime {
  readonly id = "native";
  readonly version = "1.0.0";

  execute(definition: StudyDefinition, input: StudyRuntimeInput, signal?: AbortSignal): StudyRuntimeResult {
    if (signal?.aborted) throw new Error("Study execution cancelled");
    const start = performance.now();
    const result = definition.calculate(
      {
        bars: input.bars,
        symbol: input.symbol,
        timeframe: input.timeframe,
        session: input.session,
        visible: input.visible,
        ...(input.secondary ? { secondary: input.secondary } : {}),
      },
      input.inputs,
    );
    return {
      result,
      meta: { runtime: this.id, version: this.version, durationMs: performance.now() - start },
    };
  }
}

export const nativeStudyRuntime = new NativeStudyRuntime();

const COLOR_TOKENS = ["bg", "pane", "axis", "grid", "separator", "text", "muted", "faint", "up", "down", "upSoft", "downSoft", "accent", "accentSoft", "series", "seriesSoft", "sma20", "sma50", "bbLine", "bbFill", "rsi", "rsiFill"] as const;

export function resolveStudyColor(theme: ChartTheme, color: string): string {
  if (color.startsWith("#") || color.startsWith("rgb")) return color;
  if ((COLOR_TOKENS as readonly string[]).includes(color)) {
    const resolved = theme[color as keyof ChartTheme];
    return typeof resolved === "string" ? resolved : theme.series;
  }
  return theme.series;
}

export function studyDefaults(type: string): StudyInputs {
  const definition = studyRegistry.get(type);
  const inputs: StudyInputs = {};
  if (!definition) return inputs;
  for (const input of definition.inputs) inputs[input.id] = input.default;
  return inputs;
}

/** Small helper for legacy callers that only need a boolean flag. */
export function studyEnabled(inputs: StudyInputs, id: string, fallback = true): boolean {
  return booleanInput(inputs, id, fallback);
}
