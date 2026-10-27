import type {
  ChartState,
  IChartRenderer,
  RenderInvalidation,
  RenderLayer,
  RendererCapabilities,
  RendererEventMap,
  RendererFrame,
  RendererLayout,
  RendererStats,
} from "../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../core/types.js";
import { AtlasEmitter } from "../../core/util/events.js";
import { Canvas2DBackend } from "./backend/Canvas2DBackend.js";
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";
import { computeChartLayout } from "./layout.js";
import { SceneBuilder } from "./scene/SceneBuilder.js";

const LAYERS: readonly RenderLayer[] = ["grid", "data", "drawings", "overlay"];
const ALL: RenderInvalidation = {
  grid: true,
  data: true,
  drawings: true,
  overlay: true,
};

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function devicePixelRatio(): number {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

function requestFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === "function") {
    return requestAnimationFrame(() => callback());
  }
  return setTimeout(callback, 16) as unknown as number;
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
  else clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
}

/**
 * Native chart renderer. It owns the layer stack and the rAF scheduler. It
 * builds the scene from state and hands one dirty layer at a time to the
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
  private readonly layers = new Map<RenderLayer, RenderSurface>();
  private _theme: AtlasTheme = "dark";
  private lastState: ChartState | null = null;
  private layout: RendererLayout | null = null;
  private pendingState: ChartState | null = null;
  private pendingInvalidation: RenderInvalidation = {};
  private scheduled = 0;
  private frames = 0;
  private lastFrameMs = 0;
  private lastPainted: readonly RenderLayer[] = [];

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
      surface.canvas.style.pointerEvents = layer === "overlay" ? "auto" : "none";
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

  render(state: ChartState, invalidation?: RenderInvalidation): RendererFrame {
    this.lastState = state;
    this.pendingState = state;
    this.mergeInvalidation(invalidation);
    this.schedule();
    return {
      frame: this.frames,
      durationMs: 0,
      painted: [],
    };
  }

  /** Paint the pending frame immediately. Useful for tests and forced frames. */
  flush(): RendererFrame | null {
    const state = this.pendingState;
    if (!state || !this.layout) return null;
    const invalidation = this.pendingInvalidation;
    this.pendingState = null;
    this.pendingInvalidation = {};

    const scene = this.sceneBuilder.build(state);
    const started = now();
    const painted: RenderLayer[] = [];
    for (const layer of dirtyLayers(invalidation)) {
      const surface = this.layers.get(layer);
      if (!surface) continue;
      this.backend.render(surface, scene, this.layout, this._theme, layer);
      painted.push(layer);
    }

    this.frames += 1;
    this.lastFrameMs = now() - started;
    this.lastPainted = painted;
    const frame = {
      frame: this.frames,
      durationMs: this.lastFrameMs,
      painted,
    };
    this.events.emit("frame", frame);
    return frame;
  }

  get theme(): AtlasTheme {
    return this._theme;
  }

  setTheme(theme: AtlasTheme): void {
    if (this._theme === theme) return;
    this._theme = theme;
    if (this.lastState) this.render(this.lastState, ALL);
    this.events.emit("theme:changed", { theme });
  }

  on<K extends keyof RendererEventMap>(
    event: K,
    handler: (payload: RendererEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  stats(): RendererStats {
    return {
      frames: this.frames,
      lastFrameMs: this.lastFrameMs,
      paintedLayers: this.lastPainted,
    };
  }

  destroy(): void {
    if (this.scheduled) cancelFrame(this.scheduled);
    this.scheduled = 0;
    for (const surface of this.layers.values()) {
      this.backend.destroySurface(surface);
    }
    this.layers.clear();
    this.events.clear();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = requestFrame(() => {
      this.scheduled = 0;
      this.flush();
    });
  }

  private mergeInvalidation(invalidation?: RenderInvalidation): void {
    if (!invalidation) {
      this.pendingInvalidation = ALL;
      return;
    }
    this.pendingInvalidation = {
      grid: this.pendingInvalidation.grid === true || invalidation.grid === true,
      data: this.pendingInvalidation.data === true || invalidation.data === true,
      drawings:
        this.pendingInvalidation.drawings === true || invalidation.drawings === true,
      overlay:
        this.pendingInvalidation.overlay === true || invalidation.overlay === true,
    };
  }
}

function dirtyLayers(invalidation: RenderInvalidation): readonly RenderLayer[] {
  const layers: RenderLayer[] = [];
  if (invalidation.grid) layers.push("grid");
  if (invalidation.data) layers.push("data");
  if (invalidation.drawings) layers.push("drawings");
  if (invalidation.overlay) layers.push("overlay");
  return layers;
}
