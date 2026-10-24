/**
 * Stage-A chart sources. Each source wraps an existing painter; the registry
 * owns clear/skip/paint order. Data-space items and their projections are
 * cached independently so viewport/DPR changes do not rebuild source data.
 */

import type { ChartPoint } from "../core/types.js";
import { createDrawingSources } from "../core/drawing-source.js";
import { effectiveDrawingStyle } from "../core/drawings.js";
import type { RenderState } from "./renderer.js";
import {
  drawComparePhase,
  drawDrawings,
  drawGridPhase,
  drawOverlayPhase,
  drawSeriesPhase,
} from "./renderer.js";
import {
  drawStudyBackgrounds,
  drawStudyBands,
  drawStudyEvaluations,
} from "./study-renderer.js";
import { hitTestStudyPlot } from "./study-hit-test.js";
import { KeyedCache, itemCacheKey, projectionCacheKey } from "./render-cache.js";
import type {
  PaneRenderer,
  PaneView,
  RenderHit,
  RenderItem,
  RenderScope,
  RenderSource,
  RenderSourceKind,
  SourceInvalidation,
} from "./render-source.js";

export interface ProjectedItem {
  readonly item: RenderItem;
  readonly x: number;
  readonly y: number;
}

export interface ChartSourceOptions {
  readonly id: string;
  readonly kind: RenderSourceKind;
  readonly targetId: string;
  readonly zOrder: number;
  readonly paneId?: string;
  readonly scaleId?: string | null;
  readonly viewportFree?: boolean;
  readonly items?: (state: RenderState) => readonly RenderItem[];
  readonly project?: (item: RenderItem, state: RenderState) => ProjectedItem;
  readonly paint: (ctx: CanvasRenderingContext2D, state: RenderState, scope: RenderScope) => void;
  readonly hitTest?: (
    point: ChartPoint,
    state: RenderState,
    source: ChartSource,
    scope: RenderScope,
  ) => RenderHit | null;
}

export class ChartSource implements RenderSource {
  readonly id: string;
  readonly kind: RenderSourceKind;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly zOrder: number;
  readonly revisions = { data: 0, style: 0, theme: 0, chartType: 0 };
  readonly sourceId: string;
  readonly itemsCache = new KeyedCache<readonly RenderItem[]>();
  readonly projectionCache = new KeyedCache<readonly ProjectedItem[]>();
  private readonly _viewportFree: boolean;
  private readonly _items: ((state: RenderState) => readonly RenderItem[]) | undefined;
  private readonly _project: ((item: RenderItem, state: RenderState) => ProjectedItem) | undefined;
  private readonly _paint: ChartSourceOptions["paint"];
  private readonly _hitTest: ChartSourceOptions["hitTest"];
  private readonly _view: PaneView;

  constructor(options: ChartSourceOptions) {
    this.id = options.id;
    this.sourceId = options.id;
    this.kind = options.kind;
    this.paneId = options.paneId ?? "main";
    this.scaleId = options.scaleId ?? null;
    this.zOrder = options.zOrder;
    this._viewportFree = options.viewportFree ?? true;
    this._items = options.items;
    this._project = options.project;
    this._paint = options.paint;
    this._hitTest = options.hitTest;
    this._view = {
      id: `${options.id}:view`,
      targetId: options.targetId,
      update: (event) => this.invalidate(event),
      renderer: (scope) => this.renderer(scope),
    };
  }

  get revision(): number {
    return Math.max(
      this.revisions.data,
      this.revisions.style,
      this.revisions.theme,
      this.revisions.chartType,
    );
  }

  invalidate(event: SourceInvalidation): void {
    if (event.kind === "data") this.revisions.data += 1;
    if (event.kind === "style" || event.kind === "layout") this.revisions.style += 1;
    if (event.kind === "none" || event.kind === "hover") return;
    if (event.kind === "viewport" || event.kind === "scale") {
      this.projectionCache.clear();
      return;
    }
    this.itemsCache.clear();
    this.projectionCache.clear();
  }

  views(): readonly PaneView[] {
    return [this._view];
  }

  itemsFor(scope: RenderScope): readonly RenderItem[] {
    const state = stateOf(scope);
    if (!state || !this._items) return [];
    const key = itemCacheKey({
      sourceId: this.id,
      revisions: {
        data: scope.revisions.data + this.revisions.data,
        style: scope.revisions.style + this.revisions.style,
        theme: scope.revisions.theme + this.revisions.theme,
        chartType: scope.revisions.chartType + this.revisions.chartType,
      },
      viewportFree: this._viewportFree,
      viewport: scope.viewport,
    });
    return this.itemsCache.get(key, () => this._items!(state));
  }

  projection(scope: RenderScope): readonly ProjectedItem[] {
    const state = stateOf(scope);
    if (!state || !this._project) return [];
    const items = this.itemsFor(scope);
    const key = projectionCacheKey({
      itemKey: this.itemsCache.key ?? "empty",
      viewport: scope.viewport,
      scales: scope.scales,
      layoutRevision: scope.layoutRevision,
      hpr: scope.hpr,
      vpr: scope.vpr,
    });
    return this.projectionCache.get(key, () =>
      items
        .filter((item) => item.index == null || (item.index >= scope.viewport.from && item.index <= scope.viewport.to))
        .map((item) => this._project!(item, state)),
    );
  }

  renderer(scope: RenderScope): PaneRenderer | null {
    const state = stateOf(scope);
    if (!state) return null;
    return {
      items: () => this.itemsFor(scope),
      paint: (ctx) => {
        this.itemsFor(scope);
        this._paint(ctx, state, scope);
      },
      ...(this._hitTest
        ? { hitTest: (point: ChartPoint) => this._hitTest!(point, state, this, scope) }
        : {}),
    };
  }
}

function stateOf(scope: RenderScope): RenderState | null {
  const state = scope.chartState;
  return state && typeof state === "object" ? (state as RenderState) : null;
}

function item(id: string, index: number | null, time: number | null, value: number | null, kind: string): RenderItem {
  return { id, index, time, value, kind };
}

function seriesHit(
  point: ChartPoint,
  state: RenderState,
  source: ChartSource,
  scope: RenderScope,
  tolerance = 8,
): RenderHit | null {  const index = Math.round(state.timeScale.indexForX(point.x));
  const item = source.itemsFor(scope).find((entry) => entry.index === index);
  if (!item || item.value == null || item.index == null) return null;
  const y = state.priceScale.toY(item.value);
  if (Math.abs(point.y - y) > Math.max(tolerance, state.timeScale.barSpacing) ||
      Math.abs(point.x - state.timeScale.xForIndex(item.index)) > Math.max(tolerance, state.timeScale.barSpacing / 2)) {
    return null;
  }
  return {
    targetId: "",
    sourceId: source.id,
    itemId: item.id,
    zOrder: source.zOrder,
    priority: 10,
    distance: Math.hypot(point.x - state.timeScale.xForIndex(item.index), point.y - y),
  };
}

function studyHit(point: ChartPoint, state: RenderState, source: ChartSource): RenderHit | null {
  const hit = hitTestStudyPlot(state, point);
  return hit
    ? {
        targetId: "",
        sourceId: source.id,
        itemId: `${hit.studyId}:${hit.plotId}`,
        zOrder: source.zOrder,
        priority: 20,
        distance: 0,
      }
    : null;
}

function drawingHit(point: ChartPoint, state: RenderState, source: ChartSource): RenderHit | null {
  const projection = {
    paneId: "main",
    pane: {
      left: state.layout.plotLeft ?? 0,
      top: state.layout.main.top,
      right: state.layout.plotRight,
      bottom: state.layout.main.bottom,
    },
    timeScale: state.timeScale,
    priceScale: state.priceScale,
    indexForTime: (time: number) => state.series.displayIndexForTime(time),
  };
  const sources = createDrawingSources(state.drawings);
  for (let index = sources.length - 1; index >= 0; index -= 1) {
    const entry = sources[index];
    if (!entry) continue;
    const drawing = entry.drawing;
    if (drawing.hidden) continue;
    if (entry.hitTest(projection, point, { lineWidth: effectiveDrawingStyle(drawing).width })) {
      return {
        targetId: "",
        sourceId: source.id,
        itemId: drawing.id,
        zOrder: entry.zOrder,
        priority: 20,
        distance: 0,
      };
    }
  }
  return null;
}

const SERIES_ITEMS = (state: RenderState): readonly RenderItem[] =>
  state.bars.map((bar, index) => item(`bar:${index}`, index, bar.t, bar.c, "bar"));

const SERIES_PROJECT = (entry: RenderItem, state: RenderState): ProjectedItem => ({
  item: entry,
  x: entry.index == null ? 0 : state.timeScale.xForIndex(entry.index),
  y: entry.value == null ? 0 : state.priceScale.toY(entry.value),
});

const STUDY_ITEMS = (state: RenderState): readonly RenderItem[] =>
  state.studyEvaluations.flatMap((evaluation) =>
    evaluation.definition.plots.map((plot) =>
      item(`${evaluation.instance.id}:${plot.id}`, null, null, null, "study"),
    ),
  );

const DRAWING_ITEMS = (state: RenderState): readonly RenderItem[] =>
  createDrawingSources(state.drawings).map((entry) =>
    item(entry.id, null, entry.drawing.points[0]?.t ?? null, entry.drawing.points[0]?.price ?? null, entry.drawing.type),
  );

export interface ChartSourceRegistration {
  readonly source: ChartSource;
  readonly targetId: string;
  readonly view: PaneView;
}

export function createComparePaneSource(paneId: string, targetId: string): ChartSourceRegistration {
  if (paneId === "main") throw new Error("main compare source is part of the stage-A set");
  const source = new ChartSource({
    id: `compare:${paneId}`,
    kind: "series",
    targetId,
    paneId,
    zOrder: 1,
    paint: (ctx, state) => drawComparePhase(ctx, state, paneId),
  });
  const view = source.views()[0];
  if (!view) throw new Error(`Compare source for ${paneId} has no view`);
  return { source, targetId, view };
}

export function createChartSources(): readonly ChartSourceRegistration[] {
  const registrations: ChartSourceRegistration[] = [];
  const add = (source: ChartSource): void => {
    const view = source.views()[0];
    if (view) registrations.push({ source, targetId: (view as PaneView).targetId, view });
  };

  add(new ChartSource({
    id: "grid", kind: "grid", targetId: "axis:main:right:base", zOrder: -900,
    paint: (ctx, state) => drawGridPhase(ctx, state, "grid"),
  }));
  add(new ChartSource({
    id: "axis", kind: "axis", targetId: "axis:main:right:base", zOrder: -890,
    paint: (ctx, state) => drawGridPhase(ctx, state, "axes"),
  }));
  add(new ChartSource({
    id: "study-background", kind: "study", targetId: "pane:main:base", zOrder: -800,
    paint: (ctx, state) => drawStudyBackgrounds(ctx, state),
  }));
  add(new ChartSource({
    id: "study-band", kind: "study", targetId: "pane:main:base", zOrder: -700,
    paint: (ctx, state) => drawStudyBands(ctx, state),
  }));
  add(new ChartSource({
    id: "series", kind: "series", targetId: "pane:main:base", zOrder: 0,
    items: SERIES_ITEMS, project: SERIES_PROJECT,
    paint: (ctx, state) => drawSeriesPhase(ctx, state),
    hitTest: (point, state, source, scope) => seriesHit(point, state, source, scope),
  }));
  add(new ChartSource({
    id: "compare", kind: "series", targetId: "pane:main:base", zOrder: 1,
    paint: (ctx, state) => drawComparePhase(ctx, state),
  }));
  add(new ChartSource({
    id: "study-plots", kind: "study", targetId: "pane:main:base", zOrder: 10,
    viewportFree: false, items: STUDY_ITEMS,
    paint: (ctx, state) => drawStudyEvaluations(ctx, state),
    hitTest: (point, state, source) => studyHit(point, state, source),
  }));
  add(new ChartSource({
    id: "drawings", kind: "drawing", targetId: "pane:main:drawings", zOrder: 100,
    items: DRAWING_ITEMS,
    paint: (ctx, state) => drawDrawings(ctx, state),
    hitTest: (point, state, source) => drawingHit(point, state, source),
  }));
  add(new ChartSource({
    id: "price-lines", kind: "price-line", targetId: "pane:main:top", zOrder: 200,
    paint: (ctx, state) => drawOverlayPhase(ctx, state, "price"),
  }));
  add(new ChartSource({
    id: "crosshair", kind: "crosshair", targetId: "pane:main:top", zOrder: 1100,
    paint: (ctx, state) => drawOverlayPhase(ctx, state, "crosshair"),
  }));
  return registrations;
}
