import { clamp, formatCompact, formatPrice, formatPercent, formatTimeTickLabel, niceTicks } from "./utils.js";
import { parseClock, zonedParts } from "./session.js";
import { isSecondsTimeframe, timeframeUnit } from "./timeframe.js";
import {
  EMPTY_SCALE_RANGE,
  isValidBaseValue,
  logFormulaForBase,
  logicalToPrice,
  normalizeScaleRange,
  priceToLogical,
  type ScaleMargins,
  type ScaleMode,
  type ScaleRange,
  type ScaleSide,
} from "./scale-model.js";
import type {
  ModeLeaseState,
  PriceScaleFormat,
  PriceScaleSnapshot,
  ScaleDomain,
  ScaleOverlaySpec,
  ScaleSource,
} from "./scale-source.js";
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

export type {
  ModeLeaseState,
  PriceScaleFormat,
  PriceScaleSnapshot,
  ScaleDomain,
  ScaleOverlaySpec,
  ScaleSource,
} from "./scale-source.js";

/**
 * Standard price scale.
 *
 * The scale owns its sources, projection mode, label format, visibility, raw
 * manual range, and projected pixel range. It deliberately has no chart or
 * renderer dependency: a pane owns the scale, and a renderer paints its axis.
 */
export type PriceScaleOptions = Partial<Omit<PriceScaleSnapshot, "id">> & {
  id?: string;
};

function normalizeScaleMode(mode: ScaleMode | PriceScaleMode): ScaleMode {
  return mode === "linear" ? "normal" : mode;
}

function normalizedOverlay(spec: ScaleOverlaySpec): ScaleOverlaySpec {
  const fixed = spec.fixedRange
    ? normalizeScaleRange(spec.fixedRange.min, spec.fixedRange.max) ?? undefined
    : undefined;
  return {
    ...spec,
    heightFraction: clamp(spec.heightFraction, 0.05, 0.5),
    fixedRange: fixed,
  };
}

function copyRange(range: ScaleRange | null): ScaleRange | null {
  return range ? { min: range.min, max: range.max } : null;
}

export class PriceScale {
  readonly id: string;
  side: ScaleSide;
  mode: ScaleMode = "normal";
  format: PriceScaleFormat = "price";
  domain: ScaleDomain = "price";

  /** Hidden overlays have no axis view and do not consume a visible-scale slot. */
  axisVisible = true;
  overlay?: ScaleOverlaySpec;

  sources: ScaleSource[] = [];
  mainSourceId: string | null = null;

  autoScale = true;
  lockScale = false;
  scaleSeriesOnly = false;
  invert = false;
  alignLabels = true;
  margins: ScaleMargins = { top: 0.1, bottom: 0.08 };

  /** Raw units. `null` means autoscale. Never projected. */
  manualRange: ScaleRange | null = null;

  /** Projected pixel range. Derived; never persisted. */
  top = 0;
  height = 1;
  min = 0;
  max = 1;

  /** Percent/indexed reference for the current frame. Derived. */
  base: number | null = null;
  revision = 0;

  private _paneTop = 0;
  private _paneHeight = 1;
  private _lease: ModeLeaseState | null = null;

  constructor(options: PriceScaleOptions = {}) {
    this.id = options.id ?? "scale-main-price";
    this.side = options.side ?? "right";
    this.mode = normalizeScaleMode(options.mode ?? "normal");
    this.format = options.format ?? "price";
    this.domain = options.domain ?? "price";
    this.axisVisible = options.axisVisible ?? !options.overlay;
    this.overlay = options.overlay ? normalizedOverlay(options.overlay) : undefined;
    this.mainSourceId = options.mainSourceId ?? null;
    this.autoScale = options.autoScale ?? true;
    this.lockScale = options.lockScale ?? false;
    this.scaleSeriesOnly = options.scaleSeriesOnly ?? false;
    this.invert = options.invert ?? false;
    this.alignLabels = options.alignLabels ?? true;
    if (options.margins) this.setMargins(options.margins.top, options.margins.bottom);
    if (options.manualRange) {
      const range = normalizeScaleRange(options.manualRange.min, options.manualRange.max);
      if (range) {
        this.manualRange = range;
        this.autoScale = false;
        this._setProjectedFromRaw(range, "range", 0, 0);
      }
    }
    this._applyGeometry();
  }

  /**
   * Compatibility alias for the old formatter field. New code should use
   * `format`.
   */
  get labelMode(): "price" | "percent" | "volume" {
    return this.format === "number" ? "price" : this.format;
  }

  set labelMode(value: "price" | "percent" | "volume") {
    this.setFormat(value);
  }

  /** Compatibility projection of auto/manual state. */
  get manual(): boolean {
    return !this.autoScale || this.manualRange !== null;
  }

  set manual(value: boolean) {
    if (value) this.autoScale = false;
    else this.clearManualRange();
  }

  private _touch(): void {
    this.revision += 1;
  }

  private _applyGeometry(): void {
    const paneHeight = Math.max(1, this._paneHeight);
    if (this.overlay) {
      const height = Math.max(1, paneHeight * clamp(this.overlay.heightFraction, 0.05, 0.5));
      this.top = this._paneTop + paneHeight - height;
      this.height = height;
    } else {
      this.top = this._paneTop;
      this.height = paneHeight;
    }
  }

  setBounds(top: number, height: number): void {
    const nextTop = Number.isFinite(top) ? top : this._paneTop;
    const nextHeight = Math.max(1, Number.isFinite(height) ? height : this._paneHeight);
    const changed = this._paneTop !== nextTop || this._paneHeight !== nextHeight;
    this._paneTop = nextTop;
    this._paneHeight = nextHeight;
    const beforeTop = this.top;
    const beforeHeight = this.height;
    this._applyGeometry();
    if (changed || beforeTop !== this.top || beforeHeight !== this.height) this._touch();
  }

  setPaneGeometry(top: number, height: number): void {
    this.setBounds(top, height);
  }

  setOverlay(overlay: ScaleOverlaySpec | undefined): void {
    this.overlay = overlay ? normalizedOverlay(overlay) : undefined;
    if (overlay) this.axisVisible = false;
    this._applyGeometry();
    this._touch();
  }

  setFormat(format: PriceScaleFormat): void {
    if (this.format === format) return;
    this.format = format;
    this._touch();
  }

  setMargins(top: number, bottom: number): void {
    let nextTop = clamp(Number.isFinite(top) ? top : this.margins.top, 0, 0.3);
    let nextBottom = clamp(Number.isFinite(bottom) ? bottom : this.margins.bottom, 0, 0.3);
    if (nextTop + nextBottom > 0.95) {
      const scale = 0.95 / (nextTop + nextBottom);
      nextTop *= scale;
      nextBottom *= scale;
    }
    if (this.margins.top !== nextTop || this.margins.bottom !== nextBottom) {
      this.margins = { top: nextTop, bottom: nextBottom };
      this._touch();
    }
  }

  setMode(mode: ScaleMode | PriceScaleMode, base: number | null = null): void {
    this._lease = null;
    this._applyMode(normalizeScaleMode(mode), base);
  }

  private _applyMode(mode: ScaleMode, base: number | null): void {
    const nextBase = mode === "percent" || mode === "indexed100" ? base : null;
    const changed = this.mode !== mode || this.base !== nextBase;
    this.mode = mode;
    this.base = nextBase;
    if (this.manualRange) {
      const projected = this._projectRange(this.manualRange);
      if (projected) {
        this.min = projected.min;
        this.max = projected.max;
      } else {
        this.manualRange = null;
        this.autoScale = true;
      }
    }
    if (changed) this._touch();
  }

  leaseMode(ownerId: string, mode: ScaleMode, format: PriceScaleFormat): void {
    if (!ownerId) return;
    if (!this._lease) {
      this._lease = {
        owners: new Set<string>(),
        restoreMode: this.mode,
        restoreFormat: this.format,
      };
    }
    this._lease.owners.add(ownerId);
    this._applyMode(normalizeScaleMode(mode), this.base);
    this.format = format;
    this._touch();
  }

  releaseMode(ownerId: string): boolean {
    const lease = this._lease;
    if (!lease || !lease.owners.has(ownerId)) return false;
    lease.owners.delete(ownerId);
    if (lease.owners.size > 0) return true;
    this._lease = null;
    this._applyMode(lease.restoreMode, this.base);
    this.format = lease.restoreFormat;
    this._touch();
    return true;
  }

  attach(source: ScaleSource): void {
    if (!source.id) throw new Error("Scale source must have an id");
    if (this.sources.some((item) => item.id === source.id)) {
      throw new Error(`Scale source already attached: ${source.id}`);
    }
    if (source.domain !== this.domain) {
      throw new Error(`Source ${source.id} domain ${source.domain} is incompatible with ${this.domain}`);
    }
    this.sources.push(source);
    if (!this.mainSourceId) this.mainSourceId = source.id;
    this._touch();
  }

  detach(sourceId: string): boolean {
    const index = this.sources.findIndex((source) => source.id === sourceId);
    if (index < 0) return false;
    this.sources.splice(index, 1);
    if (this.mainSourceId === sourceId) {
      this.mainSourceId = this.sources[0]?.id ?? null;
    }
    this._touch();
    return true;
  }

  setMainSource(sourceId: string | null): boolean {
    if (sourceId !== null && !this.sources.some((source) => source.id === sourceId)) return false;
    if (this.mainSourceId !== sourceId) {
      this.mainSourceId = sourceId;
      this._touch();
    }
    return true;
  }

  setAutoScale(enabled: boolean): void {
    if (!enabled) {
      if (!this.manualRange) {
        const raw = this._currentRawRange();
        if (raw) this.manualRange = raw;
      }
      this.autoScale = false;
      this.lockScale = false;
      this._touch();
      return;
    }
    const changed = !this.autoScale || this.manualRange !== null || this.lockScale;
    this.autoScale = true;
    this.manualRange = null;
    this.lockScale = false;
    if (changed) this._touch();
  }

  setLockScale(enabled: boolean): void {
    if (this.lockScale === enabled) return;
    this.lockScale = enabled;
    this._touch();
  }

  setScaleSeriesOnly(enabled: boolean): void {
    if (this.scaleSeriesOnly === enabled) return;
    this.scaleSeriesOnly = enabled;
    this._touch();
  }

  setInvert(enabled: boolean): void {
    if (this.invert === enabled) return;
    this.invert = enabled;
    this._touch();
  }

  setAlignLabels(enabled: boolean): void {
    if (this.alignLabels === enabled) return;
    this.alignLabels = enabled;
    this._touch();
  }

  /** Autoscale with margins expressed as fractions of pane height. */
  setPriceRangeWithHeightMargins(
    minPrice: number,
    maxPrice: number,
    topFraction = 0.1,
    bottomFraction = 0.08,
  ): void {
    this._setAutoscaleState();
    const range = normalizeScaleRange(minPrice, maxPrice);
    if (!range) return;
    this._setProjectedFromRaw(range, "height", topFraction, bottomFraction);
  }

  /** Legacy range-padding autoscale; padding is a fraction of the raw range. */
  setPriceRange(minPrice: number, maxPrice: number, padding = 0.08): void {
    this._setAutoscaleState();
    const range = normalizeScaleRange(minPrice, maxPrice);
    if (!range) return;
    this._setProjectedFromRaw(range, "padding", padding, padding);
  }

  /** Legacy asymmetric range-padding autoscale, in percent of the range. */
  setPriceRangeWithMargins(
    minPrice: number,
    maxPrice: number,
    topPercent = 20,
    bottomPercent = 20,
  ): void {
    this._setAutoscaleState();
    const range = normalizeScaleRange(minPrice, maxPrice);
    if (!range) return;
    this._setProjectedFromRaw(
      range,
      "padding",
      clamp(topPercent, 0, 100) / 100,
      clamp(bottomPercent, 0, 100) / 100,
    );
  }

  private _setAutoscaleState(): void {
    this.autoScale = true;
    this.manualRange = null;
    this.lockScale = false;
  }

  private _projectRange(range: ScaleRange): ScaleRange | null {
    const lo = this.project(range.min);
    const hi = this.project(range.max);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    return lo <= hi ? { min: lo, max: hi } : { min: hi, max: lo };
  }

  private _setProjectedFromRaw(
    raw: ScaleRange,
    layout: "range" | "padding" | "height",
    top: number,
    bottom: number,
  ): void {
    const projected = this._projectRange(raw);
    let lo = projected ? projected.min : raw.min;
    let hi = projected ? projected.max : raw.max;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = EMPTY_SCALE_RANGE.min;
      hi = EMPTY_SCALE_RANGE.max;
    }
    if (hi < lo) [lo, hi] = [hi, lo];
    const span = hi - lo;
    if (span < 1e-9) {
      const delta = Math.max(Math.abs(lo) * 0.02, 0.5);
      lo -= delta;
      hi += delta;
    }
    const dataSpan = hi - lo;
    if (layout === "height") {
      const topFraction = clamp(top, 0, 0.3);
      const bottomFraction = clamp(bottom, 0, 0.3);
      const visible = Math.max(0.05, 1 - topFraction - bottomFraction);
      this.min = lo - (dataSpan * bottomFraction) / visible;
      this.max = hi + (dataSpan * topFraction) / visible;
    } else {
      const topFraction = clamp(top, 0, 1);
      const bottomFraction = clamp(bottom, 0, 1);
      this.min = lo - dataSpan * bottomFraction;
      this.max = hi + dataSpan * topFraction;
    }
    this._touch();
  }

  private _currentRawRange(): ScaleRange | null {
    if (!Number.isFinite(this.min) || !Number.isFinite(this.max) || this.max <= this.min) return null;
    return normalizeScaleRange(this.unproject(this.min), this.unproject(this.max));
  }

  /** User-driven vertical zoom or pan. Stored in raw units. */
  setManualRange(minPrice: number, maxPrice: number, padding = 0): void {
    const range = normalizeScaleRange(minPrice, maxPrice);
    if (!range) return;
    let min = range.min;
    let max = range.max;
    if (padding > 0) {
      const delta = (max - min) * padding;
      min -= delta;
      max += delta;
    }
    this.manualRange = { min, max };
    this.autoScale = false;
    this.lockScale = false;
    this._setProjectedFromRaw(this.manualRange, "range", 0, 0);
  }

  clearManualRange(): void {
    const changed = !this.autoScale || this.manualRange !== null || this.lockScale;
    this.autoScale = true;
    this.manualRange = null;
    this.lockScale = false;
    if (changed) this._touch();
  }

  /** Canonical name for returning to autoscale. */
  resetRange(): void {
    this.clearManualRange();
  }

  /** Recompute the projected range from sources, manual state, or overlay policy. */
  recalculate(visible: VisibleRange): void {
    if (this.lockScale) return;
    if (this.overlay) {
      this._recalculateOverlay(visible);
      return;
    }
    if (this.manualRange) {
      this._setProjectedFromRaw(this.manualRange, "range", 0, 0);
      return;
    }
    if (!this.autoScale) return;

    const eligible = this._eligibleSources();
    const ranges = eligible
      .map((source) => {
        const range = source.rawRange(visible);
        return range ? normalizeScaleRange(range.min, range.max) : null;
      })
      .filter((range): range is ScaleRange => range !== null);

    this.base = this.mode === "percent" || this.mode === "indexed100"
      ? this._resolveBase(eligible, visible)
      : null;

    if (!ranges.length) {
      this._setProjectedFromRaw({ min: 0, max: 1 }, "height", this.margins.top, this.margins.bottom);
      return;
    }
    const raw = ranges.reduce(
      (acc, range) => ({ min: Math.min(acc.min, range.min), max: Math.max(acc.max, range.max) }),
      { min: Infinity, max: -Infinity },
    );
    this._setProjectedFromRaw(raw, "height", this.margins.top, this.margins.bottom);
  }

  private _recalculateOverlay(visible: VisibleRange): void {
    const ranges = this._eligibleSources()
      .map((source) => source.rawRange(visible))
      .filter((range): range is ScaleRange => range !== null);
    let max = 0;
    for (const range of ranges) {
      if (Number.isFinite(range.max)) max = Math.max(max, range.max);
      if (Number.isFinite(range.min)) max = Math.max(max, range.min);
    }
    this.base = null;
    this.autoScale = true;
    this.manualRange = null;
    this._setProjectedFromRaw({ min: 0, max: Math.max(max, 1) }, "range", 0, 0);
  }

  private _eligibleSources(): ScaleSource[] {
    const eligible = this.sources.filter((source) => source.visible && source.domain === this.domain);
    if (!this.scaleSeriesOnly) return eligible;
    return eligible.filter((source) => source.id === this.mainSourceId);
  }

  private _resolveBase(sources: readonly ScaleSource[], visible: VisibleRange): number | null {
    const ordered = this.mainSourceId
      ? [...sources].sort((a, b) => (a.id === this.mainSourceId ? -1 : b.id === this.mainSourceId ? 1 : 0))
      : sources;
    for (const source of ordered) {
      const value = source.firstVisibleValue(visible);
      if (isValidBaseValue(value)) return value;
    }
    return null;
  }

  project(price: number): number {
    const logical = priceToLogical(price, this.mode, this.base, logFormulaForBase(this.base));
    return logical === null ? price : logical;
  }

  unproject(value: number): number {
    const price = logicalToPrice(value, this.mode, this.base, logFormulaForBase(this.base));
    return price === null ? value : price;
  }

  toY(price: number): number {
    const value = this.project(price);
    const span = this.max - this.min;
    const t = span === 0 ? 0.5 : (value - this.min) / span;
    const y = this.invert
      ? this.top + t * this.height
      : this.top + (1 - t) * this.height;
    return Number.isFinite(y) ? y : this.top;
  }

  fromY(y: number): number {
    const t = this.invert
      ? (y - this.top) / this.height
      : 1 - (y - this.top) / this.height;
    return this.unproject(this.min + t * (this.max - this.min));
  }

  priceSpan(): number {
    const span = Math.abs(this.unproject(this.max) - this.unproject(this.min));
    return Number.isFinite(span) && span > 0 ? span : 1;
  }

  label(value: number): string {
    if (this.format === "volume") return formatCompact(this.unproject(value));
    if (this.format === "percent" || this.mode === "percent") {
      return formatPercent(value, 2);
    }
    if (this.format === "number") {
      return formatPrice(value, Math.max(1, Math.abs(this.max - this.min)));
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

  toState(): PriceScaleSnapshot {
    return {
      id: this.id,
      side: this.side,
      mode: this.mode,
      format: this.format,
      domain: this.domain,
      axisVisible: this.axisVisible,
      ...(this.overlay ? { overlay: normalizedOverlay(this.overlay) } : {}),
      mainSourceId: this.mainSourceId,
      alignLabels: this.alignLabels,
      autoScale: this.autoScale,
      lockScale: this.lockScale,
      scaleSeriesOnly: this.scaleSeriesOnly,
      invert: this.invert,
      margins: { ...this.margins },
      manualRange: copyRange(this.manualRange),
    };
  }

  static fromState(
    state: PriceScaleSnapshot,
    sources: readonly ScaleSource[] = [],
  ): PriceScale {
    const scale = new PriceScale({
      ...state,
      manualRange: copyRange(state.manualRange),
      ...(state.overlay ? { overlay: normalizedOverlay(state.overlay) } : {}),
      margins: { ...state.margins },
    });
    for (const source of sources) scale.attach(source);
    if (scale.mainSourceId && !scale.sources.some((source) => source.id === scale.mainSourceId)) {
      scale.mainSourceId = scale.sources[0]?.id ?? null;
    }
    return scale;
  }
}

/**
 * Horizontal scale. Index space is fractional and measured in bars.
 * x(i) = plotLeft + (i - firstBar + 0.5) * barSpacing
 * so x(i) is the centre of bar i.
 */
export const MIN_BAR_SPACING = 0.5;

/** reference platform max spacing: at least two bars visible unless low-density mode. */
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
    // Pin the nearest bar center under the cursor, matching reference platform. A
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
