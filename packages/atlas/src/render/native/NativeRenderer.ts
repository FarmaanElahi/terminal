import type {
  ChartState,
  RendererLayout,
  IChartRenderer,
  RendererCapabilities,
  RendererEventMap,
  RendererFrame,
  RendererStats,
  RenderInvalidation,
} from "../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../core/types.js";
import { AtlasEmitter } from "../../core/util/events.js";
import { Canvas2DBackend } from "./backend/Canvas2DBackend.js";
import { paintAxes } from "./painters/axes.js";
import { paintCandles } from "./painters/candles.js";
import { paintGrid } from "./painters/grid.js";
import { createProjection } from "./painters/projection.js";
import { computeChartLayout } from "./layout.js";
import { SceneBuilder } from "./scene/SceneBuilder.js";
import { NATIVE_THEMES } from "./theme.js";
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function devicePixelRatio(): number {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Native chart renderer. It composes surfaces and painters; it never touches a
 * CanvasRenderingContext2D directly. The backend owns the graphics API.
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
  private surface: RenderSurface | null = null;
  private _theme: AtlasTheme = "dark";
  private lastState: ChartState | null = null;
  private layout: RendererLayout | null = null;
  private frames = 0;
  private lastFrameMs = 0;

  constructor(backend: IRenderBackend = new Canvas2DBackend()) {
    this.backend = backend;
  }

  mount(container: HTMLElement): void {
    const size: RendererSize = {
      width: Math.max(1, container.clientWidth || 1),
      height: Math.max(1, container.clientHeight || 1),
      dpr: devicePixelRatio(),
    };
    this.surface = this.backend.createSurface("chart", container, size);
    this.layout = computeChartLayout(size.width, size.height);
  }

  resize(size: RendererSize): void {
    if (!this.surface) return;
    this.backend.resizeSurface(this.surface, size);
    this.layout = computeChartLayout(size.width, size.height);
  }

  render(state: ChartState, invalidation?: RenderInvalidation): RendererFrame {
    this.lastState = state;
    const scene = this.sceneBuilder.build(state);
    const started = now();
    const dirty =
      invalidation === undefined ||
      invalidation.grid === true ||
      invalidation.data === true ||
      invalidation.drawings === true ||
      invalidation.overlay === true;
    if (this.surface && dirty) {
      const theme = NATIVE_THEMES[this._theme];
      this.backend.begin(this.surface);
      this.backend.clear(theme.background);
      const layout = this.layout;
      const projection = layout ? createProjection(scene, layout) : null;
      if (layout && projection) {
        paintGrid(this.backend, layout, projection, theme);
        paintCandles(this.backend, scene, layout, projection, theme);
        paintAxes(this.backend, layout, projection, theme);
      }
      this.backend.end();
    }
    this.frames += 1;
    this.lastFrameMs = now() - started;
    const frame = {
      frame: this.frames,
      durationMs: this.lastFrameMs,
      painted: ["grid", "data", "axes"],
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
    if (this.lastState) this.render(this.lastState);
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
      paintedLayers: ["background"],
    };
  }

  destroy(): void {
    if (this.surface) this.backend.destroySurface(this.surface);
    this.surface = null;
    this.events.clear();
  }
}
