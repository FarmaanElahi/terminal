import type { PriceScale } from "../../scale.js";
import type { Bar, ChartLayout, ChartPoint, ChartTheme, PaneRect, VisibleRange } from "../../types.js";
import type { PreparedSeries } from "../../chart-types.js";
import type { StudyBarColorOverride } from "../../study-types.js";
import type {
  PaneRenderer,
  PaneView,
  RenderHit,
  RenderItem,
  RenderRevisions,
  RenderScope,
  RenderSource,
  SourceInvalidation,
} from "../../../render/render-source.js";
import { paintStudyRenderScene } from "./canvas.js";
import type { StudyRenderLayer, StudyRenderScene } from "./renderer.js";
import type {
  BackgroundOutput,
  BandOutput,
  BarColorOutput,
  CandleSeriesOutput,
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingLinefill,
  DrawingPolyline,
  DrawingTable,
  FillOutput,
  MarkerOutput,
  PriceLineOutput,
  ProfileOutput,
  StudyBar,
  TradeOutput,
  ValueSeriesOutput,
} from "../types.js";
import { createStudyTimeline } from "./timeline.js";
import {
  studyFontFamily,
  studyLabelFontSize,
  studyLabelPresetFontSize,
  studyLabelTextMetrics,
  studyTableLayout,
} from "../../../render/study-text.js";

interface StudyModelChartState {
  layout: ChartLayout;
  theme: ChartTheme;
  timeScale: { xForIndex(index: number): number; barSpacing: number };
  visible: VisibleRange;
  bars: readonly Bar[];
  priceScale: PriceScale;
  paneScales?: ReadonlyMap<string, PriceScale>;
}

export interface StudyModelSourceOptions {
  /** Logical target pane for registration, normally the chart's base pane. */
  paneId: string;
  /** Registry target id. Defaults to `pane:<paneId>:base`. */
  targetId?: string;
  scaleId?: string | null;
  pricePaneId?: string;
  priceScaleId?: string | null;
  zOrder?: number;
  paneForPane?: (paneId: string, state: StudyModelChartState) => PaneRect | null;
  scaleForPane?: (paneId: string, state: StudyModelChartState) => PriceScale | null;
  scaleForLayer?: (layer: StudyRenderLayer, state: StudyModelChartState) => PriceScale | null;
  primaryBars?: (state: StudyModelChartState) => readonly Bar[];
  /** Optional host presentation mapping before the existing scale projection. */
  valueForLayer?: (layer: StudyRenderLayer, value: number, visible: VisibleRange) => number | null;
  applyBarColors?: (layer: StudyRenderLayer) => void;
  onPaint?: (scope: RenderScope) => void;
}

/**
 * A registry-compatible source for a model-study scene.
 *
 * The host remains responsible for target registration, invalidation, and
 * calling `chart.invalidate(...)` after `setScene`.
 */
export class StudyModelRenderSource implements RenderSource {
  readonly id: string;
  readonly kind = "study" as const;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly zOrder: number;
  private readonly _revisions = {
    data: 0,
    style: 0,
    theme: 0,
    chartType: 0,
  };
  readonly revisions: RenderRevisions = this._revisions;

  private scene: StudyRenderScene;
  private readonly targetId: string;
  private readonly options: StudyModelSourceOptions;
  private role: "main" | "backdrop" = "main";
  private backdrop: StudyModelRenderSource | null = null;
  private timelineSource: readonly Bar[] | null = null;
  private timelineCache: ReturnType<typeof createStudyTimeline> | null = null;
  private barSource: readonly Bar[] | null = null;
  private barCache: readonly StudyBar[] | null = null;
  private primaryBarsProvider: (() => readonly Bar[]) | null = null;
  private primaryBarsRevisionProvider: (() => number | string) | null = null;
  private cacheRevision: number | string | null = null;

  constructor(id: string, scene: StudyRenderScene, options: StudyModelSourceOptions) {
    this.id = id;
    this.scene = scene;
    this.options = options;
    this.paneId = options.paneId;
    this.scaleId = options.scaleId ?? null;
    this.zOrder = options.zOrder ?? 100;
    this.targetId = options.targetId ?? `pane:${options.paneId}:base`;
  }

  get revision(): number {
    return Math.max(
      this._revisions.data,
      this._revisions.style,
      this._revisions.theme,
      this._revisions.chartType,
    );
  }

  setScene(scene: StudyRenderScene): void {
    this.scene = scene;
    this._revisions.data += 1;
    this._revisions.style += 1;
    this.backdrop?.setScene(scene);
  }

  createPriceBackdrop(id: string): StudyModelRenderSource | null {
    if (this.role === "backdrop") return null;
    if (this.backdrop !== null) return this.backdrop;
    const { onPaint: _onPaint, primaryBars: _primaryBars, ...options } = this.options;
    void _onPaint;
    void _primaryBars;
    const backdrop = new StudyModelRenderSource(id, this.scene, {
      ...options,
      zOrder: -1_000_000_000_000 - this.zOrder,
    });
    backdrop.role = "backdrop";
    this.backdrop = backdrop;
    return backdrop;
  }

  private paintScene(): StudyRenderScene {
    if (this.role === "main" && this.backdrop === null) return this.scene;
    if (this.role === "main" && !this.scene.layers.some(isPriceStructural)) return this.scene;
    return {
      ...this.scene,
      layers: this.scene.layers.filter((layer) =>
        this.role === "backdrop" ? isPriceStructural(layer) : !isPriceStructural(layer),
      ),
    };
  }

  barColors(): readonly BarColorOutput[] {
    return this.scene.layers
      .filter((layer) => layer.family === "barColor")
      .map((layer) => layer.element as BarColorOutput);
  }

  setPrimaryBarsProvider(
    provider: (() => readonly Bar[]) | null,
    revisionProvider: (() => number | string) | null = null,
  ): void {
    this.primaryBarsProvider = provider;
    this.primaryBarsRevisionProvider = revisionProvider;
    this.timelineSource = null;
    this.timelineCache = null;
    this.barSource = null;
    this.barCache = null;
    this.cacheRevision = null;
  }

  release(): void {
    this.backdrop?.release();
    this.backdrop = null;
    this.setPrimaryBarsProvider(null);
  }

  barColorOverrides(
    series: PreparedSeries,
    visible: VisibleRange,
  ): ReadonlyMap<number, StudyBarColorOverride> {
    const result = new Map<number, StudyBarColorOverride>();
    for (const layer of this.barColors()) {
      for (const point of layer.points) {
        const index = series.displayIndexForTime(point.time);
        if (index < visible.from || index > visible.to) continue;
        if (series.timeAt(index) !== point.time) continue;
        const existing = result.get(index) ?? {};
        const body = point.bodyColor ?? point.color;
        result.set(index, {
          ...existing,
          ...(body !== undefined ? { bodyColor: body } : {}),
          ...(point.wickColor !== undefined ? { wickColor: point.wickColor } : {}),
          ...(point.borderColor !== undefined ? { borderColor: point.borderColor } : {}),
        });
      }
    }
    return result;
  }

  invalidate(event: SourceInvalidation): void {
    switch (event.kind) {
      case "data":
        this._revisions.data += 1;
        this._revisions.style += 1;
        break;
      case "style":
        this._revisions.style += 1;
        if (event.scope === "theme") this._revisions.theme += 1;
        if (event.scope === "chartType") this._revisions.chartType += 1;
        break;
      case "viewport":
        this._revisions.data += 1;
        break;
      case "scale":
        this._revisions.data += 1;
        break;
      case "layout":
        this._revisions.style += 1;
        break;
      default:
        break;
    }
  }

  views(): readonly PaneView[] {
    return [{
      id: `${this.id}:base`,
      targetId: this.targetId,
      update: () => {},
      renderer: (scope) => this.renderer(scope),
    }];
  }

  hitTest(point: ChartPoint, scope: RenderScope): RenderHit | null {
    const chart = scope.chartState as StudyModelChartState | undefined;
    if (chart === undefined) return null;
    const primaryBars = this.primaryBarsProvider?.()
      ?? this.options.primaryBars?.(chart)
      ?? chart.bars;
    const timeline = createStudyTimeline(primaryBars.map((bar) => bar.t));
    const paneFor = (paneId: string): PaneRect | null =>
      this.options.paneForPane?.(paneId, chart)
        ?? defaultPaneFor(paneId, chart, this.scene, this.options);
    const scaleFor = (layer: StudyRenderLayer): PriceScale | null =>
      this.resolveScale(layer, chart, chart.visible);
    const layers = this.paintScene().layers;
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      const layer = layers[index];
      if (layer === undefined || !layer.visible) continue;
      if (layer.family === "value") {
        if (hitValue(layer as StudyRenderLayer & { element: ValueSeriesOutput }, point, this.scene, chart, timeline, paneFor, scaleFor)) {
          return {
            targetId: scope.target?.id ?? this.targetId,
            sourceId: this.id,
            itemId: layer.id,
            zOrder: this.zOrder,
            priority: 0,
            distance: 0,
            cursor: "pointer",
          };
        }
        continue;
      }
      if (layer.family === "background" || layer.family === "fill") {
        if (hitSpecial(layer, point, this.scene, chart, timeline, primaryBars, paneFor, scaleFor)) {
          return {
            targetId: scope.target?.id ?? this.targetId,
            sourceId: this.id,
            itemId: layer.id,
            zOrder: this.zOrder,
            priority: 0,
            distance: 0,
            cursor: "pointer",
          };
        }
        continue;
      }
      const pane = paneFor(layer.paneId);
      if (pane === null) continue;
      if (point.y < pane.top || point.y > pane.bottom) continue;
      const bounds = layerBounds(
        layer,
        this.scene,
        chart,
        timeline,
        primaryBars,
        paneFor,
        scaleFor,
      );
      if (bounds === null) continue;
      if (
        point.x >= bounds.left - 4 &&
        point.x <= bounds.right + 4 &&
        point.y >= bounds.top - 4 &&
        point.y <= bounds.bottom + 4
      ) {
        return {
          targetId: scope.target?.id ?? this.targetId,
          sourceId: this.id,
          itemId: layer.id,
          zOrder: this.zOrder,
          priority: 0,
          distance: 0,
          cursor: "pointer",
        };
      }
    }
    return null;
  }

  paint(ctx: CanvasRenderingContext2D, scope: RenderScope): void {
    this.renderer(scope).paint(ctx, scope);
  }

  items(): readonly RenderItem[] {
    return this.paintScene().layers.map((layer) => ({
      id: layer.id,
      index: null,
      time: null,
      value: null,
      kind: layer.family,
      zHint: layer.zOrder,
    }));
  }

  private resolveScale(
    layer: StudyRenderLayer,
    chart: StudyModelChartState,
    visible: VisibleRange,
  ): PriceScale | null {
    const scale = this.options.scaleForLayer?.(layer, chart)
      ?? this.options.scaleForPane?.(layer.paneId, chart)
      ?? defaultScaleForLayer(layer, chart, this.scene, this.options);
    if (scale === null || this.options.valueForLayer === undefined) return scale;
    const projected = Object.create(scale) as PriceScale;
    const mapped = (value: number): number => {
      const next = this.options.valueForLayer?.(layer, value, visible);
      return next === null || next === undefined || !Number.isFinite(next) ? Number.NaN : next;
    };
    projected.toY = (value: number) => scale.toY(mapped(value));
    projected.project = (value: number) => scale.project(mapped(value));
    projected.label = (value: number) => scale.label(mapped(value));
    return projected;
  }

  private renderer(scope: RenderScope): PaneRenderer {
    return {
      items: () => this.items(),
      hitTest: (point, scope) => this.hitTest(point, scope),
      paint: (ctx) => {
        const chart = scope.chartState as StudyModelChartState | undefined;
        if (chart === undefined) return;
        const primaryBars = this.primaryBarsProvider?.()
          ?? this.options.primaryBars?.(chart)
          ?? chart.bars;
        const revision = this.primaryBarsRevisionProvider?.() ?? null;
        if (
          this.timelineSource !== primaryBars ||
          this.cacheRevision !== revision
        ) {
          this.timelineSource = primaryBars;
          this.cacheRevision = revision;
          this.timelineCache = createStudyTimeline(primaryBars.map((bar) => bar.t));
          this.barSource = primaryBars;
          this.barCache = primaryBars.map((bar) => ({
            time: bar.t,
            open: bar.o,
            high: bar.h,
            low: bar.l,
            close: bar.c,
            volume: bar.v,
          }));
        }
        const timeline = this.timelineCache ?? createStudyTimeline([]);
        const bars = this.barCache ?? [];
        paintStudyRenderScene({
          ctx,
          scene: this.paintScene(),
          layout: chart.layout,
          theme: chart.theme,
          timeline,
          visible: chart.visible,
          timeScale: chart.timeScale,
          paneForPane: (paneId) => this.options.paneForPane?.(paneId, chart)
            ?? defaultPaneFor(paneId, chart, this.scene, this.options),
          scaleForPane: (paneId) => this.options.scaleForPane?.(paneId, chart)
            ?? defaultScaleFor(paneId, chart, this.scene, this.options),
          scaleForLayer: (layer) => this.resolveScale(layer, chart, chart.visible),
          bars,
          applyBarColors: this.options.applyBarColors,
        });
        this.options.onPaint?.(scope);
      },
    };
  }
}

function hitValue(
  layer: StudyRenderLayer & { element: ValueSeriesOutput },
  point: ChartPoint,
  scene: StudyRenderScene,
  chart: StudyModelChartState,
  timeline: ReturnType<typeof createStudyTimeline>,
  paneFor: (paneId: string) => PaneRect | null,
  scaleFor: (layer: StudyRenderLayer) => PriceScale | null,
): boolean {
  const pane = paneFor(layer.paneId);
  const scale = scaleFor(layer);
  if (pane === null || scale === null) return false;
  if (point.y < pane.top || point.y > pane.bottom) return false;
  const xFor = (time: number): number | null => {
    const index = timeline.indexAt(time);
    if (index !== null) return chart.timeScale.xForIndex(index);
    const last = timeline.barTimes[timeline.barTimes.length - 1];
    if (last !== undefined && time > last) {
      return chart.timeScale.xForIndex(timeline.barTimes.length + (time - last) / scene.barSpace.intervalMs - 1);
    }
    return null;
  };
  const series = layer.element;
  const baseline = series.baseline ?? 0;
  const isColumns = series.render === "histogram" || series.render === "columns";
  const isGlyph = series.render === "circles" || series.render === "cross";
  const points = series.points;
  for (let index = 0; index < points.length; index += 1) {
    const point0 = points[index];
    if (point0 === undefined || point0.value === null || point0.paint === false) continue;
    const x0 = xFor(point0.time);
    if (x0 === null) continue;
    const y0 = scale.toY(point0.value);
    if (isColumns) {
      const half = chart.timeScale.barSpacing / 2;
      const base = scale.toY(baseline);
      if (Math.abs(point.x - x0) <= half && point.y >= Math.min(y0, base) - 2 && point.y <= Math.max(y0, base) + 2) return true;
      continue;
    }
    if (isGlyph) {
      const radius = Math.max(2, series.style.pointSize ?? 4);
      if (Math.hypot(point.x - x0, point.y - y0) <= radius + 2) return true;
      continue;
    }
    const point1 = points[index + 1];
    if (point1 === undefined || point1.value === null || point1.paint === false) continue;
    const x1 = xFor(point1.time);
    if (x1 === null) continue;
    const y1 = scale.toY(point1.value);
    const tolerance = Math.max(4, series.style.width / 2 + 2);
    if (
      series.render === "step" ||
      series.render === "stepBreaks" ||
      series.render === "stepDiamonds"
    ) {
      if (point.x >= Math.min(x0, x1) && point.x <= Math.max(x0, x1) && Math.abs(point.y - y0) <= tolerance) return true;
      if (Math.abs(point.x - x1) <= tolerance && point.y >= Math.min(y0, y1) && point.y <= Math.max(y0, y1)) return true;
      continue;
    }
    if (point.x < Math.min(x0, x1) || point.x > Math.max(x0, x1)) continue;
    const t = x1 === x0 ? 0 : (point.x - x0) / (x1 - x0);
    const y = y0 + (y1 - y0) * t;
    if (Math.abs(point.y - y) <= tolerance) return true;
  }
  return false;
}

function hitSpecial(
  layer: StudyRenderLayer,
  point: ChartPoint,
  scene: StudyRenderScene,
  chart: StudyModelChartState,
  timeline: ReturnType<typeof createStudyTimeline>,
  primaryBars: readonly Bar[],
  paneFor: (paneId: string) => PaneRect | null,
  scaleFor: (layer: StudyRenderLayer) => PriceScale | null,
): boolean {
  const pane = paneFor(layer.paneId);
  if (pane === null) return false;
  const needsScale = layer.family !== "background" && layer.family !== "table" && layer.family !== "barColor";
  const scale = needsScale ? scaleFor(layer) : null;
  if (needsScale && scale === null) return false;
  if (point.y < pane.top || point.y > pane.bottom) return false;
  const xFor = (time: number): number | null => {
    const index = timeline.indexAt(time);
    if (index !== null) return chart.timeScale.xForIndex(index);
    const last = timeline.barTimes[timeline.barTimes.length - 1];
    if (last !== undefined && time > last) {
      return chart.timeScale.xForIndex(timeline.barTimes.length + (time - last) / scene.barSpace.intervalMs - 1);
    }
    return null;
  };
  if (layer.family === "background") {
    const background = layer.element as BackgroundOutput;
    const half = chart.timeScale.barSpacing / 2;
    for (const run of background.runs) {
      const x1 = xFor(run.from);
      const x2 = xFor(run.to);
      if (x1 === null || x2 === null) continue;
      if (point.x >= x1 - half && point.x <= x2 - half) return true;
    }
    return false;
  }
  if (scale === null) return false;
  const fill = layer.element as FillOutput;
  const seriesMap = new Map<string, ValueSeriesOutput | CandleSeriesOutput>();
  const lineMap = new Map<string, number>();
  for (const candidate of scene.layers) {
    if (candidate.family === "value" || candidate.family === "candle") {
      seriesMap.set(candidate.id, candidate.element as ValueSeriesOutput | CandleSeriesOutput);
    } else if (candidate.family === "priceLine") {
      lineMap.set(candidate.id, (candidate.element as PriceLineOutput).price);
    }
  }
  const valueAt = (anchor: FillOutput["from"], time: number): number | null => {
    if (anchor.kind === "price") return anchor.price;
    if (anchor.kind === "priceLine") return lineMap.get(anchor.priceLineId) ?? null;
    const series = seriesMap.get(anchor.seriesId);
    if (series === undefined) return null;
    if (series.family === "value") return series.points.find((entry) => entry.time === time)?.value ?? null;
    return series.points.find((entry) => entry.time === time)?.close ?? null;
  };
  const styleByTime = new Map((fill.points ?? []).map((entry) => [entry.time, entry]));
  const times = new Set<number>((fill.points ?? []).map((entry) => entry.time));
  for (const anchor of [fill.from, fill.to]) {
    if (anchor.kind !== "series") continue;
    const series = seriesMap.get(anchor.seriesId);
    if (series === undefined) continue;
    for (const entry of series.points) times.add(entry.time);
  }
  for (const bar of primaryBars) times.add(bar.t);
  const ordered = [...times].sort((left, right) => left - right);
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const time = ordered[index];
    const nextTime = ordered[index + 1];
    if (time === undefined || nextTime === undefined) continue;
    const style = styleByTime.get(time);
    if (style?.paint === false) continue;
    const from = valueAt(fill.from, time);
    const to = valueAt(fill.to, time);
    const nextFrom = valueAt(fill.from, nextTime);
    const nextTo = valueAt(fill.to, nextTime);
    const x1 = xFor(time);
    const x2 = xFor(nextTime);
    if (from === null || to === null || nextFrom === null || nextTo === null || x1 === null || x2 === null) continue;
    if (point.x < Math.min(x1, x2) || point.x > Math.max(x1, x2)) continue;
    const values = [
      style?.topValue ?? from,
      style?.bottomValue ?? to,
      styleByTime.get(nextTime)?.topValue ?? nextFrom,
      styleByTime.get(nextTime)?.bottomValue ?? nextTo,
    ].map((value) => scale.toY(value));
    if (point.y >= Math.min(...values) && point.y <= Math.max(...values)) return true;
  }
  return false;
}

function isPriceStructural(layer: StudyRenderLayer): boolean {
  return layer.paneIntent === "price" && (layer.family === "background" || layer.family === "fill");
}

function layerBounds(
  layer: StudyRenderLayer,
  scene: StudyRenderScene,
  chart: StudyModelChartState,
  timeline: ReturnType<typeof createStudyTimeline>,
  primaryBars: readonly Bar[],
  paneFor: (paneId: string) => PaneRect | null,
  scaleFor: (layer: StudyRenderLayer) => PriceScale | null,
): { left: number; top: number; right: number; bottom: number } | null {
  const pane = paneFor(layer.paneId);
  if (pane === null) return null;
  const needsScale = layer.family !== "background" && layer.family !== "table" && layer.family !== "barColor";
  const scale = needsScale ? scaleFor(layer) : null;
  if (needsScale && scale === null) return null;
  const yForPrice = (price: number): number => scale?.toY(price) ?? 0;
  const xFor = (time: number): number | null => {
    const index = timeline.indexAt(time);
    if (index !== null) return chart.timeScale.xForIndex(index);
    const last = timeline.barTimes[timeline.barTimes.length - 1];
    if (last !== undefined && time > last) {
      return chart.timeScale.xForIndex(timeline.barTimes.length + (time - last) / scene.barSpace.intervalMs - 1);
    }
    return null;
  };
  const points: Array<{ x: number; y: number }> = [];
  const element = layer.element;
  if (layer.family === "value") {
    const series = element as ValueSeriesOutput;
    for (const point of series.points) {
      if (point.value === null || point.paint === false) continue;
      const x = xFor(point.time);
      if (x !== null) points.push({ x, y: yForPrice(point.value) });
    }
  } else if (layer.family === "candle") {
    const series = element as CandleSeriesOutput;
    for (const point of series.points) {
      const x = xFor(point.time);
      if (x !== null) points.push({ x, y: yForPrice(point.high) }, { x, y: yForPrice(point.low) });
    }
  } else if (layer.family === "marker") {
    const marker = element as MarkerOutput;
    for (const point of marker.points) {
      if (point.paint === false) continue;
      if ((point.shape ?? marker.style.shape) === "none" && (point.text === undefined || point.text.length === 0)) continue;
      const x = xFor(point.time);
      if (x === null) continue;
      if (point.position === "absolute" && point.price !== undefined && Number.isFinite(point.price)) {
        points.push({ x, y: yForPrice(point.price) ?? 0 });
        continue;
      }
      if (point.position === "top" || point.position === "bottom") {
        points.push({ x, y: point.position === "top" ? pane.top + 12 : pane.bottom - 12 });
        continue;
      }
      const index = timeline.indexAt(point.time);
      const bar = index === null ? undefined : primaryBars[index];
      if (bar === undefined) continue;
      if (point.position === "aboveBar") points.push({ x, y: yForPrice(bar.h) - 10 });
      else if (point.position === "belowBar") points.push({ x, y: yForPrice(bar.l) + 10 });
      else points.push({ x, y: yForPrice(bar.c) });
    }
  } else if (layer.family === "priceLine") {
    const line = element as PriceLineOutput;
    points.push({ x: chart.layout.plotLeft, y: yForPrice(line.price) }, { x: chart.layout.plotRight, y: yForPrice(line.price) });
  } else if (layer.family === "band") {
    const band = element as BandOutput;
    points.push({ x: chart.layout.plotLeft, y: yForPrice(band.upper) }, { x: chart.layout.plotRight, y: yForPrice(band.lower) });
  } else if (layer.family === "trade") {
    const trade = element as TradeOutput;
    const x = xFor(trade.time);
    if (x !== null) points.push({ x, y: yForPrice(trade.price) });
  } else if (layer.family === "profile") {
    const profile = element as ProfileOutput;
    const plotWidth = chart.layout.plotRight - chart.layout.plotLeft;
    const width = Math.max(1, plotWidth * (profile.width / 100));
    const left = profile.side === "right" ? chart.layout.plotRight - width : chart.layout.plotLeft;
    const right = profile.side === "right" ? chart.layout.plotRight : chart.layout.plotLeft + width;
    for (const bin of profile.bins) points.push({ x: left, y: yForPrice(bin.price) }, { x: right, y: yForPrice(bin.price) });
  } else if (layer.family === "drawing") {
    const drawing = element as DrawingLine | DrawingBox | DrawingLabel | DrawingPolyline | DrawingLinefill;
    if (drawing.family === "line") {
      if (drawing.invisible === true) return null;
      const x1 = drawing.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + drawing.x1) : xFor(drawing.x1);
      const x2 = drawing.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + drawing.x2) : xFor(drawing.x2);
      if (x1 !== null && x2 !== null) points.push({ x: x1, y: yForPrice(drawing.y1) }, { x: x2, y: yForPrice(drawing.y2) });
    } else if (drawing.family === "box") {
      const left = drawing.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + drawing.left) : xFor(drawing.left);
      const right = drawing.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + drawing.right) : xFor(drawing.right);
      if (left !== null && right !== null) {
        const top = yForPrice(drawing.top);
        const bottom = yForPrice(drawing.bottom);
        points.push(
          { x: Math.min(left, right), y: Math.min(top, bottom) },
          { x: Math.max(left, right), y: Math.max(top, bottom) },
        );
      }
    } else if (drawing.family === "label") {
      const x = drawing.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + drawing.x) : xFor(drawing.x);
      if (x !== null) {
        let y = yForPrice(drawing.y);
        if (drawing.yloc === "top") y = pane.top + 12;
        else if (drawing.yloc === "bottom") y = pane.bottom - 12;
        else if (drawing.yloc === "abovebar" || drawing.yloc === "belowbar") {
          const chartIndex = drawing.xloc === "bar_index"
            ? scene.barSpace.startIndex + drawing.x
            : timeline.indexAt(drawing.x);
          const bar = chartIndex === null ? undefined : primaryBars[chartIndex];
          if (bar !== undefined) y = drawing.yloc === "abovebar" ? yForPrice(bar.h) - 12 : yForPrice(bar.l) + 12;
        }
        const text = drawing.text ?? "";
        const size = studyLabelFontSize(studyLabelPresetFontSize(drawing.size), chart.timeScale.barSpacing);
        const metrics = studyLabelTextMetrics(
          text,
          size,
          studyFontFamily(drawing.fontFamily),
          (line) => line.length * 7,
          drawing.bold,
          drawing.italic,
        );
        const width = Math.max(8, metrics.textWidth + metrics.stepX * 2);
        const height = metrics.textHeight + metrics.stepY * 2;
        return { left: x - width / 2, top: y - height - 4, right: x + width / 2, bottom: y + 4 };
      }
    } else if (drawing.family === "polyline") {
      for (const point of drawing.points) {
        const x = point.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + point.x) : xFor(point.x);
        if (x !== null) points.push({ x, y: yForPrice(point.price) });
      }
    } else if (drawing.family === "linefill") {
      for (const line of [drawing.line1, drawing.line2]) {
        if (line.xloc === undefined) continue;
        const x1 = line.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + line.x1) : xFor(line.x1);
        const x2 = line.xloc === "bar_index" ? chart.timeScale.xForIndex(scene.barSpace.startIndex + line.x2) : xFor(line.x2);
        if (x1 !== null && x2 !== null) points.push({ x: x1, y: yForPrice(line.y1) }, { x: x2, y: yForPrice(line.y2) });
      }
    }
  } else if (layer.family === "table") {
    const table = element as DrawingTable;
    const width = Math.min(240, Math.max(80, (chart.layout.plotRight - chart.layout.plotLeft) * 0.4));
    const { height } = studyTableLayout(table);
    let left = chart.layout.plotLeft + 8;
    if (table.position.includes("right")) left = chart.layout.plotRight - width - 8;
    else if (table.position.includes("center")) left = chart.layout.plotLeft + (chart.layout.plotRight - chart.layout.plotLeft - width) / 2;
    let top = pane.top + 8;
    if (table.position.startsWith("middle")) top = pane.top + (pane.height - height) / 2;
    else if (table.position.startsWith("bottom")) top = pane.bottom - height - 8;
    return { left, top, right: left + width, bottom: top + height };
  } else if (layer.family === "background") {
    const background = element as BackgroundOutput;
    const half = chart.timeScale.barSpacing / 2;
    const xs = background.runs.flatMap((run) => [xFor(run.from), xFor(run.to)]).filter((x): x is number => x !== null);
    if (xs.length === 0) return null;
    return { left: Math.min(...xs) - half, top: pane.top, right: Math.max(...xs) + half, bottom: pane.bottom };
  } else if (layer.family === "fill") {
    const fill = element as FillOutput;
    const seriesMap = new Map<string, ValueSeriesOutput | CandleSeriesOutput>();
    const lineMap = new Map<string, number>();
    for (const candidate of scene.layers) {
      if (candidate.family === "value" || candidate.family === "candle") {
        seriesMap.set(candidate.id, candidate.element as ValueSeriesOutput | CandleSeriesOutput);
      } else if (candidate.family === "priceLine") {
        lineMap.set(candidate.id, (candidate.element as PriceLineOutput).price);
      }
    }
    const valueAt = (anchor: FillOutput["from"], time: number): number | null => {
      if (anchor.kind === "price") return anchor.price;
      if (anchor.kind === "priceLine") return lineMap.get(anchor.priceLineId) ?? null;
      const series = seriesMap.get(anchor.seriesId);
      if (series === undefined) return null;
      if (series.family === "value") return series.points.find((entry) => entry.time === time)?.value ?? null;
      return series.points.find((entry) => entry.time === time)?.close ?? null;
    };
    const times = new Set<number>((fill.points ?? []).map((point) => point.time));
    for (const anchor of [fill.from, fill.to]) {
      if (anchor.kind !== "series") continue;
      const series = seriesMap.get(anchor.seriesId);
      if (series === undefined) continue;
      for (const point of series.points) times.add(point.time);
    }
    for (let index = 0; index < primaryBars.length; index += 1) {
      const time = primaryBars[index]?.t;
      if (time !== undefined && time >= (timeline.barTimes[0] ?? -Infinity) && time <= (timeline.barTimes[timeline.barTimes.length - 1] ?? Infinity)) times.add(time);
    }
    for (const time of times) {
      const from = valueAt(fill.from, time);
      const to = valueAt(fill.to, time);
      const x = xFor(time);
      if (from === null || to === null || x === null) continue;
      const style = fill.points?.find((point) => point.time === time);
      const top = style?.topValue ?? from;
      const bottom = style?.bottomValue ?? to;
      points.push({ x, y: yForPrice(top) }, { x, y: yForPrice(bottom) });
    }
    if (points.length === 0) return null;
  }
  if (points.length === 0) return null;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom };
}

export function resolveStudyModelBarColorOverrides(
  sources: readonly StudyModelRenderSource[],
  series: PreparedSeries,
  visible: VisibleRange,
): ReadonlyMap<number, StudyBarColorOverride> | undefined {
  const result = new Map<number, StudyBarColorOverride>();
  const ordered = [...sources].sort(
    (left, right) => left.zOrder - right.zOrder || left.id.localeCompare(right.id),
  );
  for (const source of ordered) {
    for (const [index, override] of source.barColorOverrides(series, visible)) {
      result.set(index, { ...(result.get(index) ?? {}), ...override });
    }
  }
  return result.size > 0 ? result : undefined;
}

function defaultPaneFor(
  paneId: string,
  state: StudyModelChartState,
  scene: StudyRenderScene,
  options: StudyModelSourceOptions,
): PaneRect | null {
  if (paneId === (scene.pricePaneId ?? options.pricePaneId)) {
    const main = state.layout.main;
    const volume = Math.max(0, state.layout.volumeHeight);
    return { ...main, bottom: main.bottom - volume, height: Math.max(1, main.height - volume) };
  }
  if (paneId === "main") {
    return state.layout.main;
  }
  if (paneId === scene.paneId) {
    return state.layout.studyPanes.find((pane) => pane.id === paneId)
      ?? state.layout.panes?.find((pane) => pane.id === paneId)
      ?? null;
  }
  const pane = state.layout.panes?.find((entry) => entry.id === paneId)
    ?? state.layout.studyPanes.find((entry) => entry.id === paneId);
  return pane ? { top: pane.top, bottom: pane.bottom, height: pane.height } : null;
}

function defaultScaleFor(
  paneId: string,
  state: StudyModelChartState,
  scene: StudyRenderScene,
  options: StudyModelSourceOptions,
): PriceScale | null {
  if (paneId === (scene.pricePaneId ?? options.pricePaneId)) {
    return state.paneScales?.get(scene.priceScaleId ?? options.priceScaleId ?? "") ?? state.priceScale;
  }
  if (paneId === scene.paneId) {
    return state.paneScales?.get(scene.scaleId ?? options.scaleId ?? "")
      ?? state.paneScales?.get("scale-main-price")
      ?? null;
  }
  return state.paneScales?.get(scene.scaleId ?? options.scaleId ?? "") ?? null;
}

function defaultScaleForLayer(
  layer: StudyRenderLayer,
  state: StudyModelChartState,
  scene: StudyRenderScene,
  options: StudyModelSourceOptions,
): PriceScale | null {
  if (layer.paneIntent === "price") {
    return state.paneScales?.get(layer.scaleId ?? scene.priceScaleId ?? options.priceScaleId ?? "")
      ?? state.priceScale;
  }
  return state.paneScales?.get(layer.scaleId ?? scene.scaleId ?? options.scaleId ?? "")
    ?? state.paneScales?.get("scale-main-price")
    ?? null;
}
