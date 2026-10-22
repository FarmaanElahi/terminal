import { clamp } from "./utils.js";
import type { Bar, ChartType, UnixMs } from "./types.js";

export interface ChartTypeOption {
  id: ChartType;
  label: string;
  /** Price scaling only needs close values, not the full high/low range. */
  closeOnly: boolean;
}

const DEFAULT_CHART_TYPE: ChartTypeOption = {
  id: "candle",
  label: "Candles",
  closeOnly: false,
};

/**
 * The chart types implemented by this wave. Transform-heavy or ambiguous
 * types (Renko, Kagi, P&F, columns, baseline, and the HLC-area variants) are
 * intentionally absent until their semantics are specified and tested.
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
  /** Source bar index for a display index, clamped to the series bounds. */
  sourceIndexAt(displayIndex: number): number;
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
    sourceIndexAt(displayIndex: number): number {
      if (!bars.length) return -1;
      const index = clamp(Math.trunc(displayIndex), 0, bars.length - 1);
      return mapping?.[index] ?? index;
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

/**
 * Prepare the display series for a chart type. Every type in the current wave
 * is bar-aligned; sequence types will supply a source mapping here.
 */
export function prepareChartSeries(bars: readonly Bar[], chartType: ChartType): PreparedSeries {
  return createPreparedSeries(chartType === "heikin-ashi" ? toHeikinAshi(bars) : bars);
}

/**
 * The series a painter should consume. Every chart type currently paints the
 * raw bars except Heikin Ashi, which paints a deterministic transformed copy.
 */
export function barsForChartType(bars: readonly Bar[], chartType: ChartType): readonly Bar[] {
  return prepareChartSeries(bars, chartType).bars;
}
