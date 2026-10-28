import { DataController } from "./core/controller/DataController.js";
import { DrawingsController } from "./core/controller/DrawingsController.js";
import { IndicatorController } from "./core/controller/IndicatorController.js";
import { EngineOrchestrator } from "./core/engine/EngineOrchestrator.js";
import type { AtlasEventMap, Unsubscribe } from "./core/util/events.js";
import type { IChartRenderer } from "./core/ports/IChartRenderer.js";
import type { MarketDataFeed } from "./core/ports/MarketDataFeed.js";
import type { MarketDataProvider } from "./core/ports/MarketDataProvider.js";
import { PaneController } from "./core/controller/PaneController.js";
import { RendererController } from "./core/controller/RendererController.js";
import { ReplayController } from "./core/controller/ReplayController.js";
import type { ScriptingEngine } from "./core/ports/ScriptingEngine.js";
import type { AtlasTheme, Bar, RendererSize, Timeframe } from "./core/types.js";
import { isProviderFeed, MultiProviderFeed } from "./data/feed/MultiProviderFeed.js";
import { NativeRenderer } from "./render/native/NativeRenderer.js";
import { resolveElement } from "./ui/dom.js";

type AtlasEventSource = "engine" | "renderer";
const EVENT_SOURCES: Partial<Record<keyof AtlasEventMap, AtlasEventSource>> = {
  "theme:changed": "renderer",
};

/** User-facing construction options. */
export interface AtlasOptions {
  /** Provider-qualified symbol, e.g. `binance:BTCUSDT`. */
  symbol?: string;
  timeframe?: Timeframe;
  theme?: AtlasTheme;
  /** Offline bars. When present, the feed is not asked for an initial load. */
  data?: readonly Bar[];
}

/** Optional dependency overrides: ports, engines, and test doubles. */
export interface AtlasDeps {
  renderer?: IChartRenderer;
  dataFeed?: MarketDataFeed;
  /** Providers registered before the first symbol load. */
  providers?: Readonly<Record<string, MarketDataProvider>>;
  engines?: readonly ScriptingEngine[];
}

/**
 * The public chart widget. It is a composition root: it creates the default
 * ports, hands them to the engine, and exposes the feature controls. It owns no
 * chart math and paints nothing itself.
 */
export class Atlas {
  private readonly element: HTMLElement;
  private readonly orchestrator: EngineOrchestrator;
  private readonly rendererController: RendererController;
  private readonly dataController: DataController;
  private readonly indicatorController: IndicatorController;
  private readonly paneController: PaneController;
  private readonly drawingsController: DrawingsController;
  private readonly replayController: ReplayController;
  private readonly rendererPort: IChartRenderer;

  constructor(
    container: HTMLElement | string,
    options: AtlasOptions = {},
    deps: AtlasDeps = {},
  ) {
    const element = resolveElement(container);
    this.element = element;
    const renderer = deps.renderer ?? new NativeRenderer();
    this.rendererPort = renderer;
    renderer.mount(element);
    renderer.setTheme(options.theme ?? "dark");
    renderer.resize(rendererSize(element));
    const feed = deps.dataFeed ?? new MultiProviderFeed();
    if (isProviderFeed(feed) && deps.providers) {
      for (const [name, provider] of Object.entries(deps.providers)) {
        feed.registerProvider(name, provider);
      }
    }
    this.orchestrator = new EngineOrchestrator(
      renderer,
      feed,
      deps.engines ?? [],
      options,
    );
    this.orchestrator.resize(rendererSize(element));
    this.rendererController = new RendererController(renderer);
    this.dataController = this.orchestrator.dataController;
    this.indicatorController = new IndicatorController(this.orchestrator);
    this.paneController = new PaneController(this.orchestrator);
    this.drawingsController = new DrawingsController(this.orchestrator);
    this.replayController = new ReplayController(this.orchestrator);
    this.rendererPort.setDrawingPointerHandler?.((event) =>
      this.drawingsController.handlePointer(event),
    );
    this.rendererPort.setDrawingTextEditHandler?.((event) =>
      this.drawingsController.handleTextEdit(event),
    );
  }

  get renderer(): RendererController {
    return this.rendererController;
  }

  get data(): DataController {
    return this.dataController;
  }

  get indicators(): IndicatorController {
    return this.indicatorController;
  }

  get panes(): PaneController {
    return this.paneController;
  }

  get drawings(): DrawingsController {
    return this.drawingsController;
  }

  get replay(): ReplayController {
    return this.replayController;
  }

  get engines(): readonly ScriptingEngine[] {
    return this.orchestrator.engines;
  }

  registerEngine(engine: ScriptingEngine): this {
    this.orchestrator.registerEngine(engine);
    return this;
  }

  ready(): Promise<void> {
    return this.orchestrator.ready();
  }

  on<K extends keyof AtlasEventMap>(
    event: K,
    handler: (payload: AtlasEventMap[K]) => void,
  ): Unsubscribe {
    if (EVENT_SOURCES[event] === "renderer") {
      return this.rendererPort.on(event as any, handler as any);
    }
    return this.orchestrator.events.on(event, handler);
  }

  resize(): void {
    this.orchestrator.resize(rendererSize(this.element));
  }

  destroy(): void {
    this.rendererPort.setDrawingPointerHandler?.(null);
    this.rendererPort.setDrawingTextEditHandler?.(null);
    this.orchestrator.destroy();
  }
}

function rendererSize(element: HTMLElement): RendererSize {
  const value = (globalThis as { devicePixelRatio?: unknown }).devicePixelRatio;
  const dpr = typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
  return {
    width: Math.max(1, element.clientWidth || 1),
    height: Math.max(1, element.clientHeight || 1),
    dpr,
  };
}
