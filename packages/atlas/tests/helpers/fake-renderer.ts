import type {
  RenderScene,
  IChartRenderer,
  RendererCapabilities,
  RendererEventMap,
  RendererFrame,
  RenderInvalidation,
} from "../../src/core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../src/core/types.js";
import { AtlasEmitter } from "../../src/core/util/events.js";

export class FakeRenderer implements IChartRenderer {
  readonly name = "fake";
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

  container: HTMLElement | null = null;
  readonly scenes: RenderScene[] = [];
  readonly invalidations: Array<RenderInvalidation | undefined> = [];
  readonly sizes: RendererSize[] = [];
  mounts = 0;
  destroys = 0;
  private _theme: AtlasTheme = "dark";
  private frames = 0;
  private readonly events = new AtlasEmitter<RendererEventMap>();

  mount(container: HTMLElement): void {
    this.container = container;
    this.mounts += 1;
  }

  resize(size: RendererSize): void {
    this.sizes.push(size);
  }

  render(scene: RenderScene, invalidation?: RenderInvalidation): RendererFrame {
    this.scenes.push(scene);
    this.invalidations.push(invalidation);
    this.frames += 1;
    const frame = { frame: this.frames, durationMs: 0, painted: ["fake"] };
    this.events.emit("frame", frame);
    return frame;
  }

  get theme(): AtlasTheme {
    return this._theme;
  }

  setTheme(theme: AtlasTheme): void {
    if (this._theme === theme) return;
    this._theme = theme;
    this.events.emit("theme:changed", { theme });
  }

  on<K extends keyof RendererEventMap>(
    event: K,
    handler: (payload: RendererEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  destroy(): void {
    this.destroys += 1;
    this.events.clear();
  }
}
