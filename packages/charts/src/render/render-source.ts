/**
 * Target-aware render-source contracts and the stage-A pane-view registry.
 *
 * Stage A intentionally maps logical targets onto the existing four canvases:
 *   pane base -> data, pane drawings -> drawings, pane top -> overlay,
 *   axis base -> grid, axis top -> overlay.
 * The registry owns clearing; sources and renderers never clear a shared layer.
 */

import type { ChartPoint, PaneRect } from "../core/types.js";
import { InvalidationLevel } from "./invalidation.js";
import type { InvalidationMask, InvalidationEvent, PaneInvalidation } from "./invalidation.js";

export type RenderSourceKind =
  | "grid"
  | "watermark"
  | "series"
  | "study"
  | "drawing"
  | "alert"
  | "price-line"
  | "crosshair"
  | "axis"
  | "custom";

export type RenderTargetKind = "base" | "top" | "axis-base" | "axis-top";

export type LayerId =
  | "grid"
  | "data"
  | "drawings"
  | "overlay"
  | `pane:${string}:base`
  | `pane:${string}:top`
  | `axis:${string}:base`
  | `axis:${string}:top`;

export interface RenderTarget {
  readonly id: string;
  readonly kind: RenderTargetKind;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly side: "left" | "right" | null;
  readonly layer: LayerId;
  readonly clearLevel: InvalidationLevel;
  /** Channel that must be present in the mask for this target to paint. */
  readonly channel?: "grid" | "data" | "drawings" | "overlay";
}

export interface ScaleRevisions {
  readonly price: number;
  readonly time: number;
}

export interface RenderRevisions {
  readonly data: number;
  readonly style: number;
  readonly theme: number;
  readonly chartType: number;
}

export interface RenderViewport {
  readonly firstBar: number;
  readonly barSpacing: number;
  readonly visibleCount: number;
  readonly plotWidth: number;
  readonly plotHeight: number;
  readonly from: number;
  readonly to: number;
}

export interface DataInvalidation {
  readonly revision: number;
  readonly firstIndex?: number;
  readonly clearData?: boolean;
}

export type SourceInvalidation =
  | { kind: "none" }
  | { kind: "data"; data: DataInvalidation }
  | { kind: "viewport"; paneId?: string }
  | { kind: "scale"; paneId?: string; scaleId?: string }
  | { kind: "style"; scope?: "data" | "theme" | "chartType" }
  | { kind: "layout" }
  | { kind: "hover"; paneId?: string; sourceId?: string; affectsBase?: boolean };

/** Controller-facing event union, re-exported for source authors. */
export type SourceInvalidationEvent = InvalidationEvent;

export interface RenderItem {
  readonly id: string;
  readonly index: number | null;
  readonly time: number | null;
  readonly value: number | null;
  readonly kind: string;
  readonly styleKey?: string;
  readonly zHint?: number;
}

export interface RenderHit {
  readonly targetId: string;
  readonly sourceId: string;
  readonly itemId?: string;
  readonly zOrder: number;
  readonly priority: number;
  readonly distance: number;
  readonly cursor?: string;
}

export interface PaneRenderer {
  items(): readonly RenderItem[];
  paint(ctx: CanvasRenderingContext2D, scope: RenderScope): void;
  hitTest?(point: ChartPoint, scope: RenderScope): RenderHit | null;
  isEmpty?(): boolean;
}

export interface PaneView {
  readonly id: string;
  readonly targetId: string;
  update(event: SourceInvalidation): void;
  renderer(scope: RenderScope): PaneRenderer | null;
}

export interface RenderSource {
  readonly id: string;
  readonly kind: RenderSourceKind;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly zOrder: number;
  readonly revisions: RenderRevisions;
  /** Aggregate max of revisions; fast-reject convenience only. */
  readonly revision: number;
  invalidate(event: SourceInvalidation): void;
  /** Canonical multi-target surface: one view per target. */
  views(): readonly PaneView[];
  /** Convenience for a single-base-view source; must delegate to the same renderer. */
  paint?(ctx: CanvasRenderingContext2D, scope: RenderScope): void;
  hitTest?(point: ChartPoint, scope: RenderScope): RenderHit | null;
  items?(): readonly RenderItem[];
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface LayerSnapshot {
  readonly mediaSize: Size;
  readonly bitmapSize: Size;
  readonly hpr: number;
  readonly vpr: number;
  readonly degraded: boolean;
  readonly context: CanvasRenderingContext2D;
}

export interface RenderScope {
  readonly target: RenderTarget;
  readonly mediaSize: Size;
  readonly bitmapSize: Size;
  readonly hpr: number;
  readonly vpr: number;
  readonly degraded: boolean;
  readonly pane: PaneRect;
  readonly viewport: RenderViewport;
  readonly revisions: RenderRevisions;
  readonly scales: ScaleRevisions;
  readonly layoutRevision: number;
  readonly timezone: string;
  /** Chart render state for the legacy-painter adapters; absent in pure tests. */
  readonly chartState?: unknown;
}

export interface AxisScope extends RenderScope {
  readonly side: "left" | "right";
  readonly scaleId: string;
  readonly axisLength: number;
}

export interface FrameScope {
  readonly viewport: RenderViewport;
  readonly revisions: RenderRevisions;
  readonly scales: ScaleRevisions;
  readonly timezone: string;
  readonly layoutRevision: number;
  readonly panes: ReadonlyMap<string, PaneRect>;
  readonly targets: ReadonlyMap<string, RenderTarget>;
  readonly layers: ReadonlyMap<LayerId, LayerSnapshot>;
  readonly chartState?: unknown;
}

export interface RegisteredView {
  readonly sourceId: string;
  readonly target: RenderTarget;
  readonly view: PaneView;
  readonly seq: number;
}

export interface FramePlan {
  readonly scope: FrameScope;
  readonly targets: readonly RenderTarget[];
  readonly clears: readonly RenderTarget[];
  readonly views: readonly RegisteredView[];
  readonly levels: ReadonlyMap<string, PaneInvalidation>;
}

const LAYER_RANK: Record<string, number> = {
  grid: 0,
  data: 10,
  drawings: 20,
  overlay: 30,
};

function layerRank(layer: LayerId): number {
  return LAYER_RANK[layer] ?? 30;
}

export function comparePaintOrder(a: RenderTarget, aSeq: number, aZ: number, b: RenderTarget, bSeq: number, bZ: number): number {
  return layerRank(a.layer) - layerRank(b.layer) || aZ - bZ || aSeq - bSeq;
}

export interface HitCandidate extends RenderHit {
  readonly layer: LayerId;
  readonly seq: number;
}

function hitWins(a: HitCandidate, b: HitCandidate | null): boolean {
  if (!b) return true;
  const aRank = layerRank(a.layer);
  const bRank = layerRank(b.layer);
  if (aRank !== bRank) return aRank > bRank;
  if (a.priority !== b.priority) return a.priority > b.priority;
  if (a.zOrder !== b.zOrder) return a.zOrder > b.zOrder;
  if (a.seq !== b.seq) return a.seq > b.seq;
  return a.distance < b.distance;
}

/** Public test seam mirroring `hitWins`. Higher tuple wins. */
export function compareHitOrder(a: HitCandidate, b: HitCandidate | null): number {
  if (!b) return 1;
  if (layerRank(a.layer) !== layerRank(b.layer)) return layerRank(a.layer) - layerRank(b.layer);
  if (a.priority !== b.priority) return a.priority - b.priority;
  if (a.zOrder !== b.zOrder) return a.zOrder - b.zOrder;
  if (a.seq !== b.seq) return a.seq - b.seq;
  return b.distance - a.distance;
}

export class PaneViewRegistry {
  private readonly _targets = new Map<string, RenderTarget>();
  private readonly _sources = new Map<string, RenderSource>();
  private readonly _views: RegisteredView[] = [];
  private readonly _pending = new Map<string, SourceInvalidation[]>();
  private _nextSeq = 1;
  readonly errors: string[] = [];

  registerTarget(target: RenderTarget): void {
    const existing = this._targets.get(target.id);
    if (existing) {
      if (existing !== target) throw new Error(`Render target "${target.id}" is already registered`);
      return;
    }
    this._targets.set(target.id, target);
  }

  registerSource(source: RenderSource): () => void {
    if (this._sources.has(source.id)) throw new Error(`Render source "${source.id}" is already registered`);
    this._sources.set(source.id, source);
    return () => {
      this._sources.delete(source.id);
      for (let index = this._views.length - 1; index >= 0; index -= 1) {
        if (this._views[index]?.sourceId === source.id) this._views.splice(index, 1);
      }
      this._pending.delete(source.id);
    };
  }

  registerView(sourceId: string, targetId: string, view: PaneView): () => void {
    if (!this._sources.has(sourceId)) throw new Error(`Unknown render source "${sourceId}"`);
    const target = this._targets.get(targetId);
    if (!target) throw new Error(`Unknown render target "${targetId}"`);
    const registered: RegisteredView = { sourceId, target, view, seq: this._nextSeq++ };
    this._views.push(registered);
    return () => {
      const index = this._views.indexOf(registered);
      if (index >= 0) this._views.splice(index, 1);
    };
  }

  /** Record a source-local mutation and hand it to the view update pass. */
  invalidateSource(sourceId: string, event: SourceInvalidation): void {
    const source = this._sources.get(sourceId);
    if (!source) throw new Error(`Unknown render source "${sourceId}"`);
    source.invalidate(event);
    const events = this._pending.get(sourceId);
    if (events) events.push(event);
    else this._pending.set(sourceId, [event]);
  }

  viewsForTarget(targetId: string): readonly RegisteredView[] {
    return this._views
      .filter((entry) => entry.target.id === targetId)
      .sort((a, b) =>
        comparePaintOrder(a.target, a.seq, this._zOrder(a), b.target, b.seq, this._zOrder(b)),
      );
  }

  beginFrame(mask: InvalidationMask, scope: FrameScope): FramePlan {
    try {
      mask.validateActions();
    } catch (error) {
      this._report("validation action", error);
    }
    const targets: RenderTarget[] = [];
    const clears: RenderTarget[] = [];
    const levels = new Map<string, PaneInvalidation>();
    for (const target of this._targets.values()) {
      const level = this._levelFor(target, mask);
      levels.set(target.id, { level });
      if (level >= target.clearLevel) targets.push(target);
    }
    // Stage-B pane base/top canvases carry multiple logical targets (data +
    // drawings) on one physical layer. Once any target on that layer is
    // cleared, every view on the layer must repaint or the clear erases the
    // other channel. Stage-A targets use distinct layers, so this is a no-op.
    const clearedLayers = new Set(targets.map((target) => target.layer));
    const selected = new Set(targets.map((target) => target.id));
    for (const target of this._targets.values()) {
      if (selected.has(target.id) || !clearedLayers.has(target.layer)) continue;
      targets.push(target);
      selected.add(target.id);
    }
    const cleared = new Set<LayerId>();
    for (const target of targets) {
      if (cleared.has(target.layer)) continue;
      const surface = scope.layers.get(target.layer);
      if (!surface) continue;
      this._clearSurface(surface);
      cleared.add(target.layer);
      clears.push(target);
    }
    const targetIds = new Set(targets.map((target) => target.id));
    const views = this._views
      .filter((entry) => targetIds.has(entry.target.id))
      .sort((a, b) =>
        comparePaintOrder(a.target, a.seq, this._zOrder(a), b.target, b.seq, this._zOrder(b)),
      );
    for (const entry of views) {
      const events = this._pending.get(entry.sourceId) ?? [];
      for (const event of events) {
        try {
          entry.view.update(event);
        } catch (error) {
          this._report(`update ${entry.sourceId}/${entry.view.id}`, error);
        }
      }
    }
    for (const sourceId of [...this._pending.keys()]) {
      if (views.some((entry) => entry.sourceId === sourceId)) this._pending.delete(sourceId);
    }
    return { scope, targets, clears, views, levels };
  }

  paint(plan: FramePlan): void {
    for (const entry of plan.views) {
      const surface = plan.scope.layers.get(entry.target.layer);
      if (!surface) continue;
      const scope = this._scopeFor(entry.target, plan.scope, surface);
      try {
        const renderer = entry.view.renderer(scope);
        if (!renderer || renderer.isEmpty?.()) continue;
        renderer.paint(surface.context, scope);
      } catch (error) {
        this._report(`paint ${entry.sourceId}/${entry.view.id}`, error);
      }
    }
  }

  hitTest(targetId: string, point: ChartPoint, scope: RenderScope): RenderHit | null {
    const target = this._targets.get(targetId);
    if (!target) return null;
    let best: HitCandidate | null = null;
    for (const entry of this.viewsForTarget(targetId)) {
      const source = this._sources.get(entry.sourceId);
      if (!source) continue;
      const viewScope: RenderScope = {
        ...scope,
        target,
      };
      try {
        const renderer = entry.view.renderer(viewScope);
        if (!renderer?.hitTest) continue;
        const hit = renderer.hitTest(point, viewScope);
        if (!hit) continue;
        const candidate: HitCandidate = {
          ...hit,
          targetId,
          sourceId: entry.sourceId,
          zOrder: source.zOrder,
          priority: hit.priority ?? 0,
          distance: hit.distance ?? 0,
          layer: target.layer,
          seq: entry.seq,
        };
        if (hitWins(candidate, best)) best = candidate;
      } catch (error) {
        this._report(`hit ${entry.sourceId}/${entry.view.id}`, error);
      }
    }
    if (!best) return null;
    const { layer: _layer, seq: _seq, ...hit } = best;
    return hit;
  }

  private _zOrder(entry: RegisteredView): number {
    return this._sources.get(entry.sourceId)?.zOrder ?? 0;
  }

  private _levelFor(target: RenderTarget, mask: InvalidationMask): InvalidationLevel {
    const pane = mask.forPane(target.paneId).level;
    const scale = target.scaleId ? mask.forScale(target.scaleId) : InvalidationLevel.None;
    const channelMissing =
      target.channel !== undefined &&
      mask.channels().size > 0 &&
      !mask.hasChannel(target.channel);
    if (channelMissing && pane < InvalidationLevel.Full) return scale;
    return Math.max(pane, scale);
  }

  private _scopeFor(target: RenderTarget, scope: FrameScope, surface: LayerSnapshot): RenderScope {
    const pane = scope.panes.get(target.paneId) ?? {
      top: 0,
      bottom: surface.mediaSize.height,
      height: surface.mediaSize.height,
    };
    return {
      target,
      mediaSize: surface.mediaSize,
      bitmapSize: surface.bitmapSize,
      hpr: surface.hpr,
      vpr: surface.vpr,
      degraded: surface.degraded,
      pane,
      viewport: scope.viewport,
      revisions: scope.revisions,
      scales: scope.scales,
      layoutRevision: scope.layoutRevision,
      timezone: scope.timezone,
      ...(scope.chartState !== undefined ? { chartState: scope.chartState } : {}),
    };
  }

  private _clearSurface(surface: LayerSnapshot): void {
    const { context, bitmapSize } = surface;
    context.save?.();
    context.setTransform?.(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, bitmapSize.width, bitmapSize.height);
    context.setTransform?.(surface.hpr, 0, 0, surface.vpr, 0, 0);
    context.restore?.();
  }

  private _report(where: string, error: unknown): void {
    this.errors.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Stage-A logical targets. All five map to the existing four canvases. */
export function createStageATargets(paneId = "main"): readonly RenderTarget[] {
  return [
    {
      id: `pane:${paneId}:base`,
      kind: "base",
      paneId,
      scaleId: null,
      side: null,
      layer: "data",
      clearLevel: InvalidationLevel.Light,
      channel: "data",
    },
    {
      id: `pane:${paneId}:drawings`,
      kind: "base",
      paneId,
      scaleId: null,
      side: null,
      layer: "drawings",
      clearLevel: InvalidationLevel.Light,
      channel: "drawings",
    },
    {
      id: `pane:${paneId}:top`,
      kind: "top",
      paneId,
      scaleId: null,
      side: null,
      layer: "overlay",
      clearLevel: InvalidationLevel.Cursor,
      channel: "overlay",
    },
    {
      id: `axis:${paneId}:right:base`,
      kind: "axis-base",
      paneId,
      scaleId: `${paneId}:right`,
      side: "right",
      layer: "grid",
      clearLevel: InvalidationLevel.Light,
      channel: "grid",
    },
    {
      id: `axis:${paneId}:right:top`,
      kind: "axis-top",
      paneId,
      scaleId: `${paneId}:right`,
      side: "right",
      layer: "overlay",
      clearLevel: InvalidationLevel.Cursor,
      channel: "overlay",
    },
  ];
}
