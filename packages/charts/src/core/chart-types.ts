import { clamp } from "./utils.js";
import type { Bar, ChartType, UnixMs } from "./types.js";

export interface ChartTypeOption {
  id: ChartType;
  label: string;
  /** Price scaling only needs close values, not the full high/low range. */
  closeOnly: boolean;
}

/** Per-chart-type inputs; all are optional and have deterministic defaults. */
export interface ChartTypeOptions {
  /** Renko brick size in price units. Defaults to 1% of the first close. */
  renkoBrickSize?: number;
  /** Baseline price. Defaults to the first visible close. */
  baselinePrice?: number;
}

const DEFAULT_CHART_TYPE: ChartTypeOption = {
  id: "candle",
  label: "Candles",
  closeOnly: false,
};

/**
 * The chart types implemented by this wave. Sequence types such as Kagi,
 * line break, and point & figure remain specified-but-unbuilt; they can join
 * this registry without changing the chart controller.
 */
export const CHART_TYPE_OPTIONS: readonly ChartTypeOption[] = [
  DEFAULT_CHART_TYPE,
  { id: "hollow", label: "Hollow candles", closeOnly: false },
  { id: "ohlc", label: "OHLC bars", closeOnly: false },
  { id: "hlc", label: "HLC bars", closeOnly: false },
  { id: "high-low", label: "High-low", closeOnly: false },
  { id: "line", label: "Line", closeOnly: true },
  { id: "step", label: "Step line", closeOnly: true },
  { id: "area", label: "Area", closeOnly: true },
  { id: "columns", label: "Columns", closeOnly: false },
  { id: "baseline", label: "Baseline", closeOnly: true },
  { id: "renko", label: "Renko", closeOnly: false },
  { id: "heikin-ashi", label: "Heikin Ashi", closeOnly: false },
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

const MAX_RENKO_BRICKS = 50_000;

function renkoBrickSize(bars: readonly Bar[], options: ChartTypeOptions): number {
  const requested = options.renkoBrickSize;
  if (requested != null && Number.isFinite(requested) && requested > 0) return requested;
  const first = bars[0];
  return Math.max(0.01, Math.abs(first?.c ?? 1) * 0.01);
}

interface RenkoSeries {
  bricks: Bar[];
  sourceIndex: number[];
}

/**
 * Close-based Renko. The first close is the initial anchor; a brick is emitted
 * whenever the close moves at least one brick size. The source index of the
 * bar that confirmed each brick is retained for hover, legends, and anchors.
 * Volume is split evenly when one source bar confirms several bricks.
 */
function buildRenko(bars: readonly Bar[], brickSize: number): RenkoSeries {
  const bricks: Bar[] = [];
  const sourceIndex: number[] = [];
  if (!bars.length || !(brickSize > 0)) return { bricks, sourceIndex };

  const first = bars[0];
  let anchor = first?.c ?? 0;

  for (let index = 0; index < bars.length; index += 1) {
    const source = bars[index];
    if (!source) continue;
    let generated = 0;

    while (source.c >= anchor + brickSize && bricks.length < MAX_RENKO_BRICKS) {
      const open = anchor;
      const close = anchor + brickSize;
      bricks.push({ t: source.t, o: open, h: close, l: open, c: close, v: 0 });
      sourceIndex.push(index);
      anchor = close;
      generated += 1;
    }

    while (source.c <= anchor - brickSize && bricks.length < MAX_RENKO_BRICKS) {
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

    if (bricks.length >= MAX_RENKO_BRICKS) break;
  }

  return { bricks, sourceIndex };
}

/**
 * Prepare the display series for a chart type. Bar-aligned types keep the
 * source indices; Renko returns a brick sequence with an explicit mapping back
 * to the source bar that confirmed each brick.
 */
export function prepareChartSeries(
  bars: readonly Bar[],
  chartType: ChartType,
  options: ChartTypeOptions = {},
): PreparedSeries {
  if (chartType === "renko") {
    const renko = buildRenko(bars, renkoBrickSize(bars, options));
    return createPreparedSeries(renko.bricks, renko.sourceIndex, "display");
  }
  return createPreparedSeries(chartType === "heikin-ashi" ? toHeikinAshi(bars) : bars);
}

/**
 * The series a painter should consume. Every chart type paints raw bars except
 * Heikin Ashi (transformed copy) and Renko (derived brick sequence).
 */
export function barsForChartType(
  bars: readonly Bar[],
  chartType: ChartType,
  options: ChartTypeOptions = {},
): readonly Bar[] {
  return prepareChartSeries(bars, chartType, options).bars;
}
