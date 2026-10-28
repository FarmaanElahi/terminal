import { AtlasEmitter } from "../util/events.js";
import type { AtlasEventMap } from "../util/events.js";
import type { Bar, RendererSize, Timeframe } from "../types.js";
import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_GRID,
} from "../ports/IChartRenderer.js";
import type { ChartState, IChartRenderer, RenderInvalidation } from "../ports/IChartRenderer.js";
import type { MarketDataFeed } from "../ports/MarketDataFeed.js";
import type { ScriptingEngine } from "../ports/ScriptingEngine.js";
import { DataController } from "../controller/DataController.js";
import { IndicatorHandleImpl } from "./IndicatorHandleImpl.js";
import type { IndicatorController, IndicatorHandle } from "./IndicatorHandleImpl.js";
import { IndicatorRegistry } from "./IndicatorRegistry.js";
import type { NativeIndicatorRecord } from "./IndicatorRegistry.js";
import { LiveSession } from "./LiveSession.js";
import { getNativeIndicator, registerAllNativeIndicators } from "../indicator/index.js";
import type { NativeIndicatorContext } from "../indicator/NativeIndicator.js";
import type { InputValue } from "../indicator/model/inputs.js";
import { ohlcvFromBars } from "../indicator/model/ohlcv.js";

const DEFAULT_TIMEFRAME: Timeframe = "1D";
const FULL_INVALIDATION: RenderInvalidation = RENDER_LAYER_ALL;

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
  private readonly indicators = new IndicatorRegistry();
  private readonly handles = new Map<string, IndicatorHandleImpl>();
  private readonly live: LiveSession;
  readonly dataController: DataController;
  private revision = 0;
  private readonly readyPromise: Promise<void>;
  private currentSymbol: string | null;
  private currentTimeframe: Timeframe;

  private _bars: readonly Bar[] = [];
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
    this.currentSymbol = options.symbol ?? null;
    this.currentTimeframe = options.timeframe ?? DEFAULT_TIMEFRAME;
    this.dataController = new DataController(feed, this);
    this.live = new LiveSession(
      feed,
      { symbol: this.currentSymbol ?? "", timeframe: this.currentTimeframe },
      (bar) => this.applyLiveBar(bar),
    );
    for (const engine of engines) this.engineByLanguage.set(engine.language, engine);
    registerAllNativeIndicators();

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
    this.currentSymbol = symbol;
    this.currentTimeframe = timeframe;
    const page = await this.feed.loadBars({ symbol, timeframe });
    this.setBars(page.bars);
    this.startLive();
    this.startNativeIndicators();
  }

  /** Add a native indicator by registered type. */
  addNativeIndicator(
    type: string,
    options: { inputs?: Record<string, InputValue> } = {},
  ): IndicatorHandle {
    const descriptor = getNativeIndicator(type);
    if (!descriptor) {
      throw new Error(`[atlas] no native indicator registered for "${type}".`);
    }
    if (!descriptor.multiInstance) {
      const existing = this.indicators.all().find((record) => record.type === type);
      if (existing) {
        const handle = this.handles.get(existing.id);
        if (handle) return handle;
      }
    }

    const id = this.indicators.nextId();
    const inputValues = {
      ...descriptor.defaultInputs(),
      ...(options.inputs ?? {}),
    };
    const handle = new IndicatorHandleImpl(id, descriptor.title, type, this);
    handle.setSchema(descriptor.inputsSchema());
    this.handles.set(id, handle);
    const record: NativeIndicatorRecord = {
      kind: "native",
      id,
      type,
      title: descriptor.title,
      descriptor,
      instance: descriptor.create(),
      inputValues,
      visible: true,
      started: false,
      revokeContext: null,
      output: null,
      layerData: null,
      status: "idle",
    };
    this.indicators.add(record);
    this.events.emit("indicator:added", { id, type });
    void this.startNativeIndicator(id);
    return handle;
  }

  indicatorHandles(): readonly IndicatorHandle[] {
    return [...this.handles.values()];
  }

  removeIndicator(id: string): void {
    const record = this.indicators.remove(id);
    if (!record) return;
    if (record.started) record.instance.stop();
    record.revokeContext?.();
    record.revokeContext = null;
    this.handles.delete(id);
    this.events.emit("indicator:removed", { id });
  }

  inputValuesOf(id: string): Record<string, InputValue> {
    return { ...(this.indicators.get(id)?.inputValues ?? {}) };
  }

  applyInputs(id: string, values: Record<string, InputValue>): void {
    const record = this.indicators.get(id);
    if (!record) return;
    record.inputValues = { ...record.inputValues, ...values };
    this.handles.get(id)?.emit("inputs", { values: { ...record.inputValues } });
    if (record.started && record.visible) record.instance.setInputs(record.inputValues);
    this.events.emit("indicator:inputs", { id });
  }

  setVisible(id: string, visible: boolean): void {
    const record = this.indicators.get(id);
    if (!record) return;
    record.visible = visible;
    this.handles.get(id)?.setVisibleState(visible);
    if (!record.started) {
      if (visible) void this.startNativeIndicator(id);
      return;
    }
    if (visible) record.instance.resume();
    else record.instance.suspend();
  }

  resize(size: RendererSize): void {
    if (this.destroyed) return;
    this.renderer.resize(size);
    this.render(FULL_INVALIDATION);
  }

  render(invalidation?: RenderInvalidation): void {
    if (this.destroyed) return;
    this.renderer.render(this.state(), invalidation);
  }

  emit<K extends keyof AtlasEventMap>(event: K, payload: AtlasEventMap[K]): void {
    this.events.emit(event, payload);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const record of this.indicators.all()) {
      if (record.started) record.instance.stop();
      record.revokeContext?.();
    }
    this.indicators.clear();
    this.handles.clear();
    this.live.stop();
    this.events.emit("destroy", {});
    this.events.clear();
    this.renderer.destroy();
  }

  private startLive(): void {
    if (!this.currentSymbol) return;
    this.live.update({
      symbol: this.currentSymbol,
      timeframe: this.currentTimeframe,
    });
    this.live.start();
  }

  private applyLiveBar(bar: Bar): void {
    if (this.destroyed) return;
    const bars = [...this._bars];
    const last = bars[bars.length - 1];
    if (last && bar.t < last.t) return;
    if (last && bar.t === last.t) bars[bars.length - 1] = bar;
    else bars.push(bar);
    this._bars = bars;
    this.render(RENDER_LAYER_GRID);
    this.pokeNatives();
    this.events.emit("bars:loaded", { bars });
  }

  private startNativeIndicators(): void {
    for (const record of this.indicators.all()) {
      if (!record.started && record.visible) void this.startNativeIndicator(record.id);
    }
  }

  private async startNativeIndicator(id: string): Promise<void> {
    await this.readyPromise;
    const record = this.indicators.get(id);
    if (!record || !record.visible || record.started || this.destroyed) return;

    let alive = true;
    record.revokeContext = () => {
      alive = false;
    };
    const handle = this.handles.get(id);
    const ctx: NativeIndicatorContext = {
      id,
      symbol: this.currentSymbol ?? "",
      timeframe: this.currentTimeframe,
      live: false,
      bars: () => ohlcvFromBars(this._bars),
      data: this.dataController,
      emit: (output) => {
        if (!alive) return;
        record.output = output;
        this.events.emit("indicator:output", { id, output });
      },
      pushData: (data) => {
        if (!alive) return;
        record.layerData = data;
        this.events.emit("indicator:data", { id, data });
      },
      setStatus: (status) => {
        if (!alive) return;
        record.status = status;
        handle?.emit("status", { status });
        this.events.emit("indicator:status", { id, status });
      },
    };

    try {
      record.instance.start(ctx, record.inputValues);
      record.started = true;
      handle?.emit("ready", {});
    } catch (error) {
      record.revokeContext?.();
      record.revokeContext = null;
      handle?.emit("error", {
        error: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }

  private pokeNatives(): void {
    for (const record of this.indicators.all()) {
      if (record.started && record.visible) record.instance.onBars();
    }
  }

  private async initialize(): Promise<void> {
    try {
      if (this.options.data) {
        this.setBars(this.options.data, true);
        this.startNativeIndicators();
        return;
      }
      if (!this.options.symbol) {
        this.setBars([], true);
        this.startNativeIndicators();
        return;
      }
      const page = await this.feed.loadBars({
        symbol: this.options.symbol,
        timeframe: this.options.timeframe ?? DEFAULT_TIMEFRAME,
      });
      this.setBars(page.bars, true);
      this.startLive();
      this.startNativeIndicators();
    } catch (error) {
      this.events.emit("error", { error: asError(error) });
    }
  }

  private setBars(bars: readonly Bar[], initial = false): void {
    if (this.destroyed) return;
    this._bars = bars;
    this.revision += 1;
    this.render(RENDER_LAYER_GRID);
    this.pokeNatives();
    this.events.emit("bars:loaded", { bars });
    if (initial) this.events.emit("ready", { bars });
  }

  private state(): ChartState {
    return {
      bars: this._bars,
      visibleRange: null,
      revision: this.revision,
    };
  }
}
