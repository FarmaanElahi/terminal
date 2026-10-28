import { AtlasEmitter } from "../util/events.js";
import type { AtlasEventMap } from "../util/events.js";
import type { Bar, RendererSize, Timeframe } from "../types.js";
import {
  RENDER_LAYER_ALL,
  RENDER_LAYER_GRID,
} from "../ports/IChartRenderer.js";
import type {
  ChartState,
  IChartRenderer,
  RendererLayout,
  RenderInvalidation,
} from "../ports/IChartRenderer.js";
import type { MarketDataFeed } from "../ports/MarketDataFeed.js";
import type {
  ExecutionHandlers,
  ExecutionSession,
  PreparedScript,
  ScriptIndicatorMeta,
  ScriptReference,
  ScriptingEngine,
} from "../ports/ScriptingEngine.js";
import { mergeScriptInputs } from "../ports/ScriptingEngine.js";
import { DataController } from "../controller/DataController.js";
import { IndicatorHandleImpl } from "./IndicatorHandleImpl.js";
import type { IndicatorController, IndicatorHandle } from "./IndicatorHandleImpl.js";
import { IndicatorRegistry } from "./IndicatorRegistry.js";
import type { NativeIndicatorRecord } from "./IndicatorRegistry.js";
import { getNativeIndicator, registerAllNativeIndicators } from "../indicator/index.js";
import type { NativeIndicatorContext } from "../indicator/NativeIndicator.js";
import type { InputValue } from "../indicator/model/inputs.js";
import { ohlcvFromBars } from "../indicator/model/ohlcv.js";
import type { NativeIndicatorOutput } from "../indicator/NativeIndicator.js";
import type { DrawingScene } from "../drawing/types.js";

const DEFAULT_TIMEFRAME: Timeframe = "1D";
const FULL_INVALIDATION: RenderInvalidation = RENDER_LAYER_ALL;

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

interface ScriptIndicatorRecord {
  readonly kind: "script";
  readonly id: string;
  readonly language: string;
  title: string;
  readonly prepared: PreparedScript;
  readonly engine: ScriptingEngine;
  inputValues: Record<string, InputValue>;
  visible: boolean;
  started: boolean;
  session: ExecutionSession | null;
  output: NativeIndicatorOutput | null;
  meta: ScriptIndicatorMeta;
  renderHandle: import("../indicator/renderer.js").RendererIndicatorHandle | null;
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
  private readonly scripts = new Map<string, ScriptIndicatorRecord>();
  private readonly handles = new Map<string, IndicatorHandleImpl>();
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
      renderHandle: null,
    };
    this.indicators.add(record);
    this.events.emit("indicator:added", { id, type });
    void this.startNativeIndicator(id);
    return handle;
  }

  /** Add a script indicator through a registered scripting engine. */
  async addScriptIndicator(
    language: string,
    reference: ScriptReference,
    options: { inputs?: Record<string, InputValue> } = {},
  ): Promise<IndicatorHandle> {
    const engine = this.engineByLanguage.get(language);
    if (!engine) throw new Error(`[atlas] no scripting engine registered for "${language}".`);
    const id = this.indicators.nextId(language === "pine" ? "pine" : "script");
    const prepared = await engine.prepare(reference, id);
    const inputValues = mergeScriptInputs(prepared.inputs, options.inputs);
    const handle = new IndicatorHandleImpl(id, prepared.meta.title, language, this);
    handle.setSchema(prepared.inputs);
    const record: ScriptIndicatorRecord = {
      kind: "script",
      id,
      language,
      title: prepared.meta.title,
      prepared,
      engine,
      inputValues,
      visible: true,
      started: false,
      session: null,
      output: null,
      meta: prepared.meta,
      renderHandle: null,
    };
    this.scripts.set(id, record);
    this.handles.set(id, handle);
    this.events.emit("indicator:added", { id, type: language });
    void this.startScriptIndicator(id);
    return handle;
  }

  indicatorHandles(): readonly IndicatorHandle[] {
    return [...this.handles.values()];
  }

  /** Current renderer-owned pane layout, when the renderer exposes one. */
  rendererLayout(): RendererLayout | null {
    return this.renderer.getLayout?.() ?? null;
  }

  setDrawingScene(scene: DrawingScene): void {
    this.renderer.setDrawingScene?.(scene);
  }

  removeIndicator(id: string): void {
    const script = this.scripts.get(id);
    if (script) {
      script.session?.stop();
      script.session = null;
      script.started = false;
      if (script.renderHandle) this.renderer.removeIndicator?.(script.renderHandle);
      script.renderHandle = null;
      this.scripts.delete(id);
      this.handles.delete(id);
      this.events.emit("indicator:removed", { id });
      return;
    }
    const record = this.indicators.remove(id);
    if (!record) return;
    if (record.started) record.instance.stop();
    record.revokeContext?.();
    record.revokeContext = null;
    if (record.renderHandle) this.renderer.removeIndicator?.(record.renderHandle);
    record.renderHandle = null;
    this.handles.delete(id);
    this.events.emit("indicator:removed", { id });
  }

  inputValuesOf(id: string): Record<string, InputValue> {
    return {
      ...(this.indicators.get(id)?.inputValues ?? this.scripts.get(id)?.inputValues ?? {}),
    };
  }

  applyInputs(id: string, values: Record<string, InputValue>): void {
    const script = this.scripts.get(id);
    if (script) {
      script.inputValues = { ...script.inputValues, ...values };
      this.handles.get(id)?.emit("inputs", { values: { ...script.inputValues } });
      if (script.started && script.visible) script.session?.update(script.inputValues);
      this.events.emit("indicator:inputs", { id });
      return;
    }
    const record = this.indicators.get(id);
    if (!record) return;
    record.inputValues = { ...record.inputValues, ...values };
    this.handles.get(id)?.emit("inputs", { values: { ...record.inputValues } });
    if (record.started && record.visible) record.instance.setInputs(record.inputValues);
    this.events.emit("indicator:inputs", { id });
  }

  setVisible(id: string, visible: boolean): void {
    const script = this.scripts.get(id);
    if (script) {
      script.visible = visible;
      this.handles.get(id)?.setVisibleState(visible);
      if (!visible) {
        script.session?.stop();
        script.session = null;
        script.started = false;
        if (script.renderHandle) this.renderer.removeIndicator?.(script.renderHandle);
        script.renderHandle = null;
      } else if (!script.started) {
        void this.startScriptIndicator(id);
      }
      return;
    }
    const record = this.indicators.get(id);
    if (!record) return;
    record.visible = visible;
    this.handles.get(id)?.setVisibleState(visible);
    if (!visible && record.renderHandle) {
      this.renderer.removeIndicator?.(record.renderHandle);
      record.renderHandle = null;
    }
    if (!record.started) {
      if (visible) void this.startNativeIndicator(id);
      return;
    }
    if (visible) {
      record.instance.resume();
      if (!record.renderHandle && record.output) {
        record.renderHandle = this.renderer.mountIndicator?.({
          id,
          title: record.title,
          overlay: record.descriptor.overlay,
          paneHint: record.descriptor.paneHint,
          output: record.output,
        }) ?? null;
      }
    } else {
      record.instance.suspend();
    }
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
      if (record.renderHandle) this.renderer.removeIndicator?.(record.renderHandle);
      record.renderHandle = null;
    }
    for (const script of this.scripts.values()) {
      script.session?.stop();
      script.session = null;
      if (script.renderHandle) this.renderer.removeIndicator?.(script.renderHandle);
      script.renderHandle = null;
    }
    this.scripts.clear();
    this.indicators.clear();
    this.handles.clear();
    this.events.emit("destroy", {});
    this.events.clear();
    this.renderer.destroy();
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
        if (record.renderHandle) {
          this.renderer.updateIndicator?.(record.renderHandle, output);
        } else {
          record.renderHandle = this.renderer.mountIndicator?.({
            id,
            title: record.title,
            overlay: record.descriptor.overlay,
            paneHint: record.descriptor.paneHint,
            output,
          }) ?? null;
        }
        this.events.emit("indicator:output", { id, output });
      },
      pushData: (data) => {
        if (!alive) return;
        record.layerData = data;
        this.renderer.setNativeData?.(record.type, data);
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

  private async startScriptIndicator(id: string): Promise<void> {
    await this.readyPromise;
    const record = this.scripts.get(id);
    if (!record || !record.visible || record.started || this.destroyed) return;
    const handle = this.handles.get(id);
    const applyOutput = (
      output: NativeIndicatorOutput,
      meta: ScriptIndicatorMeta,
    ): void => {
      record.output = output;
      record.meta = meta;
      record.title = meta.title;
      if (handle) handle.title = meta.title;
      if (record.renderHandle) {
        this.renderer.updateIndicator?.(record.renderHandle, output);
      } else {
        record.renderHandle = this.renderer.mountIndicator?.({
          id,
          title: meta.title,
          overlay: meta.overlay,
          paneHint: meta.overlay ? "price" : "new",
          output,
        }) ?? null;
      }
      this.events.emit("indicator:output", { id, output });
    };
    const handlers: ExecutionHandlers = {
      onOutput: applyOutput,
      onWarning: (warning) => {
        this.events.emit("indicator:warning", { id, warning });
      },
      onAlert: (alert) => {
        this.events.emit("indicator:alert", { id, alert });
      },
      onError: (error) => {
        record.started = false;
        record.session = null;
        handle?.emit("error", { error });
        this.events.emit("error", { error });
      },
      onDone: () => {
        handle?.emit("status", { status: "idle" });
        this.events.emit("indicator:status", { id, status: "idle" });
      },
    };
    try {
      record.session = record.engine.execute(
        {
          prepared: record.prepared,
          market: {
            symbol: this.currentSymbol ?? "",
            timeframe: this.currentTimeframe,
          },
          bars: this._bars,
          getBars: () => this._bars,
          fetchSeries: async (symbol, timeframe, range) => {
            const page = await this.feed.loadBars({
              symbol,
              timeframe,
              ...(range.from !== undefined ? { from: range.from } : {}),
              ...(range.to !== undefined ? { to: range.to } : {}),
              ...(range.limit !== undefined ? { count: range.limit } : {}),
            });
            return page.bars;
          },
          inputs: record.inputValues,
          mode: "live",
          historyState: "complete",
        },
        handlers,
      );
      record.started = true;
      handle?.emit("ready", {});
    } catch (error) {
      record.started = false;
      record.session = null;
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

  private pokeScripts(): void {
    for (const record of this.scripts.values()) {
      if (!record.visible) continue;
      if (!record.started) void this.startScriptIndicator(record.id);
      else record.session?.notifyBars("complete");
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
    this.pokeScripts();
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
