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
import { computeChartLayout } from "./layout.js";
import { SceneBuilder } from "./scene/SceneBuilder.js";
import { Scheduler } from "./scheduler.js";

/** Bottom-to-top. A repaint starts at the lowest dirty layer and continues up. */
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
 * repaints from the lowest dirty layer upward and hands each layer to the
 * backend.
 */
export class NativeRenderer implements IChartRenderer {
  readonly name = "native";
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
  private readonly sceneBuilder = new SceneBuilder();
  /** Indexed by layer number; slot 0 is unused because 0 means no layer. */
  private readonly layers: RenderSurface[] = [];
  private readonly scheduler = new Scheduler<RenderLayer>((layers) => {
    this.renderFrame(layers);
  });
  private _theme: AtlasTheme = "dark";
  private lastState: ChartState | null = null;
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
    LAYERS.forEach((layer, index) => {
      const surface = this.backend.createSurface(layer, container, size);
      surface.canvas.style.zIndex = String(index + 1);
      surface.canvas.style.pointerEvents =
        layer === RENDER_LAYER_OVERLAY ? "auto" : "none";
      this.layers[layer] = surface;
    });
    this.layout = computeChartLayout(size.width, size.height);
  }

  resize(size: RendererSize): void {
    for (const layer of LAYERS) {
      const surface = this.layers[layer];
      if (surface) this.backend.resizeSurface(surface, size);
    }
    this.layout = computeChartLayout(size.width, size.height);
  }

  render(state: ChartState, invalidation: RenderInvalidation = RENDER_LAYER_ALL): void {
    this.lastState = state;
    if (invalidation === RENDER_LAYER_NONE) return;
    this.scheduler.schedule(invalidation);
  }

  /** Paint the scheduled layers immediately. Useful for tests and forced frames. */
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
    this.scheduler.cancel();
    for (const layer of LAYERS) {
      const surface = this.layers[layer];
      if (surface) this.backend.destroySurface(surface);
    }
    this.layers.length = 0;
    this.events.clear();
  }

  private renderFrame(dirty: ReadonlySet<RenderLayer>): void {
    const state = this.lastState;
    if (!state || !this.layout) return;
    const from = Math.min(...dirty);
    const scene = this.sceneBuilder.build(state);
    for (const layer of LAYERS) {
      if (layer < from) continue;
      const surface = this.layers[layer];
      if (surface) {
        this.backend.render(surface, scene, this.layout, this._theme, layer);
      }
    }
  }
}
