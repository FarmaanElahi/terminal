import { clamp, formatCompact, formatPrice, formatPercent, formatTimeTickLabel, niceTicks } from "./utils.js";
import { parseClock, zonedParts } from "./session.js";
import { isSecondsTimeframe, timeframeUnit } from "./timeframe.js";
import type {
  Bar,
  ChartLayout,
  PriceScaleMode,
  PriceScaleTick,
  SessionInfo,
  Timeframe,
  TimeTick,
  TimeTickGranularity,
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
  /** Monotonic projection revision for render-cache keys. */
  revision = 0;

  private _touch(): void {
    this.revision += 1;
  }

  setBounds(top: number, height: number): void {
    if (this.top !== top || this.height !== Math.max(1, height)) this._touch();
    this.top = top;
    this.height = Math.max(1, height);
  }

  setMode(mode: PriceScaleMode, base: number | null = null): void {
    const nextBase = mode === "percent" ? base : null;
    if (this.mode !== mode || this.base !== nextBase) this._touch();
    this.mode = mode;
    this.base = nextBase;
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

  /**
   * Autoscale using TradingView-style margins expressed as fractions of pane
   * height. The data range occupies `1 - topFraction - bottomFraction` of the
   * pane; the rest is padding above/below.
   */
  setPriceRangeWithHeightMargins(
    minPrice: number,
    maxPrice: number,
    topFraction = 0.1,
    bottomFraction = 0.08,
  ): void {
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
    const top = clamp(topFraction, 0, 0.3);
    const bottom = clamp(bottomFraction, 0, 0.3);
    const visible = Math.max(0.05, 1 - top - bottom);
    const range = hi - lo;
    this.min = lo - (range * bottom) / visible;
    this.max = hi + (range * top) / visible;
    this.manual = false;
    this._touch();
  }

  /** Give the scale a price range. Padding is a fraction of the range. */
  setPriceRange(minPrice: number, maxPrice: number, padding = 0.08): void {
    this.setPriceRangeWithMargins(minPrice, maxPrice, padding * 100, padding * 100);
  }

  /**
   * Autoscale with independent top/bottom margins expressed as percentages of
   * the visible price range. Manual ranges use setManualRange and are untouched.
   */
  setPriceRangeWithMargins(
    minPrice: number,
    maxPrice: number,
    topPercent = 20,
    bottomPercent = 20,
  ): void {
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
    const range = hi - lo;
    const top = Math.max(0, Math.min(100, topPercent)) / 100;
    const bottom = Math.max(0, Math.min(100, bottomPercent)) / 100;
    this.min = lo - range * bottom;
    this.max = hi + range * top;
    this.manual = false;
    this._touch();
  }

  /** User-driven vertical zoom or pan; survives autoscale until cleared. */
  setManualRange(minPrice: number, maxPrice: number, padding = 0): void {
    this.setPriceRange(minPrice, maxPrice, padding);
    this.manual = true;
  }

  clearManualRange(): void {
    if (this.manual) this._touch();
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
export const MIN_BAR_SPACING = 0.5;

/** TradingView max spacing: at least two bars visible unless low-density mode. */
export function maxBarSpacingForWidth(plotWidth: number, lowDensityBars = false): number {
  const width = Number.isFinite(plotWidth) && plotWidth > 0 ? plotWidth : 1;
  return Math.max(MIN_BAR_SPACING, width / (lowDensityBars ? 1 : 2));
}

export class TimeScale {
  plotLeft = 0;
  plotWidth = 100;
  barSpacing = 8;
  firstBar = 0;
  /** Monotonic projection revision for render-cache keys. */
  revision = 0;
  /** Resting empty bars before the first data bar. */
  marginLeft = 5;
  /** Resting empty bars after the last data bar. */
  marginRight = 5;
  /** Maximum empty bars the viewport can pan into before the first data bar. */
  limitLeft = 500;
  /** Maximum empty bars the viewport can pan into after the last data bar. */
  limitRight = 500;

  setBounds(left: number, width: number): void {
    const nextWidth = Math.max(1, width);
    if (this.plotLeft !== left || this.plotWidth !== nextWidth) this.revision += 1;
    this.plotLeft = left;
    this.plotWidth = nextWidth;
  }

  get visibleCount(): number {
    return this.plotWidth / this.barSpacing;
  }

  minBarSpacing(): number {
    return MIN_BAR_SPACING;
  }

  maxBarSpacing(lowDensityBars = false): number {
    return maxBarSpacingForWidth(this.plotWidth, lowDensityBars);
  }

  clampBarSpacing(value: number, lowDensityBars = false): number {
    return clamp(value, this.minBarSpacing(), this.maxBarSpacing(lowDensityBars));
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

  clampToData(
    length: number,
    rightLimit = this.limitRight,
    leftLimit = this.limitLeft,
  ): void {
    const before = this.firstBar;
    const minFirst = -Math.max(0, leftLimit);
    const maxFirst = Math.max(minFirst, length - this.visibleCount + Math.max(0, rightLimit));
    this.firstBar = clamp(this.firstBar, minFirst, maxFirst);
    if (this.firstBar !== before) this.revision += 1;
  }

  panByPixels(dx: number): void {
    if (dx !== 0 && Number.isFinite(dx)) this.revision += 1;
    this.firstBar -= dx / this.barSpacing;
  }

  /** Zoom around a pixel x, keeping the bar under the cursor fixed. */
  zoomAt(factor: number, anchorX: number, length: number): boolean {
    // Pin the nearest bar center under the cursor, matching TradingView. A
    // fractional anchor makes bar-spacing changes churn subpixel phases.
    const anchorIndex = Math.round(this.indexForX(anchorX));
    const nextSpacing = this.clampBarSpacing(this.barSpacing * factor);
    if (nextSpacing === this.barSpacing) return false;
    this.barSpacing = nextSpacing;
    this.firstBar = anchorIndex - (anchorX - this.plotLeft) / this.barSpacing + 0.5;
    this.clampToData(length);
    this.revision += 1;
    return true;
  }

  scrollToLatest(length: number, visibleBars = 160, rightMargin = this.marginRight): void {
    if (!length) return;
    this.barSpacing = this.clampBarSpacing(this.plotWidth / Math.max(1, visibleBars));
    this.firstBar = length - this.visibleCount + Math.max(0, rightMargin);
    this.clampToData(length);
    this.revision += 1;
  }

  /** True when the viewport is still at the configured latest-bar margin. */
  isAtLatest(length: number, tolerance = 0.75): boolean {
    const rightOffset = this.firstBar + this.visibleCount - length;
    return Math.abs(rightOffset - Math.max(0, this.marginRight)) <= tolerance;
  }

  /** @deprecated Use isAtLatest for follow-latest decisions. */
  isAtRight(length: number): boolean {
    return this.isAtLatest(length);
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

export interface TimeTickOptions {
  /** Visible display bars; required for calendar-aware ticks. */
  bars?: readonly Bar[];
  /** Active timeframe; selects the candidate interval family. */
  timeframe?: Timeframe;
  /** Exchange session used for intraday bucket anchoring. */
  session?: SessionInfo;
  /** Exchange timezone fallback when no full session is supplied. */
  timezone?: string;
  /** Timestamp for any display index, including projected empty margins. */
  timeAt?: (index: number) => number;
}

type GridUnit = "minute" | "hour" | "day" | "week" | "month" | "year" | "bar";

interface GridCandidate {
  unit: GridUnit;
  amount: number;
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function intradayCandidates(): GridCandidate[] {
  return [
    { unit: "minute", amount: 1 },
    { unit: "minute", amount: 5 },
    { unit: "minute", amount: 15 },
    { unit: "minute", amount: 30 },
    { unit: "hour", amount: 1 },
    { unit: "hour", amount: 2 },
    { unit: "hour", amount: 4 },
    { unit: "day", amount: 1 },
  ];
}

function dailyCandidates(): GridCandidate[] {
  return [
    { unit: "day", amount: 1 },
    { unit: "day", amount: 2 },
    { unit: "day", amount: 5 },
    { unit: "week", amount: 1 },
    { unit: "week", amount: 2 },
    { unit: "month", amount: 1 },
    { unit: "month", amount: 3 },
    { unit: "month", amount: 6 },
    { unit: "year", amount: 1 },
    { unit: "year", amount: 2 },
  ];
}

function weeklyCandidates(): GridCandidate[] {
  return [
    { unit: "week", amount: 1 },
    { unit: "week", amount: 2 },
    { unit: "week", amount: 4 },
    { unit: "week", amount: 13 },
    { unit: "week", amount: 26 },
    { unit: "week", amount: 52 },
    { unit: "month", amount: 3 },
    { unit: "month", amount: 6 },
    { unit: "year", amount: 1 },
    { unit: "year", amount: 2 },
    { unit: "year", amount: 5 },
    { unit: "year", amount: 10 },
  ];
}

function monthlyCandidates(): GridCandidate[] {
  return [
    { unit: "month", amount: 1 },
    { unit: "month", amount: 2 },
    { unit: "month", amount: 3 },
    { unit: "month", amount: 6 },
    { unit: "month", amount: 12 },
    { unit: "month", amount: 24 },
    { unit: "month", amount: 36 },
    { unit: "month", amount: 60 },
    { unit: "month", amount: 120 },
  ];
}

const BAR_COUNT_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000];

function candidatesFor(timeframe: Timeframe): GridCandidate[] {
  const unit = timeframeUnit(timeframe);
  if (unit === "s" || unit === "m" || unit === "h") return intradayCandidates();
  if (unit === "D") return dailyCandidates();
  if (unit === "W") return weeklyCandidates();
  if (unit === "M") return monthlyCandidates();
  return BAR_COUNT_STEPS.map((amount) => ({ unit: "bar", amount }));
}

function gridBucketKey(
  timestamp: number,
  index: number,
  candidate: GridCandidate,
  session: SessionInfo,
): string {
  const timezone = session.timezone;
  if (candidate.unit === "bar") return String(Math.floor(index / Math.max(1, candidate.amount)));
  const parts = zonedParts(timestamp, timezone);
  if (candidate.unit === "day") {
    const ordinal = Date.UTC(parts.year, parts.month - 1, parts.day);
    if (candidate.amount % 7 === 0) {
      const monday = ordinal - ((parts.weekday + 6) % 7) * DAY_MS;
      const weeks = candidate.amount / 7;
      return `w${Math.floor((Math.floor(monday / WEEK_MS) + weeks - 1) / weeks)}`;
    }
    return `d${Math.floor(ordinal / (DAY_MS * candidate.amount))}`;
  }
  if (candidate.unit === "week") {
    const monday = Date.UTC(parts.year, parts.month - 1, parts.day) - ((parts.weekday + 6) % 7) * DAY_MS;
    return `w${Math.floor((Math.floor(monday / WEEK_MS) + candidate.amount - 1) / candidate.amount)}`;
  }
  if (candidate.unit === "month") {
    const monthIndex = parts.year * 12 + (parts.month - 1);
    return `m${Math.floor(monthIndex / candidate.amount)}`;
  }
  if (candidate.unit === "year") {
    return `y${Math.floor(parts.year / candidate.amount)}`;
  }
  const openMs = parseClock(session.open) * 60_000;
  const elapsedMs =
    (parts.hour * 60 + parts.minute) * 60_000 +
    parts.second * 1000 +
    parts.millisecond -
    openMs;
  const stepMs =
    candidate.unit === "minute"
      ? candidate.amount * 60_000
      : candidate.amount * 3_600_000;
  return `${parts.dateKey}:${Math.floor(elapsedMs / stepMs)}`;
}

function labelGranularity(
  candidate: GridCandidate,
  timeframe: Timeframe,
  firstTime: number,
  lastTime: number,
): TimeTickGranularity {
  const span = Math.max(0, lastTime - firstTime);
  if (candidate.unit === "bar") {
    if (span >= 365 * DAY_MS) return "year";
    if (span >= 60 * DAY_MS) return "month";
    if (span >= 2 * DAY_MS) return "date";
    return isSecondsTimeframe(timeframe) ? "time-seconds" : "time";
  }
  if (candidate.unit === "minute" || candidate.unit === "hour") {
    return isSecondsTimeframe(timeframe) ? "time-seconds" : "time";
  }
  if (candidate.unit === "day" || candidate.unit === "week") {
    return span >= 365 * DAY_MS ? "date-year" : "date";
  }
  if (candidate.unit === "month") {
    return candidate.amount >= 12 ? "year" : "month";
  }
  return "year";
}

function ticksForCandidate(
  scale: TimeScale,
  visible: VisibleRange,
  bars: readonly Bar[],
  candidate: GridCandidate,
  session: SessionInfo,
  targetGap: number,
  granularity: TimeTickGranularity,
  timeAt?: (index: number) => number,
): TimeTick[] | null {
  const timeForIndex = (index: number): number | null => {
    const projected = timeAt?.(index);
    if (projected != null && Number.isFinite(projected)) return projected;
    return bars[index]?.t ?? null;
  };
  const previousIndex = visible.from - 1;
  const previousTime = timeForIndex(previousIndex);
  let lastKey = previousTime != null
    ? gridBucketKey(previousTime, previousIndex, candidate, session)
    : null;
  let lastX = -Infinity;
  let droppedFirst = false;
  let lastDateKey = "";
  const firstVisibleTime = timeForIndex(visible.from);
  if (firstVisibleTime != null) lastDateKey = zonedParts(firstVisibleTime, session.timezone).dateKey;
  const ticks: TimeTick[] = [];
  for (let index = visible.from; index <= visible.to; index += 1) {
    const time = timeForIndex(index);
    if (time == null) continue;
    const key = gridBucketKey(time, index, candidate, session);
    if (key === lastKey) continue;
    lastKey = key;
    const x = scale.xForIndex(index);
    if (x < 0 || x > scale.plotWidth) continue;
    if (ticks.length && x - lastX < targetGap) {
      // The first bucket at the left edge can be a partial interval. Drop that
      // one tick and re-check the next full interval instead of coarsening the
      // whole grid unnecessarily.
      if (!droppedFirst && ticks.length === 1) {
        droppedFirst = true;
        ticks.length = 0;
        lastX = -Infinity;
      } else {
        return null;
      }
    }
    let label = formatTimeTickLabel(time, granularity, session.timezone);
    if (granularity === "time" || granularity === "time-seconds") {
      const dateKey = zonedParts(time, session.timezone).dateKey;
      if (lastDateKey && dateKey !== lastDateKey) {
        label = `${formatTimeTickLabel(time, "date", session.timezone)} ${label}`;
      }
      lastDateKey = dateKey;
    }
    ticks.push({ index, x, time, label, granularity });
    lastX = x;
  }
  return ticks;
}

/**
 * Choose time-axis ticks at calendar boundaries. The smallest candidate
 * interval whose rendered gap clears `minPixelGap` wins. Index-only stepping is
 * retained only as a fallback for callers without bars/timeframe metadata.
 */
export function timeTicks(
  scale: TimeScale,
  visible: VisibleRange,
  minPixelGap = 96,
  options: TimeTickOptions = {},
): TimeTick[] {
  const { bars, timeframe, session, timezone, timeAt } = options;
  if (!bars?.length || !timeframe) {
    const step = Math.max(1, Math.ceil(minPixelGap / scale.barSpacing));
    const start = Math.ceil(scale.firstBar / step) * step;
    const ticks: TimeTick[] = [];
    for (let index = Math.max(0, start); index <= visible.to; index += step) {
      const x = scale.xForIndex(index);
      if (x >= 0 && x <= scale.plotWidth) ticks.push({ index, x });
    }
    return ticks;
  }
  const activeSession: SessionInfo = session ?? {
    timezone: timezone ?? "UTC",
    open: "00:00",
    close: "23:59",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
  };
  const firstTime = timeAt?.(visible.from) ?? bars[Math.max(0, visible.from)]?.t;
  const lastTime = timeAt?.(visible.to) ?? bars[Math.min(bars.length - 1, visible.to)]?.t;
  if (firstTime == null || lastTime == null) return [];
  for (const candidate of candidatesFor(timeframe)) {
    const granularity = labelGranularity(candidate, timeframe, firstTime, lastTime);
    const ticks = ticksForCandidate(
      scale,
      visible,
      bars,
      candidate,
      activeSession,
      minPixelGap,
      granularity,
      timeAt,
    );
    if (ticks && ticks.length) return ticks;
  }
  const index = visible.from;
  const time = timeAt?.(index) ?? bars[index]?.t;
  if (time == null) return [];
  const granularity = labelGranularity(
    { unit: "day", amount: 1 },
    timeframe,
    firstTime,
    lastTime,
  );
  return [{
    index,
    x: scale.xForIndex(index),
    time,
    label: formatTimeTickLabel(time, granularity, activeSession.timezone),
    granularity,
  }];
}
