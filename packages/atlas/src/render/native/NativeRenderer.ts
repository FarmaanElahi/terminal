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
} from "../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../core/types.js";
import { AtlasEmitter } from "../../core/util/events.js";
import { Canvas2DBackend } from "./backend/Canvas2DBackend.js";
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";
import {
  CoordinateSystem,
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
  private viewport: ViewportState = defaultViewport();
  private priceScale: PriceScale = { min: 0, max: 1 };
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
    this.layout = computeChartLayout(size.width, size.height);
    this.dpr = size.dpr;
    this.syncCoordinateSize();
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
    this.layout = computeChartLayout(size.width, size.height);
    this.dpr = size.dpr;
    this.syncCoordinateSize();
    if (this.lastState && this.viewportReady) {
      this.clampViewport(this.lastState);
      this.recalcPriceRange(this.lastState);
    }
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
  pan(deltaX: number, deltaY: number): void {
    const state = this.lastState;
    const layout = this.layout;
    if (!state || !layout || !this.viewportReady) return;

    if (deltaX !== 0) {
      this.viewport.rightOffset -= deltaX / this.viewport.barSpacing;
    }
    if (deltaY !== 0) {
      const span = this.priceScale.max - this.priceScale.min;
      const priceDelta = (deltaY / Math.max(1, layout.main.height)) * span;
      this.priceScale.min += priceDelta;
      this.priceScale.max += priceDelta;
      this.manualPrice = true;
    }

    this.clampViewport(state);
    this.recalcPriceRange(state);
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
    this.recalcPriceRange(state);
    this.render(state, RENDER_LAYER_GRID);
  }

  /** Apply one pinch step around its midpoint. */
  pinch(factor: number, anchorX: number): void {
    this.zoom(factor, anchorX);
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
    this.resetViewport(state);
    this.lastRevision = state.revision;
    this.crosshair = null;
    this.render(state, RENDER_LAYER_GRID);
  }

  private scrollToRealtime(): void {
    const state = this.lastState;
    if (!state || state.bars.length === 0) return;
    this.viewport.rightOffset = RIGHT_MARGIN_BARS;
    this.clampViewport(state);
    this.recalcPriceRange(state);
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
    this.recalcPriceRange(state);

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
      this.updateCrosshair(event.point);
    });
    this.input.on("pointer:move", (event) => this.updateCrosshair(event.point));
    this.input.on("pointer:leave", () => this.clearCrosshair());
    this.input.on("pan", (event) => {
      if (event.phase === "change") this.pan(event.deltaX, event.deltaY);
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
    const frame: NativeFrame = {
      state,
      layout,
      theme: NATIVE_THEMES[this._theme],
      coords: this.coords,
      panes,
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

  private syncCoordinateSize(): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setSize(layout.plotWidth, layout.main.height, this.dpr);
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
    this.recalcPriceRange(state);
  }

  private resetViewport(state: ChartState): void {
    const layout = this.layout;
    if (!layout) return;
    this.coords.setBars(state.bars.map((bar) => bar.t));
    this.coords.setSize(layout.plotWidth, layout.main.height, this.dpr);

    if (state.bars.length === 0) {
      this.viewport = defaultViewport();
      this.priceScale = { min: 0, max: 1 };
      this.manualPrice = false;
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
    this.manualPrice = false;
    this.viewportReady = true;
    this.clampViewport(state);
    this.recalcPriceRange(state);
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

  private recalcPriceRange(state: ChartState): void {
    if (this.manualPrice) return;
    if (state.bars.length === 0) {
      this.priceScale = { min: 0, max: 1 };
      return;
    }
    const range = this.coords.visibleLogicalRange();
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(state.bars.length - 1, Math.ceil(range.to));
    let min = Infinity;
    let max = -Infinity;
    for (let index = from; index <= to; index += 1) {
      const bar = state.bars[index];
      if (!bar) continue;
      if (bar.l < min) min = bar.l;
      if (bar.h > max) max = bar.h;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      this.priceScale = { min: 0, max: 1 };
      return;
    }
    const padding = (max - min) * 0.08 || Math.max(1, Math.abs(max) * 0.01);
    this.priceScale = { min: min - padding, max: max + padding };
  }

  private updateCrosshair(point: InputPoint): void {
    const layout = this.layout;
    if (!layout) return;
    const inside =
      point.x >= 0 &&
      point.x <= layout.plotWidth &&
      point.y >= layout.main.top &&
      point.y <= layout.main.top + layout.main.height;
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
