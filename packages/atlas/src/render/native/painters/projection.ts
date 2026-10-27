import type { ChartState, RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { Bar, VisibleRange } from "../../../core/types.js";

const DEFAULT_VISIBLE_BARS = 120;

export interface NativeTimeTick {
  x: number;
  label: string;
}

export interface NativeProjection {
  readonly from: number;
  readonly to: number;
  readonly priceMin: number;
  readonly priceMax: number;
  readonly priceTicks: readonly number[];
  readonly timeTicks: readonly NativeTimeTick[];
  xForIndex(index: number): number;
  yForPrice(price: number): number;
}

export function createProjection(state: ChartState, layout: RendererLayout): NativeProjection | null {
  const range = resolveVisibleRange(state);
  if (!range || range.to < range.from || state.bars.length === 0) return null;

  const from = Math.max(0, Math.floor(range.from));
  const to = Math.min(state.bars.length - 1, Math.ceil(range.to));
  if (to < from) return null;

  let min = Infinity;
  let max = -Infinity;
  for (let index = from; index <= to; index += 1) {
    const bar = state.bars[index];
    if (!bar) continue;
    if (bar.l < min) min = bar.l;
    if (bar.h > max) max = bar.h;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;

  const padding = (max - min) * 0.08 || Math.max(1, Math.abs(max) * 0.01);
  min -= padding;
  max += padding;

  const { plotLeft, plotWidth, main } = layout;
  const count = to - from + 1;
  const spacing = plotWidth / count;

  return {
    from,
    to,
    priceMin: min,
    priceMax: max,
    priceTicks: makePriceTicks(min, max, 5),
    timeTicks: makeTimeTicks(state.bars, from, to, 5, (index) =>
      plotLeft + (index - from + 0.5) * spacing,
    ),
    xForIndex: (index) => plotLeft + (index - from + 0.5) * spacing,
    yForPrice: (price) =>
      main.top + ((max - price) / (max - min)) * main.height,
  };
}

/** Temporary until TimeScale owns the viewport. */
function resolveVisibleRange(state: ChartState): VisibleRange | null {
  if (state.visibleRange) return state.visibleRange;
  if (state.bars.length === 0) return null;
  return {
    from: Math.max(0, state.bars.length - DEFAULT_VISIBLE_BARS),
    to: state.bars.length - 1,
  };
}

function makePriceTicks(min: number, max: number, count: number): number[] {
  const ticks: number[] = [];
  for (let index = 0; index < count; index += 1) {
    ticks.push(min + ((max - min) * index) / (count - 1));
  }
  return ticks;
}

function makeTimeTicks(
  bars: readonly Bar[],
  from: number,
  to: number,
  count: number,
  xForIndex: (index: number) => number,
): NativeTimeTick[] {
  const ticks: NativeTimeTick[] = [];
  for (let index = 0; index < count; index += 1) {
    const barIndex = Math.round(from + ((to - from) * index) / (count - 1));
    const bar = bars[barIndex];
    if (!bar) continue;
    ticks.push({ x: xForIndex(barIndex), label: timeLabel(bar.t) });
  }
  return ticks;
}

function timeLabel(time: number): string {
  const date = new Date(time);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month}/${day} ${hours}:${minutes}`;
}
