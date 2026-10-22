import type { Bar, ChartType } from "./types.js";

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
 * The series a painter should consume. Every chart type currently paints the
 * raw bars except Heikin Ashi, which paints a deterministic transformed copy.
 */
export function barsForChartType(bars: readonly Bar[], chartType: ChartType): readonly Bar[] {
  return chartType === "heikin-ashi" ? toHeikinAshi(bars) : bars;
}
