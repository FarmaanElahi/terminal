import { clamp, formatCompact, formatPrice, formatPercent, niceTicks } from "./utils.js";
import type {
  ChartLayout,
  PriceScaleMode,
  PriceScaleTick,
  TimeTick,
  VisibleRange,
} from "./types.js";

/**
 * Price -> pixel mapping. The scale always interpolates linearly over a
 * *transformed* range; `mode` changes the transform:
 *   linear  : value = price
 *   log     : value = ln(price)
 *   percent : value = (price / base - 1) * 100
 * This keeps toY/fromY to a single pair of formulas and makes percent scaling
 * anchor-able to the first visible bar.
 */
export class PriceScale {
  top = 0;
  height = 1;
  min = 0;
  max = 1;
  mode: PriceScaleMode = "linear";
  base: number | null = null;
  /** Format labels as prices, percentages, or compact volume independently of the transform. */
  labelMode: "price" | "percent" | "volume" = "price";
  /** True after a user drag-to-scale operation. */
  manual = false;

  setBounds(top: number, height: number): void {
    this.top = top;
    this.height = Math.max(1, height);
  }

  setMode(mode: PriceScaleMode, base: number | null = null): void {
    this.mode = mode;
    this.base = mode === "percent" ? base : null;
  }

  project(price: number): number {
    if (this.mode === "log") return Math.log(Math.max(price, 1e-9));
    if (this.mode === "percent") {
      const base = this.base && Math.abs(this.base) > 1e-9 ? this.base : price;
      return (price / base - 1) * 100;
    }
    return price;
  }

  unproject(value: number): number {
    if (this.mode === "log") return Math.exp(value);
    if (this.mode === "percent") {
      const base = this.base && Math.abs(this.base) > 1e-9 ? this.base : 1;
      return (value / 100 + 1) * base;
    }
    return value;
  }

  /** Give the scale a price range. Padding is a fraction of the range. */
  setPriceRange(minPrice: number, maxPrice: number, padding = 0.08): void {
    let lo = this.project(minPrice);
    let hi = this.project(maxPrice);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = 0;
      hi = 1;
    }
    if (hi < lo) [lo, hi] = [hi, lo];
    if (hi - lo < 1e-9) {
      const delta = Math.max(Math.abs(lo) * 0.02, 0.5);
      lo -= delta;
      hi += delta;
    }
    const pad = (hi - lo) * padding;
    this.min = lo - pad;
    this.max = hi + pad;
    this.manual = false;
  }

  /** User-driven vertical zoom or pan; survives autoscale until cleared. */
  setManualRange(minPrice: number, maxPrice: number, padding = 0): void {
    this.setPriceRange(minPrice, maxPrice, padding);
    this.manual = true;
  }

  clearManualRange(): void {
    this.manual = false;
  }

  toY(price: number): number {
    const value = this.project(price);
    const t = (value - this.min) / (this.max - this.min);
    return this.top + (1 - t) * this.height;
  }

  fromY(y: number): number {
    const t = 1 - (y - this.top) / this.height;
    return this.unproject(this.min + t * (this.max - this.min));
  }

  priceSpan(): number {
    return Math.abs(this.unproject(this.max) - this.unproject(this.min));
  }

  label(value: number): string {
    if (this.labelMode === "volume") return formatCompact(this.unproject(value));
    if (this.mode === "percent" || this.labelMode === "percent") {
      return formatPercent(value, 2);
    }
    return formatPrice(this.unproject(value), this.priceSpan());
  }

  ticks(targetCount = 6): PriceScaleTick[] {
    return niceTicks(this.min, this.max, targetCount)
      .filter((value) => {
        const y = this.toY(this.unproject(value));
        return y >= this.top - 1 && y <= this.top + this.height + 1;
      })
      .map((value) => {
        const price = this.unproject(value);
        return { value, price, y: this.toY(price), label: this.label(value) };
      });
  }
}

/**
 * Horizontal scale. Index space is fractional and measured in bars.
 * x(i) = plotLeft + (i - firstBar + 0.5) * barSpacing
 * so x(i) is the centre of bar i.
 */
export class TimeScale {
  plotLeft = 0;
  plotWidth = 100;
  barSpacing = 8;
  firstBar = 0;

  setBounds(left: number, width: number): void {
    this.plotLeft = left;
    this.plotWidth = Math.max(1, width);
  }

  get visibleCount(): number {
    return this.plotWidth / this.barSpacing;
  }

  xForIndex(index: number): number {
    return this.plotLeft + (index - this.firstBar + 0.5) * this.barSpacing;
  }

  indexForX(x: number): number {
    return (x - this.plotLeft) / this.barSpacing + this.firstBar - 0.5;
  }

  visibleRange(length: number, overscan = 2): VisibleRange {
    const from = Math.max(0, Math.floor(this.firstBar) - overscan);
    const to = Math.min(length - 1, Math.ceil(this.firstBar + this.visibleCount) + overscan);
    return { from, to };
  }

  clampToData(length: number, rightMargin = 4): void {
    const maxFirst = Math.max(-rightMargin, length - this.visibleCount + rightMargin);
    this.firstBar = clamp(this.firstBar, -rightMargin, maxFirst);
  }

  panByPixels(dx: number): void {
    this.firstBar -= dx / this.barSpacing;
  }

  /** Zoom around a pixel x, keeping the bar under the cursor fixed. */
  zoomAt(factor: number, anchorX: number, length: number): boolean {
    const anchorIndex = this.indexForX(anchorX);
    const nextSpacing = clamp(this.barSpacing * factor, 2, 42);
    if (nextSpacing === this.barSpacing) return false;
    this.barSpacing = nextSpacing;
    this.firstBar = anchorIndex - (anchorX - this.plotLeft) / this.barSpacing + 0.5;
    this.clampToData(length);
    return true;
  }

  scrollToLatest(length: number, visibleBars = 160, rightMargin = 4): void {
    if (!length) return;
    this.barSpacing = clamp(this.plotWidth / visibleBars, 2, 24);
    this.firstBar = length - this.visibleCount + rightMargin;
    this.clampToData(length, rightMargin);
  }

  isAtRight(length: number): boolean {
    return this.firstBar + this.visibleCount >= length - 0.5;
  }
}

/** One transform surface shared by renderers, hit-testing, and gestures. */
export class CoordinateSpace {
  readonly layout: ChartLayout;
  readonly timeScale: TimeScale;
  readonly priceScale: PriceScale;

  constructor(layout: ChartLayout, timeScale: TimeScale, priceScale: PriceScale) {
    this.layout = layout;
    this.timeScale = timeScale;
    this.priceScale = priceScale;
  }

  pointFor(index: number, price: number): { x: number; y: number } {
    return { x: this.timeScale.xForIndex(index), y: this.priceScale.toY(price) };
  }

  /** Chart-space (index, price) ↔ screen-space (x, y). */
  chartToScreen(index: number, price: number): { x: number; y: number } {
    return this.pointFor(index, price);
  }

  screenToChart(x: number, y: number): { index: number; price: number } {
    return { index: this.indexAtX(x), price: this.priceAtY(y) };
  }

  indexAtX(x: number): number {
    return this.timeScale.indexForX(x);
  }

  priceAtY(y: number): number {
    return this.priceScale.fromY(y);
  }

  xToIndex(x: number): number {
    return this.indexAtX(x);
  }

  indexToX(index: number): number {
    return this.timeScale.xForIndex(index);
  }

  yToPrice(y: number): number {
    return this.priceAtY(y);
  }

  priceToY(price: number): number {
    return this.priceScale.toY(price);
  }

  isInMain(x: number, y: number): boolean {
    return x >= 0 && x <= this.layout.plotRight && y >= this.layout.main.top && y <= this.layout.main.bottom;
  }

  isInPlot(x: number, y: number): boolean {
    return x >= 0 && x <= this.layout.plotRight && y >= this.layout.main.top && y <= this.layout.plotBottom;
  }
}

/** Choose time-axis ticks at a minimum pixel distance. */
export function timeTicks(
  scale: TimeScale,
  visible: VisibleRange,
  minPixelGap = 104,
): TimeTick[] {
  const step = Math.max(1, Math.ceil(minPixelGap / scale.barSpacing));
  const start = Math.ceil(scale.firstBar / step) * step;
  const ticks: TimeTick[] = [];
  for (let index = Math.max(0, start); index <= visible.to; index += step) {
    const x = scale.xForIndex(index);
    if (x >= 0 && x <= scale.plotWidth) ticks.push({ index, x });
  }
  return ticks;
}
