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
import { InputController } from "./core/InputController.js";
import { computeChartLayout } from "./core/layout.js";
import { Scheduler } from "./core/scheduler.js";

/** Bottom-to-top. A repaint starts at one layer and continues up. */
const LAYERS: readonly RenderLayer[] = [
  RENDER_LAYER_GRID,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_OVERLAY,
];

function devicePixelRatio(): number {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Native chart renderer. It owns the layer stack and the rAF scheduler. It
 * repaints from the requested layer upward and hands each layer to the
 * backend.
 */
export class NativeRenderer implements IChartRenderer {
  readonly name = "native";
  readonly input = new InputController();
  readonly capabilities: RendererCapabilities = {
    panes: false,
    axes: true,
    series: true,
    studies: false,
    drawings: false,
    alerts: false,
    crosshair: false,
    hitTesting: false,
    labels: true,
  };

  private readonly backend: IRenderBackend;
  private readonly events = new AtlasEmitter<RendererEventMap>();
  /** Bottom-to-top layer surfaces. */
  private layers: RenderSurface[] = [];
  private readonly scheduler = new Scheduler(() => this.renderFrame());
  private _theme: AtlasTheme = "dark";
  private lastState: ChartState | null = null;
  private repaintFrom: RenderInvalidation = RENDER_LAYER_NONE;
  private layout: RendererLayout | null = null;

  constructor(backend: IRenderBackend = new Canvas2DBackend()) {
    this.backend = backend;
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
    this.layout = computeChartLayout(size.width, size.height);
  }

  resize(size: RendererSize): void {
    for (const surface of this.layers) {
      this.backend.resizeSurface(surface, size);
    }
    this.layout = computeChartLayout(size.width, size.height);
  }

  render(state: ChartState, invalidation: RenderInvalidation = RENDER_LAYER_ALL): void {
    this.lastState = state;
    if (invalidation === RENDER_LAYER_NONE) return;
    if (this.repaintFrom === RENDER_LAYER_NONE || invalidation < this.repaintFrom) {
      this.repaintFrom = invalidation;
    }
    this.scheduler.schedule();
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
    this.input.destroy();
    this.scheduler.cancel();
    for (const surface of this.layers) {
      this.backend.destroySurface(surface);
    }
    this.layers = [];
    this.events.clear();
  }

  private renderFrame(): void {
    const state = this.lastState;
    const from = this.repaintFrom;
    this.repaintFrom = RENDER_LAYER_NONE;
    if (!state || !this.layout || from === RENDER_LAYER_NONE) return;
    for (const surface of this.layers) {
      if (!this.shouldRender(surface.id, from)) continue;
      this.backend.render(surface, state, this.layout, this._theme, surface.id);
    }
  }

  private shouldRender(layer: RenderLayer, from: RenderLayer): boolean {
    return layer >= from;
  }
}
