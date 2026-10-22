import { clamp } from "./utils.js";
import type { Bar, ChartType, UnixMs } from "./types.js";

export interface ChartTypeOption {
  id: ChartType;
  label: string;
  /** Price scaling only needs close values, not the full high/low range. */
  closeOnly: boolean;
  /** How the price-axis labels are formatted. */
  axisFormat: "price" | "percent";
}

/** Per-chart-type inputs; all are optional and have deterministic defaults. */
export interface ChartTypeOptions {
  /** Renko brick size in price units. Defaults to 1% of the first close. */
  renkoBrickSize?: number;
  /** Baseline price. Defaults to the first visible close. */
  baselinePrice?: number;
  /** Number of prior lines a close must break to add a line-break line. Default 3. */
  lineBreakLines?: number;
  /** Kagi reversal amount in price units. Defaults to 1% of the first close. */
  kagiReversal?: number;
  /** Point & figure box size in price units. Defaults to 1% of the first close. */
  pointFigureBoxSize?: number;
  /** Point & figure reversal distance in boxes. Default 3. */
  pointFigureReversal?: number;
}

const DEFAULT_CHART_TYPE: ChartTypeOption = {
  id: "candle",
  label: "Candles",
  closeOnly: false,
  axisFormat: "price",
};

/**
 * The chart types implemented by this wave. Drawdowns uses a percent-valued
 * display series; its axis is labelled in percent while the raw legend values
 * continue to come from the source bars.
 */
export const CHART_TYPE_OPTIONS: readonly ChartTypeOption[] = [
  DEFAULT_CHART_TYPE,
  { id: "candle-volume", label: "CandleVolume", closeOnly: false, axisFormat: "price" },
  { id: "hollow", label: "Hollow candles", closeOnly: false, axisFormat: "price" },
  { id: "ohlc", label: "OHLC bars", closeOnly: false, axisFormat: "price" },
  { id: "hlc", label: "HLC bars", closeOnly: false, axisFormat: "price" },
  { id: "classic-hlc", label: "Classic HLC", closeOnly: false, axisFormat: "price" },
  { id: "high-low", label: "High-low", closeOnly: false, axisFormat: "price" },
  { id: "line", label: "Line", closeOnly: true, axisFormat: "price" },
  { id: "line-markers", label: "Line with markers", closeOnly: true, axisFormat: "price" },
  { id: "step", label: "Step line", closeOnly: true, axisFormat: "price" },
  { id: "area", label: "Area", closeOnly: true, axisFormat: "price" },
  { id: "hlc-area", label: "HLC area", closeOnly: false, axisFormat: "price" },
  { id: "columns", label: "Columns", closeOnly: false, axisFormat: "price" },
  { id: "baseline", label: "Baseline", closeOnly: true, axisFormat: "price" },
  { id: "drawdown", label: "Drawdowns", closeOnly: true, axisFormat: "percent" },
  { id: "renko", label: "Renko", closeOnly: false, axisFormat: "price" },
  { id: "line-break", label: "Line break", closeOnly: false, axisFormat: "price" },
  { id: "kagi", label: "Kagi", closeOnly: false, axisFormat: "price" },
  { id: "point-figure", label: "Point & figure", closeOnly: false, axisFormat: "price" },
  { id: "heikin-ashi", label: "Heikin Ashi", closeOnly: false, axisFormat: "price" },
];

export function isChartType(value: unknown): value is ChartType {
  return typeof value === "string" && CHART_TYPE_OPTIONS.some((option) => option.id === value);
}

export function chartTypeOption(chartType: ChartType): ChartTypeOption {
  return CHART_TYPE_OPTIONS.find((option) => option.id === chartType) ?? DEFAULT_CHART_TYPE;
}

export function isCloseOnlyChartType(chartType: ChartType): boolean {
  return chartTypeOption(chartType).closeOnly;
}

/**
 * Heikin Ashi uses the standard recursive transform:
 *
 *   HA close = (open + high + low + close) / 4
 *   HA open  = (previous HA open + previous HA close) / 2
 *   HA high  = max(high, HA open, HA close)
 *   HA low   = min(low, HA open, HA close)
 *
 * The first bar is seeded with (open + close) / 2 so the series is stable from
 * the first candle. Volume and timestamps are preserved. The legend continues
 * to report raw OHLC; only the painted series is transformed.
 */
export function toHeikinAshi(bars: readonly Bar[]): Bar[] {
  const result: Bar[] = [];
  let previousOpen = 0;
  let previousClose = 0;

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const close = (bar.o + bar.h + bar.l + bar.c) / 4;
    const open = index === 0 ? (bar.o + bar.c) / 2 : (previousOpen + previousClose) / 2;
    const high = Math.max(bar.h, open, close);
    const low = Math.min(bar.l, open, close);
    result.push({ t: bar.t, o: open, h: high, l: low, c: close, v: bar.v });
    previousOpen = open;
    previousClose = close;
  }

  return result;
}

/**
 * A chart-type renderer consumes a *prepared* series, not necessarily the raw
 * data-store bars. Bar-aligned types such as candles and Heikin Ashi have one
 * display bar per source bar. Sequence types (Renko, Kagi, P&F, line break)
 * may produce a different number of display bars and must provide a mapping
 * back to the source bars for hover, legends, drawings, and study lookup.
 */
export interface PreparedSeries {
  /** Bars in display order. */
  readonly bars: readonly Bar[];
  /**
   * True when `bars.length === source.length` and display index `i` maps to
   * source index `i`. False for sequence-based chart types.
   */
  readonly barAligned: boolean;
  /**
   * Display index -> source bar index. `null` means the identity mapping.
   * A sequence renderer must provide one entry per display bar.
   */
  readonly sourceIndex: readonly number[] | null;
  /**
   * Which series studies should be evaluated against. Most types use the raw
   * source bars; non-time sequence types such as Renko use their display bars.
   */
  readonly studySource: "source" | "display";
  /** Source bar index for a display index, clamped to the series bounds. */
  sourceIndexAt(displayIndex: number): number;
  /** Index into the study arrays for a display index. */
  studyIndexAt(displayIndex: number): number;
  /** Display index nearest a source timestamp, or -1 for an empty series. */
  displayIndexForTime(time: UnixMs): number;
  /** Source timestamp represented by a display index. */
  timeAt(displayIndex: number): UnixMs;
}

/** Nearest source index for a timestamp, using the same rule as DataStore. */
function nearestIndexForTime(bars: readonly Bar[], time: UnixMs): number {
  if (!bars.length) return -1;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const bar = bars[mid];
    if (!bar) break;
    if (bar.t === time) return mid;
    if (bar.t < time) lo = mid + 1;
    else hi = mid - 1;
  }
  if (hi < 0) return 0;
  if (lo >= bars.length) return bars.length - 1;
  const before = bars[hi];
  const after = bars[lo];
  if (!before || !after) return lo;
  return time - before.t <= after.t - time ? hi : lo;
}

/**
 * Build the renderer-facing series contract. Bar-aligned types omit the
 * mapping; derived or sequence-based types pass one source index per display
 * bar.
 */
export function createPreparedSeries(
  bars: readonly Bar[],
  sourceIndex: readonly number[] | null = null,
  studySource: "source" | "display" = "source",
): PreparedSeries {
  if (sourceIndex && sourceIndex.length !== bars.length) {
    throw new Error(
      `Prepared series mapping length ${sourceIndex.length} does not match ${bars.length} display bars`,
    );
  }

  const mapping = sourceIndex && sourceIndex.length ? sourceIndex : null;

  return {
    bars,
    barAligned: mapping === null,
    sourceIndex: mapping,
    studySource,
    sourceIndexAt(displayIndex: number): number {
      if (!bars.length) return -1;
      const index = clamp(Math.trunc(displayIndex), 0, bars.length - 1);
      return mapping?.[index] ?? index;
    },
    studyIndexAt(displayIndex: number): number {
      if (!bars.length) return -1;
      const index = clamp(Math.trunc(displayIndex), 0, bars.length - 1);
      return studySource === "display" ? index : (mapping?.[index] ?? index);
    },
    displayIndexForTime(time: UnixMs): number {
      return nearestIndexForTime(bars, time);
    },
    timeAt(displayIndex: number): UnixMs {
      if (!bars.length) return 0;
      const index = clamp(Math.trunc(displayIndex), 0, bars.length - 1);
      return bars[index]?.t ?? 0;
    },
  };
}

const MAX_SEQUENCE_BARS = 50_000;

function absolutePriceUnit(
  bars: readonly Bar[],
  requested: number | undefined,
  fallbackPercent = 0.01,
): number {
  if (requested != null && Number.isFinite(requested) && requested > 0) return requested;
  const first = bars[0];
  return Math.max(0.01, Math.abs(first?.c ?? 1) * fallbackPercent);
}

interface SequenceSeries {
  bars: Bar[];
  sourceIndex: number[];
}

/**
 * Close-based Renko. The first close is the initial anchor; a brick is emitted
 * whenever the close moves at least one brick size. The source index of the
 * bar that confirmed each brick is retained for hover, legends, and anchors.
 * Volume is split evenly when one source bar confirms several bricks.
 */
function buildRenko(bars: readonly Bar[], brickSize: number): SequenceSeries {
  const bricks: Bar[] = [];
  const sourceIndex: number[] = [];
  if (!bars.length || !(brickSize > 0)) return { bars: bricks, sourceIndex };

  const first = bars[0];
  let anchor = first?.c ?? 0;

  for (let index = 0; index < bars.length; index += 1) {
    const source = bars[index];
    if (!source) continue;
    let generated = 0;

    while (source.c >= anchor + brickSize && bricks.length < MAX_SEQUENCE_BARS) {
      const open = anchor;
      const close = anchor + brickSize;
      bricks.push({ t: source.t, o: open, h: close, l: open, c: close, v: 0 });
      sourceIndex.push(index);
      anchor = close;
      generated += 1;
    }

    while (source.c <= anchor - brickSize && bricks.length < MAX_SEQUENCE_BARS) {
      const open = anchor;
      const close = anchor - brickSize;
      bricks.push({ t: source.t, o: open, h: open, l: close, c: close, v: 0 });
      sourceIndex.push(index);
      anchor = close;
      generated += 1;
    }

    if (generated) {
      const volume = source.v / generated;
      for (let brickIndex = bricks.length - generated; brickIndex < bricks.length; brickIndex += 1) {
        const brick = bricks[brickIndex];
        if (brick) brick.v = volume;
      }
    }

    if (bricks.length >= MAX_SEQUENCE_BARS) break;
  }

  return { bars: bricks, sourceIndex };
}

/**
 * N-line break. The first line seeds the sequence; a later close adds a line
 * only when it clears the high or low of the previous N lines. Lines use
 * close-to-close bodies, and the confirming source index is retained.
 */
function buildLineBreak(bars: readonly Bar[], lineCount: number): SequenceSeries {
  const lines: Bar[] = [];
  const sourceIndex: number[] = [];
  const first = bars[0];
  if (!first) return { bars: lines, sourceIndex };

  const count = clamp(Math.trunc(Number.isFinite(lineCount) ? lineCount : 3), 1, 100);
  const firstOpen = first.o;
  const firstClose = first.c;
  lines.push({
    t: first.t,
    o: firstOpen,
    h: Math.max(firstOpen, firstClose),
    l: Math.min(firstOpen, firstClose),
    c: firstClose,
    v: first.v,
  });
  sourceIndex.push(0);

  for (let index = 1; index < bars.length; index += 1) {
    const bar = bars[index];
    const last = lines[lines.length - 1];
    if (!bar || !last) continue;

    let highest = -Infinity;
    let lowest = Infinity;
    for (let cursor = Math.max(0, lines.length - count); cursor < lines.length; cursor += 1) {
      const line = lines[cursor];
      if (!line) continue;
      highest = Math.max(highest, line.h);
      lowest = Math.min(lowest, line.l);
    }

    if (bar.c > highest) {
      lines.push({
        t: bar.t,
        o: last.c,
        h: Math.max(last.c, bar.c),
        l: Math.min(last.c, bar.c),
        c: bar.c,
        v: bar.v,
      });
      sourceIndex.push(index);
    } else if (bar.c < lowest) {
      lines.push({
        t: bar.t,
        o: last.c,
        h: Math.max(last.c, bar.c),
        l: Math.min(last.c, bar.c),
        c: bar.c,
        v: bar.v,
      });
      sourceIndex.push(index);
    }

    if (lines.length >= MAX_SEQUENCE_BARS) break;
  }

  return { bars: lines, sourceIndex };
}

/**
 * Close-based Kagi. A line extends while price makes new extremes, then a
 * reversal of the configured amount starts the next line at the prior extreme.
 */
function buildKagi(bars: readonly Bar[], reversal: number): SequenceSeries {
  const lines: Bar[] = [];
  const sourceIndex: number[] = [];
  const first = bars[0];
  if (!first || !(reversal > 0)) return { bars: lines, sourceIndex };

  let direction: 1 | -1 | 0 = 0;
  let line: Bar | null = null;
  let lastSource = 0;

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const price = bar.c;

    if (direction === 0) {
      if (price >= first.c + reversal) {
        direction = 1;
        line = { t: bar.t, o: first.c, h: price, l: first.c, c: price, v: bar.v };
        lastSource = index;
      } else if (price <= first.c - reversal) {
        direction = -1;
        line = { t: bar.t, o: first.c, h: first.c, l: price, c: price, v: bar.v };
        lastSource = index;
      }
      continue;
    }

    if (!line) continue;

    if (direction === 1) {
      if (price > line.h) {
        line.h = price;
        line.c = price;
        line.t = bar.t;
        line.v = bar.v;
        lastSource = index;
      } else if (price <= line.h - reversal) {
        line.c = line.h;
        lines.push(line);
        sourceIndex.push(lastSource);
        direction = -1;
        line = { t: bar.t, o: line.h, h: line.h, l: price, c: price, v: bar.v };
        lastSource = index;
      }
    } else if (price < line.l) {
      line.l = price;
      line.c = price;
      line.t = bar.t;
      line.v = bar.v;
      lastSource = index;
    } else if (price >= line.l + reversal) {
      line.c = line.l;
      lines.push(line);
      sourceIndex.push(lastSource);
      direction = 1;
      line = { t: bar.t, o: line.l, h: price, l: line.l, c: price, v: bar.v };
      lastSource = index;
    }

    if (lines.length >= MAX_SEQUENCE_BARS) break;
  }

  if (line && direction !== 0 && lines.length < MAX_SEQUENCE_BARS) {
    lines.push(line);
    sourceIndex.push(lastSource);
  }

  return { bars: lines, sourceIndex };
}

interface PointFigureColumn {
  direction: 1 | -1;
  highLevel: number;
  lowLevel: number;
  sourceIndex: number;
  time: UnixMs;
}

/**
 * Close-based point & figure. Columns are box ranges; an X column rises and an
 * O column falls. A new column requires `reversal` boxes against the current
 * extreme and starts one box inside it. Box count is stored in `v` so the
 * painter can render glyphs without a second display-series type.
 */
function buildPointFigure(
  bars: readonly Bar[],
  boxSize: number,
  reversal: number,
): SequenceSeries {
  const result: Bar[] = [];
  const sourceIndex: number[] = [];
  const first = bars[0];
  if (!first || !(boxSize > 0)) return { bars: result, sourceIndex };

  const reversalCount = clamp(Math.trunc(Number.isFinite(reversal) ? reversal : 3), 1, 100);
  const firstLevel = Math.floor(first.c / boxSize);
  let direction: 1 | -1 | 0 = 0;
  let highLevel = firstLevel;
  let lowLevel = firstLevel;
  let lastSource = 0;
  const columns: PointFigureColumn[] = [];

  const finalize = (): void => {
    if (direction === 0) return;
    columns.push({
      direction,
      highLevel,
      lowLevel,
      sourceIndex: lastSource,
      time: bars[lastSource]?.t ?? first.t,
    });
  };

  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const level = Math.floor(bar.c / boxSize);

    if (direction === 0) {
      if (level >= firstLevel + 1) {
        direction = 1;
        highLevel = level;
        lowLevel = firstLevel;
        lastSource = index;
      } else if (level <= firstLevel - 1) {
        direction = -1;
        highLevel = firstLevel;
        lowLevel = level;
        lastSource = index;
      }
    } else if (direction === 1) {
      if (level > highLevel) {
        highLevel = level;
        lastSource = index;
      } else if (level <= highLevel - reversalCount) {
        finalize();
        direction = -1;
        highLevel -= 1;
        lowLevel = level;
        lastSource = index;
      }
    } else if (level < lowLevel) {
      lowLevel = level;
      lastSource = index;
    } else if (level >= lowLevel + reversalCount) {
      finalize();
      direction = 1;
      lowLevel += 1;
      highLevel = level;
      lastSource = index;
    }

    if (columns.length >= MAX_SEQUENCE_BARS) break;
  }

  finalize();

  for (const column of columns) {
    const lowPrice = column.lowLevel * boxSize;
    const highPrice = (column.highLevel + 1) * boxSize;
    const rising = column.direction === 1;
    result.push({
      t: column.time,
      o: rising ? lowPrice : highPrice,
      h: highPrice,
      l: lowPrice,
      c: rising ? highPrice : lowPrice,
      v: column.highLevel - column.lowLevel + 1,
    });
    sourceIndex.push(column.sourceIndex);
  }

  return { bars: result, sourceIndex };
}

/**
 * Drawdown display series. Values are percent below the running close peak
 * (0 at a new high, negative below it). The synthetic OHLC fields let the
 * shared scale and painter infrastructure work without a second series type;
 * the legend still reads OHLC from the source bars.
 */
export function toDrawdown(bars: readonly Bar[]): Bar[] {
  const result: Bar[] = [];
  let peak = -Infinity;
  let previous = 0;
  for (const bar of bars) {
    peak = Math.max(peak, bar.c);
    const value = peak > 0 ? (bar.c / peak - 1) * 100 : 0;
    result.push({
      t: bar.t,
      o: previous,
      h: Math.max(previous, value),
      l: Math.min(previous, value),
      c: value,
      v: bar.v,
    });
    previous = value;
  }
  return result;
}

/**
 * Prepare the display series for a chart type. Bar-aligned types keep the
 * source indices; sequence types return display bars with an explicit mapping
 * back to the source bar that confirmed each display bar.
 */
export function prepareChartSeries(
  bars: readonly Bar[],
  chartType: ChartType,
  options: ChartTypeOptions = {},
): PreparedSeries {
  if (chartType === "drawdown") {
    return createPreparedSeries(toDrawdown(bars));
  }
  if (chartType === "renko") {
    const renko = buildRenko(bars, absolutePriceUnit(bars, options.renkoBrickSize));
    return createPreparedSeries(renko.bars, renko.sourceIndex, "display");
  }
  if (chartType === "line-break") {
    const sequence = buildLineBreak(bars, options.lineBreakLines ?? 3);
    return createPreparedSeries(sequence.bars, sequence.sourceIndex, "display");
  }
  if (chartType === "kagi") {
    const sequence = buildKagi(bars, absolutePriceUnit(bars, options.kagiReversal));
    return createPreparedSeries(sequence.bars, sequence.sourceIndex, "display");
  }
  if (chartType === "point-figure") {
    const sequence = buildPointFigure(
      bars,
      absolutePriceUnit(bars, options.pointFigureBoxSize),
      options.pointFigureReversal ?? 3,
    );
    return createPreparedSeries(sequence.bars, sequence.sourceIndex, "display");
  }
  return createPreparedSeries(chartType === "heikin-ashi" ? toHeikinAshi(bars) : bars);
}

/**
 * The series a painter should consume. Bar-aligned types paint raw bars except
 * Heikin Ashi, which paints a transformed copy. Renko, line break, Kagi, and
 * point & figure paint derived display sequences.
 */
export function barsForChartType(
  bars: readonly Bar[],
  chartType: ChartType,
  options: ChartTypeOptions = {},
): readonly Bar[] {
  return prepareChartSeries(bars, chartType, options).bars;
}
