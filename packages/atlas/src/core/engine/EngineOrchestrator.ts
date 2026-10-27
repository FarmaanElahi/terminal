import { AtlasEmitter } from "../util/events.js";
import type { AtlasEventMap } from "../util/events.js";
import type { Bar, RendererSize, Timeframe } from "../types.js";
import type { IChartRenderer, RenderInvalidation, RenderScene } from "../ports/IChartRenderer.js";
import { SceneBuilder } from "../scene/SceneBuilder.js";
import type { MarketDataFeed } from "../ports/MarketDataFeed.js";
import type { ScriptingEngine } from "../ports/ScriptingEngine.js";

const DEFAULT_TIMEFRAME: Timeframe = "1D";
const FULL_INVALIDATION: RenderInvalidation = {
  grid: true,
  data: true,
  drawings: true,
  overlay: true,
};

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/** The engine's own input shape; the public AtlasOptions is structurally compatible. */
export interface EngineOptions {
  symbol?: string;
  timeframe?: Timeframe;
  data?: readonly Bar[];
}

/**
 * The one coordinator. It owns the chart's state and talks to the ports; it
 * never imports a concrete renderer or feed.
 */
export class EngineOrchestrator {
  readonly events = new AtlasEmitter<AtlasEventMap>();

  private readonly renderer: IChartRenderer;
  private readonly feed: MarketDataFeed;
  private readonly options: EngineOptions;
  private readonly engineByLanguage = new Map<string, ScriptingEngine>();
  private readonly sceneBuilder = new SceneBuilder();
  private revision = 0;
  private readonly readyPromise: Promise<void>;

  private _bars: readonly Bar[] = [];
  private size: RendererSize = { width: 1, height: 1, dpr: 1 };
  private destroyed = false;

  constructor(
    renderer: IChartRenderer,
    feed: MarketDataFeed,
    engines: readonly ScriptingEngine[],
    options: EngineOptions,
  ) {
    this.renderer = renderer;
    this.feed = feed;
    this.options = options;
    for (const engine of engines) this.engineByLanguage.set(engine.language, engine);

    this.render();
    // Start after construction so hosts can subscribe to `ready` first.
    this.readyPromise = Promise.resolve().then(() => this.initialize());
  }

  get bars(): readonly Bar[] {
    return this._bars;
  }

  get marketDataFeed(): MarketDataFeed {
    return this.feed;
  }

  get engines(): readonly ScriptingEngine[] {
    return [...this.engineByLanguage.values()];
  }

  ready(): Promise<void> {
    return this.readyPromise;
  }

  registerEngine(engine: ScriptingEngine): this {
    this.engineByLanguage.set(engine.language, engine);
    return this;
  }

  async load(symbol: string, timeframe: Timeframe = this.options.timeframe ?? DEFAULT_TIMEFRAME): Promise<void> {
    const page = await this.feed.loadBars({ symbol, timeframe });
    this.setBars(page.bars);
  }

  resize(size: RendererSize): void {
    if (this.destroyed) return;
    this.size = size;
    this.renderer.resize(size);
    this.render(FULL_INVALIDATION);
  }

  render(invalidation?: RenderInvalidation): void {
    if (this.destroyed) return;
    this.renderer.render(this.scene(), invalidation);
  }

  emit<K extends keyof AtlasEventMap>(event: K, payload: AtlasEventMap[K]): void {
    this.events.emit(event, payload);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.events.emit("destroy", {});
    this.events.clear();
    this.renderer.destroy();
  }

  private async initialize(): Promise<void> {
    try {
      if (this.options.data) {
        this.setBars(this.options.data, true);
        return;
      }
      if (!this.options.symbol) {
        this.setBars([], true);
        return;
      }
      const page = await this.feed.loadBars({
        symbol: this.options.symbol,
        timeframe: this.options.timeframe ?? DEFAULT_TIMEFRAME,
      });
      this.setBars(page.bars, true);
    } catch (error) {
      this.events.emit("error", { error: asError(error) });
    }
  }

  private setBars(bars: readonly Bar[], initial = false): void {
    if (this.destroyed) return;
    this._bars = bars;
    this.revision += 1;
    this.render({ data: true, overlay: true });
    this.events.emit("bars:loaded", { bars });
    if (initial) this.events.emit("ready", { bars });
  }

  private scene(): RenderScene {
    return this.sceneBuilder.build({
      bars: this._bars,
      visibleRange: null,
      size: this.size,
      revision: this.revision,
    });
  }
}
