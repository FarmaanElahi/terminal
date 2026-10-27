import type {
  RenderScene,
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
import type { IRenderBackend, RenderSurface } from "./backend/IRenderBackend.js";

const BACKGROUND: Record<AtlasTheme, string> = {
  dark: "#0C1116",
  light: "#FFFFFF",
};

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
    axes: false,
    series: false,
    studies: false,
    drawings: false,
    alerts: false,
    crosshair: false,
    hitTesting: false,
    labels: false,
  };

  private readonly backend: IRenderBackend;
  private readonly events = new AtlasEmitter<RendererEventMap>();
  private surface: RenderSurface | null = null;
  private _theme: AtlasTheme = "dark";
  private lastScene: RenderScene | null = null;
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
  }

  resize(size: RendererSize): void {
    if (!this.surface) return;
    this.backend.resizeSurface(this.surface, size);
  }

  render(scene: RenderScene, invalidation?: RenderInvalidation): RendererFrame {
    this.lastScene = scene;
    const started = now();
    const dirty =
      invalidation === undefined ||
      invalidation.grid === true ||
      invalidation.data === true ||
      invalidation.drawings === true ||
      invalidation.overlay === true;
    if (this.surface && dirty) {
      this.backend.begin(this.surface);
      this.backend.clear(BACKGROUND[this._theme]);
      this.backend.end();
    }
    this.frames += 1;
    this.lastFrameMs = now() - started;
    const frame = {
      frame: this.frames,
      durationMs: this.lastFrameMs,
      painted: ["background"],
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
    if (this.lastScene) this.render(this.lastScene);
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
