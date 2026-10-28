import type { ChartState, RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { Bar } from "../../../core/types.js";
import type { NativeTheme } from "../theme.js";

export interface NativeViewport {
  firstBar: number;
  barSpacing: number;
  priceMin: number;
  priceMax: number;
  manualPrice: boolean;
}

export interface NativeCrosshair {
  x: number;
  y: number;
}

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
  indexForX(x: number): number;
  priceForY(y: number): number;
}

export interface NativeFrame {
  state: ChartState;
  layout: RendererLayout;
  theme: NativeTheme;
  viewport: NativeViewport;
  projection: NativeProjection | null;
  crosshair: NativeCrosshair | null;
}

export function createProjection(
  state: ChartState,
  layout: RendererLayout,
  viewport: NativeViewport,
): NativeProjection | null {
  if (state.bars.length === 0 || viewport.barSpacing <= 0) return null;

  const from = Math.max(0, Math.floor(viewport.firstBar));
  const to = Math.min(
    state.bars.length - 1,
    Math.ceil(viewport.firstBar + layout.plotWidth / viewport.barSpacing),
  );
  if (to < from) return null;

  const { plotLeft, plotWidth, main } = layout;
  const priceMin = viewport.priceMin;
  const priceMax = viewport.priceMax;
  if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax) || priceMax <= priceMin) {
    return null;
  }

  const xForIndex = (index: number): number =>
    plotLeft + (index - viewport.firstBar + 0.5) * viewport.barSpacing;
  const yForPrice = (price: number): number =>
    main.top + ((priceMax - price) / (priceMax - priceMin)) * main.height;

  return {
    from,
    to,
    priceMin,
    priceMax,
    priceTicks: makePriceTicks(priceMin, priceMax, 5),
    timeTicks: makeTimeTicks(state.bars, layout, viewport, xForIndex).filter(
      (tick) => tick.x >= plotLeft && tick.x <= plotLeft + plotWidth,
    ),
    xForIndex,
    yForPrice,
    indexForX: (x) =>
      viewport.firstBar + (x - plotLeft) / viewport.barSpacing - 0.5,
    priceForY: (y) =>
      priceMax - ((y - main.top) / main.height) * (priceMax - priceMin),
  };
}

function makePriceTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const step = niceStep((max - min) / Math.max(1, count));
  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= max + step * 1e-6 && ticks.length < 128; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return ticks;
}

function makeTimeTicks(
  bars: readonly Bar[],
  layout: RendererLayout,
  viewport: NativeViewport,
  xForIndex: (index: number) => number,
): NativeTimeTick[] {
  if (bars.length === 0 || viewport.barSpacing <= 0) return [];
  const visible = layout.plotWidth / viewport.barSpacing;
  const step = Math.max(1, Math.round(niceStep(96 / viewport.barSpacing)));
  const start = Math.ceil(viewport.firstBar / step) * step;
  const end = viewport.firstBar + visible;
  const ticks: NativeTimeTick[] = [];
  for (
    let index = Math.max(0, start);
    index <= Math.min(bars.length - 1, Math.floor(end)) && ticks.length < 64;
    index += step
  ) {
    const bar = bars[index];
    if (!bar) continue;
    ticks.push({ x: xForIndex(index), label: formatTimeLabel(bar.t) });
  }
  return ticks;
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 2.5) return 2.5 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

export function formatTimeLabel(time: number): string {
  const date = new Date(time);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month}/${day} ${hours}:${minutes}`;
}
