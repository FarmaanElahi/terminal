import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_GRID,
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

/** Bottom-to-top. Invalidation expands upward from the first dirty entry. */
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
 * schedules only the dirty layers and hands each one to the backend.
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
  private readonly layers = new Map<RenderLayer, RenderSurface>();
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
      this.layers.set(layer, surface);
    });
    this.layout = computeChartLayout(size.width, size.height);
  }

  resize(size: RendererSize): void {
    for (const surface of this.layers.values()) {
      this.backend.resizeSurface(surface, size);
    }
    this.layout = computeChartLayout(size.width, size.height);
  }

  render(state: ChartState, invalidation?: RenderInvalidation): void {
    this.lastState = state;
    for (const layer of dirtyLayers(invalidation)) {
      this.scheduler.schedule(layer);
    }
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
    for (const surface of this.layers.values()) {
      this.backend.destroySurface(surface);
    }
    this.layers.clear();
    this.events.clear();
  }

  private renderFrame(dirty: ReadonlySet<RenderLayer>): void {
    const state = this.lastState;
    if (!state || !this.layout) return;
    const scene = this.sceneBuilder.build(state);
    for (const layer of LAYERS) {
      if (!dirty.has(layer)) continue;
      const surface = this.layers.get(layer);
      if (surface) {
        this.backend.render(surface, scene, this.layout, this._theme, layer);
      }
    }
  }
}

/**
 * Expand an invalidation mask upward. The lowest dirty layer repaints, and so
 * does every layer above it, so a lower-layer change can never leave an upper
 * layer stale. The overlay is therefore always repainted when anything is dirty.
 */
function dirtyLayers(invalidation?: RenderInvalidation): readonly RenderLayer[] {
  if (invalidation === undefined) return LAYERS;
  const firstDirty = LAYERS.findIndex((layer) => (invalidation & layer) !== 0);
  return firstDirty === -1 ? [] : LAYERS.slice(firstDirty);
}
