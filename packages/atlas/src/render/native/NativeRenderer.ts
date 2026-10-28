import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_GRID,
  RENDER_LAYER_NONE,
  RENDER_LAYER_OVERLAY,
} from "../../core/ports/IChartRenderer.js";
import type {
  ChartState,
  IChartRenderer,
  RenderInvalidation,
  RenderLayer,
  RendererCapabilities,
  RendererEventMap,
  RendererLayout,
  RendererScaleMode,
} from "../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../core/types.js";
import { AtlasEmitter } from "../../core/util/events.js";
import type { NativeIndicatorOutput } from "../../core/indicator/NativeIndicator.js";
import { seriesInScale } from "../../core/indicator/model/series.js";
import type {
  RendererIndicatorHandle,
  RendererIndicatorModel,
} from "../../core/indicator/renderer.js";
import { Canvas2DBackend } from "./backend/Canvas2DBackend.js";
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";
import {
  CoordinateSystem,
  type PaneBounds,
  type PriceScale,
} from "./core/CoordinateSystem.js";
import { InputController } from "./core/InputController.js";
import type { InputPoint } from "./core/InputController.js";
import { KeyboardController } from "./core/KeyboardController.js";
import { computeChartLayout } from "./core/layout.js";
import { Scheduler } from "./core/scheduler.js";
import {
  clampBarSpacing,
  defaultViewport,
  type ViewportState,
} from "./core/ViewportState.js";
import type {
  NativeCrosshair,
  NativeFrame,
  NativeIndicatorScene,
  NativePane,
} from "./painters/projection.js";
import { NATIVE_THEMES } from "./theme.js";

/** Bottom-to-top. A repaint starts at one layer and continues up. */
const LAYERS: readonly RenderLayer[] = [
  RENDER_LAYER_GRID,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_OVERLAY,
];

const DEFAULT_VISIBLE_BARS = 120;
const RIGHT_MARGIN_BARS = 6;

function devicePixelRatio(): number {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Native chart renderer. It owns the layer stack, coordinate system, viewport,
 * and rAF scheduler. It repaints from the requested layer upward and hands each
 * layer to the backend.
 */
export class NativeRenderer implements IChartRenderer {
  readonly name = "native";
  readonly input = new InputController();
  private readonly keyboard = new KeyboardController({
    panByBars: (bars) => this.panByBars(bars),
    zoomByStep: (direction) => this.zoomByStep(direction),
    stepCrosshair: (delta) => this.stepCrosshair(delta),
    jumpToEdge: (edge) => this.jumpToEdge(edge),
    resetView: () => this.resetView(),
    scrollToRealtime: () => this.scrollToRealtime(),
    clearCrosshair: () => this.clearCrosshair(),
  });
  readonly capabilities: RendererCapabilities = {
    panes: false,
    axes: true,
    series: true,
    studies: false,
    drawings: false,
    alerts: false,
    crosshair: true,
    hitTesting: false,
    labels: true,
  };

  private readonly backend: IRenderBackend;
  private readonly events = new AtlasEmitter<RendererEventMap>();
  /** Bottom-to-top layer surfaces. */
  private layers: RenderSurface[] = [];
  private readonly scheduler = new Scheduler(() => this.renderFrame());
  private readonly coords = new CoordinateSystem();
  private readonly indicators = new Map<string, NativeIndicatorScene>();
  private readonly indicatorScales = new Map<string, PriceScale>();
  private readonly scaleModes = new Map<string, RendererScaleMode>();
  private readonly scaleBases = new Map<string, number>();
  private readonly manualScales = new Map<string, PriceScale>();
  private readonly nativeData = new Map<string, unknown>();
  private viewport: ViewportState = defaultViewport();
  private priceScale: PriceScale = { min: 0, max: 1 };
  private size: RendererSize = { width: 1, height: 1, dpr: 1 };
  private dpr = 1;
  private _theme: AtlasTheme = "dark";
  private host: HTMLElement | null = null;
  private lastState: ChartState | null = null;
  private repaintFrom: RenderInvalidation = RENDER_LAYER_NONE;
  private layout: RendererLayout | null = null;
  private viewportReady = false;
  private lastRevision = -1;
  private manualPrice = false;
  private crosshair: NativeCrosshair | null = null;
  private pinchScale = 1;
  private readonly paneHeights = new Map<string, number>();
  private axisDrag: {
    paneId: string;
    startY: number;
    min: number;
    max: number;
    height: number;
  } | null = null;
  private paneDrag: {
    paneId: string;
    startY: number;
    height: number;
  } | null = null;

  constructor(backend: IRenderBackend = new Canvas2DBackend()) {
    this.backend = backend;
    this.registerInputs();
  }

  mount(container: HTMLElement): void {
    if (!container.style.position) container.style.position = "relative";
    const size: RendererSize = {
      width: Math.max(1, container.clientWidth || 1),
      height: Math.max(1, container.clientHeight || 1),
      dpr: devicePixelRatio(),
    };
    this.layers = LAYERS.map((layer, index) => {
      const surface = this.backend.createSurface(layer, container, size);
      surface.canvas.style.zIndex = String(index + 1);
      surface.canvas.style.pointerEvents =
        layer === RENDER_LAYER_OVERLAY ? "auto" : "none";
      return surface;
    });
    const overlay = this.layers.find((surface) => surface.id === RENDER_LAYER_OVERLAY);
    if (overlay) this.input.attach(overlay.canvas);
    this.registerKeyboard(container);
    this.size = size;
    this.dpr = size.dpr;
    this.recomputeLayout();
  }

  /** Detach host listeners without destroying the layer surfaces. */
  unmount(): void {
    this.keyboard.detach();
    this.input.detach();
    this.host = null;
  }

  resize(size: RendererSize): void {
    for (const surface of this.layers) {
      this.backend.resizeSurface(surface, size);
    }
    this.size = size;
    this.dpr = size.dpr;
    this.recomputeLayout();
  }

  render(state: ChartState, invalidation: RenderInvalidation = RENDER_LAYER_ALL): void {
    this.lastState = state;
    this.syncViewport(state);
    if (invalidation === RENDER_LAYER_NONE) return;
    if (this.repaintFrom === RENDER_LAYER_NONE || invalidation < this.repaintFrom) {
      this.repaintFrom = invalidation;
    }
    this.scheduler.schedule();
  }

  /** Pan the viewport by a content delta in pixels. */
  pan(deltaX: number, deltaY: number, paneId = "main"): void {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout || !this.viewportReady) return;

    if (deltaX !== 0) {
      this.viewport.rightOffset -= deltaX / this.viewport.barSpacing;
    }
    if (deltaY !== 0) {
      const bounds = this.paneBounds(paneId);
      const scale = this.paneScale(paneId);
      if (bounds && scale) {
        const span = scale.max - scale.min;
        const priceDelta = (deltaY / Math.max(1, bounds.height)) * span;
        const next = {
          ...scale,
          min: scale.min + priceDelta,
          max: scale.max + priceDelta,
        };
        this.manualScales.set(paneId, next);
        this.setPaneScale(paneId, next);
        if (paneId === "main") this.manualPrice = true;
      }
    }

    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  /**
   * Zoom time around a pixel anchor. Omitting the anchor keeps the right edge
   * fixed.
   */
  zoom(factor: number, anchorX: number | null = null): void {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout || !this.viewportReady || !(factor > 0)) return;

    const width = layout.plotWidth;
    const anchor = anchorX === null ? width : clamp(anchorX, 0, width);
    const anchorLogical = this.coords.xToLogical(anchor);
    const maxSpacing = Math.max(0.5, width / 2);
    const nextSpacing = clamp(this.viewport.barSpacing * factor, 0.5, maxSpacing);
    if (nextSpacing === this.viewport.barSpacing) return;

    this.viewport.barSpacing = nextSpacing;
    this.viewport.rightOffset =
      anchorLogical +
      (width - anchor) / nextSpacing -
      (state.bars.length - 1);
    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  /** Apply one pinch step around its midpoint. */
  pinch(factor: number, anchorX: number): void {
    this.zoom(factor, anchorX);
  }

  setScaleMode(paneId: string, mode: RendererScaleMode): void {
    if (!this.paneBounds(paneId)) return;
    this.scaleModes.set(paneId, mode);
    this.manualScales.delete(paneId);
    if (paneId === "main") this.manualPrice = false;
    if (mode === "percent") {
      const range = this.coords.visibleLogicalRange();
      const base = this.firstPaneValue(
        paneId,
        Math.max(0, Math.floor(range.from)),
        Math.floor(range.to),
      );
      if (base !== null && base !== 0) this.scaleBases.set(paneId, base);
    }
    const state = this.lastState;
    if (state) {
      this.recalculateScales(state);
      this.render(state, RENDER_LAYER_GRID);
    }
  }

  getScaleMode(paneId: string): RendererScaleMode | null {
    if (!this.paneBounds(paneId)) return null;
    return this.scaleModes.get(paneId) ?? "price";
  }

  setScaleRange(paneId: string, min: number, max: number): void {
    if (!this.paneBounds(paneId) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      return;
    }
    const current = this.paneScale(paneId) ?? { min, max };
    const next: PriceScale = { ...current, min, max };
    this.manualScales.set(paneId, next);
    this.setPaneScale(paneId, next);
    if (paneId === "main") this.manualPrice = true;
    const state = this.lastState;
    if (state) this.render(state, RENDER_LAYER_GRID);
  }

  resetScale(paneId: string): void {
    if (!this.paneBounds(paneId)) return;
    this.manualScales.delete(paneId);
    this.scaleModes.delete(paneId);
    this.scaleBases.delete(paneId);
    if (paneId === "main") this.manualPrice = false;
    const state = this.lastState;
    if (state) {
      this.recalculateScales(state);
      this.render(state, RENDER_LAYER_GRID);
    }
  }

  getLayout(): RendererLayout {
    return this.layout ?? computeChartLayout(this.size.width, this.size.height);
  }

  paneAt(point: { x: number; y: number }): string | null {
    const layout = this.layout;
    if (!layout) return null;
    if (point.y >= layout.main.top && point.y <= layout.main.bottom) return "main";
    for (const pane of layout.studyPanes) {
      if (point.y >= pane.top && point.y <= pane.bottom) return pane.id;
    }
    return null;
  }

  scaleAt(point: { x: number; y: number }): { paneId: string; scaleId: string; side: "left" | "right" } | null {
    const layout = this.layout;
    if (!layout || point.x < layout.plotRight) return null;
    const paneId = this.paneAt(point);
    if (!paneId) return null;
    return { paneId, scaleId: `${paneId}:right`, side: "right" };
  }

  mountIndicator(model: RendererIndicatorModel): RendererIndicatorHandle {
    this.indicators.set(model.id, {
      ...model,
      paneId: model.overlay || model.paneHint === "price" ? "main" : `study:${model.id}`,
    });
    this.recomputeLayout();
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
    return { id: model.id };
  }

  updateIndicator(handle: RendererIndicatorHandle, output: NativeIndicatorOutput): void {
    const model = this.indicators.get(handle.id);
    if (!model) return;
    model.output = output;
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
  }

  removeIndicator(handle: RendererIndicatorHandle): void {
    const model = this.indicators.get(handle.id);
    if (!this.indicators.delete(handle.id)) return;
    this.indicatorScales.delete(handle.id);
    if (model && model.paneId !== "main") {
      this.manualScales.delete(model.paneId);
      this.scaleModes.delete(model.paneId);
      this.scaleBases.delete(model.paneId);
      this.paneHeights.delete(model.paneId);
    }
    this.recomputeLayout();
    if (this.lastState) {
      this.recalculateScales(this.lastState);
      this.render(this.lastState, RENDER_LAYER_GRID);
    }
  }

  setNativeData(type: string, data: unknown): void {
    if (data === undefined || data === null) this.nativeData.delete(type);
    else this.nativeData.set(type, data);
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_GRID);
  }

  private panByBars(bars: number): void {
    if (!this.viewportReady) return;
    this.pan(-bars * this.viewport.barSpacing, 0);
  }

  private zoomByStep(direction: 1 | -1): void {
    this.zoom(direction > 0 ? 1.18 : 1 / 1.18, null);
  }

  private stepCrosshair(delta: number): void {
    const state = this.lastState;
    if (!state || !this.viewportReady || state.bars.length === 0) return;
    const current = this.crosshair
      ? Math.round(this.coords.xToLogical(this.crosshair.x))
      : Math.round(this.coords.rightEdgeLogical);
    this.focusBar(current + delta);
  }

  private jumpToEdge(edge: "first" | "last"): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    this.focusBar(edge === "first" ? 0 : state.bars.length - 1);
  }

  private resetView(): void {
    const state = this.lastState;
    if (!state) return;
    this.resetViewport(state, true);
    this.lastRevision = state.revision;
    this.crosshair = null;
    this.render(state, RENDER_LAYER_GRID);
  }

  private scrollToRealtime(): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    this.viewport.rightOffset = RIGHT_MARGIN_BARS;
    this.clampViewport(state);
    this.recalculateScales(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  private focusBar(index: number): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    const next = clamp(Math.round(index), 0, state.bars.length - 1);
    const range = this.coords.visibleLogicalRange();
    if (next < range.from) this.viewport.rightOffset -= range.from - next;
    else if (next > range.to) this.viewport.rightOffset += next - range.to;
    this.clampViewport(state);
    this.recalculateScales(state);

    const layout = this.layout;
    const y =
      this.crosshair?.y ??
      (layout ? layout.main.top + layout.main.height / 2 : 0);
    this.crosshair = {
      x: clamp(this.coords.logicalToX(next), 0, layout?.plotWidth ?? 0),
      y,
    };
    this.render(state, RENDER_LAYER_GRID);
  }

  /** Paint the scheduled frame immediately. Useful for tests and forced frames. */
  flush(): void {
    this.scheduler.flush();
  }

  get theme(): AtlasTheme {
    return this._theme;
  }

  setTheme(theme: AtlasTheme): void {
    if (this._theme === theme) return;
    this._theme = theme;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_ALL);
    this.events.emit("theme:changed", { theme });
  }

  on<K extends keyof RendererEventMap>(
    event: K,
    handler: (payload: RendererEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  destroy(): void {
    this.unmount();
    this.input.destroy();
    this.scheduler.cancel();
    for (const surface of this.layers) {
      this.backend.destroySurface(surface);
    }
    this.layers = [];
    this.events.clear();
  }

  private registerKeyboard(container: HTMLElement): void {
    if (container.tabIndex < 0) container.tabIndex = 0;
    this.host = container;
    this.keyboard.attach(container);
  }

  private registerInputs(): void {
    this.input.on("pointer:down", (event) => {
      this.host?.focus?.({ preventScroll: true });
      const scale = this.scaleAt(event.point);
      if (scale) {
        this.startAxisDrag(scale.paneId, event.point.y);
        return;
      }
      const paneId = this.paneResizeAt(event.point);
      if (paneId) {
        this.startPaneDrag(paneId, event.point.y);
        return;
      }
      this.updateCrosshair(event.point);
    });
    this.input.on("pointer:move", (event) => {
      if (this.axisDrag) {
        this.handleAxisDrag(event.point.y);
        return;
      }
      if (this.paneDrag) {
        this.handlePaneDrag(event.point.y);
        return;
      }
      this.updateCrosshair(event.point);
    });
    this.input.on("pointer:up", () => this.endGestures());
    this.input.on("pointer:cancel", () => this.endGestures());
    this.input.on("pointer:leave", () => {
      if (!this.axisDrag && !this.paneDrag) this.clearCrosshair();
    });
    this.input.on("pan", (event) => {
      if (this.axisDrag || this.paneDrag) return;
      if (event.phase === "change") {
        this.pan(event.deltaX, event.deltaY, this.paneAt(event.point) ?? "main");
      }
    });
    this.input.on("fling", (event) => {
      if (this.axisDrag || this.paneDrag) return;
      this.pan(
        clamp(event.velocityX * 120, -240, 240),
        clamp(event.velocityY * 120, -160, 160),
        this.paneAt(event.point) ?? "main",
      );
    });
    this.input.on("zoom", (event) => {
      if (event.source !== "wheel") return;
      this.zoom(event.factor, event.anchor.kind === "cursor" ? event.anchor.x : null);
    });
    this.input.on("pinch", (event) => {
      if (event.phase === "start") {
        this.pinchScale = 1;
        return;
      }
      if (event.phase === "end" || event.phase === "cancel") {
        this.pinchScale = 1;
        return;
      }
      const factor = event.scale / this.pinchScale;
      this.pinchScale = event.scale;
      if (factor > 0 && factor !== 1) this.pinch(factor, event.midpoint.x);
    });
  }

  private renderFrame(): void {
    const state = this.lastState;
    const layout = this.layout;
    const from = this.repaintFrom;
    this.repaintFrom = RENDER_LAYER_NONE;
    if (!state || !layout || from === RENDER_LAYER_NONE) return;

    const panes: NativePane[] = [
      {
        id: "main",
        kind: "price",
        bounds: { top: layout.main.top, height: layout.main.height },
        scale: this.priceScale,
      },
    ];
    for (const studyPane of layout.studyPanes) {
      panes.push({
        id: studyPane.id,
        kind: "study",
        bounds: { top: studyPane.top, height: studyPane.height },
        scale: this.paneScale(studyPane.id) ?? {
          min: 0,
          max: 1,
        },
      });
    }
    const frame: NativeFrame = {
      state,
      layout,
      theme: NATIVE_THEMES[this._theme],
      coords: this.coords,
      panes,
      indicators: [...this.indicators.values()],
      nativeData: this.nativeData,
      crosshair: this.crosshair,
    };
    for (const surface of this.layers) {
      if (!this.shouldRender(surface.id, from)) continue;
      this.backend.render(surface, frame, surface.id);
    }
  }

  private shouldRender(layer: RenderLayer, from: RenderLayer): boolean {
    return layer >= from;
  }

  private recomputeLayout(): void {
    const studyPanes = [...this.indicators.values()]
      .filter((indicator) => indicator.paneId !== "main")
      .map((indicator) => ({
        id: indicator.paneId,
        title: indicator.title,
        ...(this.paneHeights.has(indicator.paneId)
          ? { height: this.paneHeights.get(indicator.paneId) }
          : {}),
      }));
    this.layout = computeChartLayout(this.size.width, this.size.height, studyPanes);
    this.syncCoordinateSize();
    if (this.lastState && this.viewportReady) {
      this.clampViewport(this.lastState);
      this.recalculateScales(this.lastState);
    }
  }

  private syncCoordinateSize(): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setSize(
      layout.plotWidth,
      layout.plotBottom - layout.top,
      this.dpr,
    );
    this.coords.setViewport(this.viewport);
  }

  private syncViewport(state: ChartState): void {
    if (!this.layout) return;
    if (!this.viewportReady || state.revision !== this.lastRevision) {
      this.resetViewport(state);
      this.lastRevision = state.revision;
      return;
    }
    this.clampViewport(state);
    this.recalculateScales(state);
  }

  private resetScaleState(): void {
    this.manualPrice = false;
    this.manualScales.clear();
    this.scaleModes.clear();
    this.scaleBases.clear();
  }

  private resetViewport(state: ChartState, resetScales = false): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setBars(state.bars.map((bar) => bar.t));
    this.coords.setSize(layout.plotWidth, layout.main.height, this.dpr);

    if (state.bars.length === 0) {
      this.viewport = defaultViewport();
      this.priceScale = { min: 0, max: 1 };
      if (resetScales) this.resetScaleState();
      this.viewportReady = true;
      this.coords.setViewport(this.viewport);
      return;
    }

    const range = state.visibleRange;
    const visible = range
      ? Math.max(1, Math.ceil(range.to) - Math.floor(range.from) + 1)
      : Math.min(DEFAULT_VISIBLE_BARS, state.bars.length);
    this.viewport = {
      barSpacing: clamp(layout.plotWidth / visible, 0.5, Math.max(0.5, layout.plotWidth / 2)),
      rightOffset: range
        ? state.bars.length - 1 - range.to
        : Math.min(RIGHT_MARGIN_BARS, Math.max(0, state.bars.length - 1)),
    };
    if (resetScales) this.resetScaleState();
    this.viewportReady = true;
    this.clampViewport(state);
    this.recalculateScales(state);
  }

  private clampViewport(state: ChartState): void {
    this.viewport.barSpacing = clampBarSpacing(this.viewport.barSpacing);
    const maxSpacing = this.layout ? Math.max(0.5, this.layout.plotWidth / 2) : 1000;
    this.viewport.barSpacing = Math.min(this.viewport.barSpacing, maxSpacing);
    const count = Math.max(1, state.bars.length);
    this.viewport.rightOffset = clamp(
      this.viewport.rightOffset,
      -count,
      count + 500,
    );
    this.coords.setViewport(this.viewport);
  }

  private paneBounds(paneId: string): PaneBounds | null {
    const layout = this.layout;
    if (!layout) return null;
    if (paneId === "main") {
      return { top: layout.main.top, height: layout.main.height };
    }
    const pane = layout.studyPanes.find((item) => item.id === paneId);
    return pane ? { top: pane.top, height: pane.height } : null;
  }

  private paneScale(paneId: string): PriceScale | null {
    if (paneId === "main") return this.priceScale;
    const indicator = [...this.indicators.values()].find(
      (item) => item.paneId === paneId,
    );
    return indicator ? this.indicatorScales.get(indicator.id) ?? null : null;
  }

  private setPaneScale(paneId: string, scale: PriceScale): void {
    if (paneId === "main") {
      this.priceScale = scale;
      return;
    }
    const indicator = [...this.indicators.values()].find(
      (item) => item.paneId === paneId,
    );
    if (indicator) this.indicatorScales.set(indicator.id, scale);
  }

  private firstPaneValue(paneId: string, from: number, to: number): number | null {
    if (paneId === "main") {
      const bar = this.lastState?.bars[from];
      return bar ? bar.c : null;
    }
    const indicator = [...this.indicators.values()].find(
      (item) => item.paneId === paneId,
    );
    if (!indicator) return null;
    for (const series of indicator.output.series ?? []) {
      if ("points" in series) {
        for (let index = from; index <= to && index < series.points.length; index += 1) {
          const value = series.points[index]?.value;
          if (value != null && Number.isFinite(value)) return value;
        }
      } else if ("bars" in series) {
        for (let index = from; index <= to && index < series.bars.length; index += 1) {
          const bar = series.bars[index];
          if (bar) return bar.close;
        }
      }
    }
    return null;
  }

  private scaleWithMode(
    paneId: string,
    min: number,
    max: number,
    from: number,
    to: number,
  ): PriceScale {
    const mode = this.scaleModes.get(paneId) ?? "price";
    const scale: PriceScale = { min, max };
    if (mode === "log" && min > 0) scale.log = true;
    if (mode === "percent") {
      let base = this.scaleBases.get(paneId);
      if (base === undefined || base === 0) {
        base = this.firstPaneValue(paneId, from, to) ?? (min + max) / 2;
        if (base !== 0) this.scaleBases.set(paneId, base);
      }
      if (base !== 0) {
        scale.mode = "percent";
        scale.base = base;
      }
    }
    return scale;
  }

  private recalculateScales(state: ChartState): void {
    const range = this.coords.visibleLogicalRange();
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(state.bars.length - 1, Math.ceil(range.to));
    const mainManual = this.manualScales.get("main");
    if (mainManual) {
      this.priceScale = mainManual;
    } else if (!this.manualPrice) {
      let min = Infinity;
      let max = -Infinity;
      for (let index = from; index <= to; index += 1) {
        const bar = state.bars[index];
        if (!bar) continue;
        if (bar.l < min) min = bar.l;
        if (bar.h > max) max = bar.h;
      }
      for (const indicator of this.indicators.values()) {
        if (indicator.paneId !== "main") continue;
        const indicatorRange = outputValueRange(indicator.output, from, to);
        if (!indicatorRange) continue;
        if (indicatorRange.min < min) min = indicatorRange.min;
        if (indicatorRange.max > max) max = indicatorRange.max;
      }
      if (!Number.isFinite(min) || !Number.isFinite(max)) {
        this.priceScale = this.scaleWithMode("main", 0, 1, from, to);
      } else {
        const padding = (max - min) * 0.08 || Math.max(1, Math.abs(max) * 0.01);
        this.priceScale = this.scaleWithMode("main", min - padding, max + padding, from, to);
      }
    }

    for (const indicator of this.indicators.values()) {
      if (indicator.paneId === "main") continue;
      const manual = this.manualScales.get(indicator.paneId);
      if (manual) {
        this.indicatorScales.set(indicator.id, manual);
        continue;
      }
      const indicatorRange = outputValueRange(indicator.output, from, to);
      if (!indicatorRange) {
        this.indicatorScales.set(
          indicator.id,
          this.scaleWithMode(indicator.paneId, 0, 1, from, to),
        );
        continue;
      }
      const padding =
        (indicatorRange.max - indicatorRange.min) * 0.08 ||
        Math.max(1, Math.abs(indicatorRange.max) * 0.01);
      this.indicatorScales.set(
        indicator.id,
        this.scaleWithMode(
          indicator.paneId,
          indicatorRange.min - padding,
          indicatorRange.max + padding,
          from,
          to,
        ),
      );
    }
  }

  private paneResizeAt(point: { x: number; y: number }): string | null {
    const layout = this.layout;
    if (!layout || point.x > layout.plotRight) return null;
    for (const pane of layout.studyPanes) {
      if (Math.abs(point.y - (pane.top - 4)) <= 5) return pane.id;
    }
    return null;
  }

  private startAxisDrag(paneId: string, y: number): void {
    const scale = this.paneScale(paneId);
    const bounds = this.paneBounds(paneId);
    if (!scale || !bounds) return;
    this.axisDrag = {
      paneId,
      startY: y,
      min: scale.min,
      max: scale.max,
      height: bounds.height,
    };
    if (this.host) this.host.style.cursor = "ns-resize";
  }

  private handleAxisDrag(y: number): void {
    const drag = this.axisDrag;
    const state = this.lastState;
    if (!drag || !state) return;
    const span = drag.max - drag.min;
    const delta = ((y - drag.startY) / Math.max(1, drag.height)) * span;
    const next: PriceScale = {
      ...(this.paneScale(drag.paneId) ?? { min: drag.min, max: drag.max }),
      min: drag.min - delta,
      max: drag.max - delta,
    };
    this.manualScales.set(drag.paneId, next);
    this.setPaneScale(drag.paneId, next);
    if (drag.paneId === "main") this.manualPrice = true;
    this.render(state, RENDER_LAYER_GRID);
  }

  private endAxisDrag(): void {
    if (!this.axisDrag) return;
    this.axisDrag = null;
    if (this.host) this.host.style.cursor = "";
  }

  private startPaneDrag(paneId: string, y: number): void {
    const bounds = this.paneBounds(paneId);
    if (!bounds) return;
    this.paneDrag = { paneId, startY: y, height: bounds.height };
    if (this.host) this.host.style.cursor = "row-resize";
  }

  private handlePaneDrag(y: number): void {
    const drag = this.paneDrag;
    const state = this.lastState;
    const layout = this.layout;
    if (!drag || !state || !layout) return;
    const max = Math.max(36, layout.plotBottom - layout.top - 90);
    const next = clamp(drag.height - (y - drag.startY), 36, max);
    this.paneHeights.set(drag.paneId, next);
    this.recomputeLayout();
    this.render(state, RENDER_LAYER_GRID);
  }

  private endPaneDrag(): void {
    if (!this.paneDrag) return;
    this.paneDrag = null;
    if (this.host) this.host.style.cursor = "";
  }

  private endGestures(): void {
    this.endAxisDrag();
    this.endPaneDrag();
  }

  private updateCrosshair(point: InputPoint): void {
    const layout = this.layout;
    if (!layout) return;
    const inside =
      point.x >= 0 &&
      point.x <= layout.plotWidth &&
      point.y >= layout.top &&
      point.y <= layout.plotBottom;
    const next = inside ? { x: point.x, y: point.y } : null;
    if (next === null && this.crosshair === null) return;
    if (
      next &&
      this.crosshair &&
      next.x === this.crosshair.x &&
      next.y === this.crosshair.y
    ) {
      return;
    }
    this.crosshair = next;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_OVERLAY);
  }

  private clearCrosshair(): void {
    if (!this.crosshair) return;
    this.crosshair = null;
    if (this.lastState) this.render(this.lastState, RENDER_LAYER_OVERLAY);
  }
}

function outputValueRange(
  output: NativeIndicatorOutput,
  from: number,
  to: number,
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const series of output.series ?? []) {
    if (!seriesInScale(series)) continue;
    if ("points" in series) {
      for (let index = from; index <= to && index < series.points.length; index += 1) {
        const value = series.points[index]?.value;
        if (value == null || !Number.isFinite(value)) continue;
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (series.kind === "histogram" || series.kind === "columns") {
        const base = series.style.base ?? 0;
        if (Number.isFinite(base)) {
          if (base < min) min = base;
          if (base > max) max = base;
        }
      }
    } else if ("bars" in series) {
      for (let index = from; index <= to && index < series.bars.length; index += 1) {
        const bar = series.bars[index];
        if (!bar) continue;
        if (bar.low < min) min = bar.low;
        if (bar.high > max) max = bar.high;
      }
    }
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
