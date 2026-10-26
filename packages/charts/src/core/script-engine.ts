/**
 * Language-agnostic scripting-engine boundary.
 *
 * The chart owns bars, symbol/timeframe/session, visible range, and rendering.
 * An engine owns source preparation and execution for one language. Engines
 * never fetch the primary series; secondary series go through the host-provided
 * `fetchSeries` gateway. This keeps the chart core independent of any concrete
 * runtime and makes the adapter a separate deployment/licensing unit.
 *
 * The shape intentionally mirrors reference model's public ScriptingEngine port:
 * prepare() is data-free and async; execute() returns a session synchronously
 * and streams models through handlers. Only the neutral model vocabulary is
 * Atlas-specific.
 */

import type { Bar, ChartType, SymbolInfo, Timeframe } from "./types.js";
import type { StudyOutputDraft } from "./study-model/types.js";
import type { StudySchema } from "./study-types.js";

/** Stable language id used to select an engine, e.g. "javascript" or "pine". */
export type ScriptLanguage = string;

/** Stable reference to source held by an engine or host library. */
export interface ScriptReference {
  engine: ScriptLanguage;
  scriptId: string;
  /** Source/library revision used to invalidate prepared artifacts. */
  revision?: string;
}

/** An input value in the neutral engine schema. */
export type InputValue = number | string | boolean;
export type Inputs = Record<string, InputValue>;

export type InputType =
  | "int"
  | "float"
  | "bool"
  | "string"
  | "source"
  | "color"
  | "price"
  | "time"
  | "session"
  | "timeframe"
  | "symbol"
  | "text_area";

export interface InputDisplay {
  title?: string;
  tooltip?: string;
  group?: string;
  options?: Readonly<Record<string, string>>;
}

export interface InputCondition {
  key: string;
  equals?: InputValue;
  anyOf?: readonly InputValue[];
}

export type InputWhen = InputCondition | readonly InputCondition[];

/** Neutral input schema; engines map their language's inputs onto this. */
export interface InputSchema {
  key: string;
  title: string;
  type: InputType;
  defval: InputValue;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
  group?: string;
  inline?: string;
  tab?: string;
  when?: InputWhen;
  tooltip?: string;
  display?: InputDisplay;
}

/** Declaration metadata extracted from a script; no market data is involved. */
export interface IndicatorMeta {
  title: string;
  shorttitle?: string;
  overlay: boolean;
  precision?: number;
  format?: string;
}

/** Output/layout schema used by Atlas's study renderer. */
export type ScriptStudySchema = StudySchema;

/** A script parsed by an engine; source inspection only. */
export interface PreparedScript {
  language: ScriptLanguage;
  /** Stable source reference resolved by the engine. */
  reference: ScriptReference;
  inputs: readonly InputSchema[];
  /** Declaration-property schema, when the language exposes mutable props. */
  props?: readonly InputSchema[];
  meta: IndicatorMeta;
  /** Whether the source reads a viewport-dependent built-in. */
  reactsToViewport: boolean;
  /** Engine-private compile/parse artifact. The chart treats it as opaque. */
  token: unknown;
  /** Atlas render/layout schema produced by the engine. */
  study: ScriptStudySchema;
}

/** What an engine can actually do. The chart trusts these flags. */
export interface EngineCapabilities {
  /** Can maintain a persistent context and update on live ticks. */
  streaming: boolean;
  /** Can react to visible-range changes. */
  visibleRange: boolean;
  /** Publishes an input schema. */
  inputs: boolean;
  /** Publishes a declaration-props schema and honors prop overrides. */
  props?: boolean;
}

/** The chart's visible bar-time window (epoch ms edges). */
export interface VisibleBarRange {
  left: number;
  right: number;
}

/** Market context for one execution. */
export interface ExecutionMarket {
  symbol: string;
  timeframe: Timeframe;
  /** Provider symbol metadata. May be absent on the first run. */
  symbolInfo?: SymbolInfo;
  /** The chart's active price style; bars are already the style's view. */
  chartStyle?: ChartType;
}

/** Secondary-series range request. Mirrors the chart datafeed's bounded window. */
export interface BarRange {
  /** Oldest bar open-time to fetch from (inclusive). */
  from?: number;
  /** Newest bar open-time to fetch to (defaults to latest). */
  to?: number;
  /** Max bars. */
  limit?: number;
  /** Trading session, e.g. "regular" or "extended". */
  session?: string;
  /** Corporate-action policy; absent means the engine/provider default. */
  adjustments?: "raw" | "split" | "dividend";
}

/**
 * Host-owned secondary-series gateway. Bars must be ascending and timeframe-
 * separate; engines never open their own market-data connection.
 */
export type FetchSeries = (
  symbol: string,
  timeframe: Timeframe,
  range: BarRange,
) => Promise<readonly Bar[]>;

/** Host-side variant that can bind a gateway call to one execution run. */
export type FetchSeriesForRun = (
  symbol: string,
  timeframe: Timeframe,
  range: BarRange,
  runId?: string,
) => Promise<readonly Bar[]>;

export interface LowerTimeframeSeries {
  symbol: string;
  timeframe: string;
  bars: readonly Bar[];
  /** Optional convenience buckets; engines may bucket by time themselves. */
  buckets?: ReadonlyArray<{
    primaryTime: number;
    from: number;
    to: number;
  }>;
}

/** Optional richer gateway for request.security_lower_tf-style arrays. */
export type FetchLowerTimeframe = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<LowerTimeframeSeries>;

export type FetchLowerTimeframeForRun = (
  symbol: string,
  timeframe: string,
  range: BarRange,
  runId?: string,
) => Promise<LowerTimeframeSeries>;

export interface FootprintLevel {
  /** Low edge of the price bucket. */
  price: number;
  bid?: number;
  ask?: number;
  volume?: number;
}

export interface FootprintBar {
  /** Bar open time in epoch milliseconds. */
  time: number;
  levels: readonly FootprintLevel[];
  totalVolume?: number;
}

/** Optional richer gateway for order-flow data. Never synthesized from OHLCV. */
export type FetchFootprint = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<readonly FootprintBar[]>;

export type FetchFootprintForRun = (
  symbol: string,
  timeframe: string,
  range: BarRange,
  runId?: string,
) => Promise<readonly FootprintBar[]>;

export type BarsChangeReason = "backfill" | "complete";
export type ExecutionMode = "static" | "live";

export interface ExecutionRequest {
  prepared: PreparedScript;
  market: ExecutionMarket;
  /** Initial bar snapshot. */
  bars: readonly Bar[];
  /** Live accessor for a streaming engine. */
  getBars?: () => readonly Bar[];
  /** Host-owned secondary-series gateway. Absent means no secondary data. */
  fetchSeries?: FetchSeries;
  /** Optional lower-timeframe gateway; absent means the data class is unavailable. */
  fetchLowerTimeframe?: FetchLowerTimeframe;
  /** Optional footprint gateway; absent means the data class is unavailable. */
  fetchFootprint?: FetchFootprint;
  inputs?: Inputs;
  /** Declaration-prop overrides. Only meaningful when capabilities.props. */
  props?: Inputs;
  visibleRange?: VisibleBarRange;
  mode: ExecutionMode;
  /** Whether the initial history snapshot is partial. */
  historyState?: "backfill" | "complete";
}


export interface EngineAlert {
  id: string;
  message: string;
  title?: string;
  time: number;
  barIndex: number;
  freq?: string;
}

export interface EngineWarning {
  message: string;
  method?: string;
  bar: number;
}

/** Minimal neutral strategy state, mirroring the optional context fields. */
export interface ScriptStrategyState {
  position?: "long" | "short" | "flat";
  equity?: number;
  openPnl?: number;
  netPnl?: number;
  wins?: number;
  losses?: number;
}

export interface ScriptTrade {
  entryTime: number;
  entryPrice: number;
  side: "long" | "short";
  qty: number;
  exitTime?: number;
  exitPrice?: number;
  pnl?: number;
}

export interface EngineContextSnapshot {
  language: ScriptLanguage;
  phase: "idle" | "computing" | "streaming";
  /** Index of the last computed bar. */
  barIndex: number;
  meta: IndicatorMeta;
  /** Named plot outputs, index-aligned points. */
  plots: Record<string, ReadonlyArray<{ time: number; value: unknown }>>;
  /** Source-visible variables at the last computed bar. */
  variables: Record<string, unknown>;
  strategy?: ScriptStrategyState;
  trades?: readonly ScriptTrade[];
  warnings: readonly EngineWarning[];
}

export type ContextSelect = ReadonlyArray<keyof EngineContextSnapshot>;

export interface ExecutionHandlers {
  /**
   * Phase 4 neutral channel. Every emission is a complete study scene draft;
   * the host stamps identity, validates it, and assembles a `StudyRun`.
   */
  onOutput?(output: StudyOutputDraft): void;
  onAlert?(alert: EngineAlert): void;
  onWarning?(warning: EngineWarning): void;
  onError?(error: Error): void;
  /** A static run finished. Not fired for an open live stream. */
  onDone?(): void;
}

/** Control surface returned synchronously by `ScriptingEngine.execute`. */
export interface ExecutionSession {
  /** Optional read-only context snapshot; copies only. */
  getContext?(select?: ContextSelect): Promise<EngineContextSnapshot | null>;
  stop(): void;
  /** Re-run/re-stream with merged input and declaration-prop overrides. */
  update(inputs: Inputs, props?: Inputs): void;
  setVisibleRange(range: VisibleBarRange): void;
  notifyBars(reason?: BarsChangeReason): void;
}

/** A scripting language implementation. The chart never imports a concrete one. */
export interface ScriptingEngine {
  /** Registry key, e.g. "pine". */
  readonly language: ScriptLanguage;
  readonly capabilities: EngineCapabilities;

  /**
   * Resolve a source reference and extract metadata/input schema. No market
   * data. Source location/auth/caching are the engine's responsibility.
   */
  prepare(reference: ScriptReference, instanceId: string): Promise<PreparedScript>;

  /** Start execution. Returns a handle immediately; results stream through handlers. */
  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession;
}

/** Per-chart engine registry, keyed by language. */
export class ScriptingEngineRegistry {
  private readonly engines = new Map<ScriptLanguage, ScriptingEngine>();

  register(engine: ScriptingEngine): void {
    this.engines.set(engine.language, engine);
  }

  unregister(language: ScriptLanguage): boolean {
    return this.engines.delete(language);
  }

  get(language: ScriptLanguage): ScriptingEngine | null {
    return this.engines.get(language) ?? null;
  }

  list(): readonly ScriptingEngine[] {
    return [...this.engines.values()];
  }
}

export interface ScriptingEngineHostOptions {
  getBars: () => readonly Bar[];
  getMarket: () => ExecutionMarket;
  getVisibleRange?: () => VisibleBarRange | undefined;
  fetchSeries?: FetchSeriesForRun;
  fetchLowerTimeframe?: FetchLowerTimeframeForRun;
  fetchFootprint?: FetchFootprintForRun;
}

/**
 * Thin host bridge. It supplies chart-owned data to a registered engine and
 * returns the engine's session unchanged. Higher layers consume the neutral
 * onto the chart's study/render pipeline without leaking a language runtime
 * into the chart core.
 */
export class ScriptingEngineHost {
  constructor(
    readonly registry: ScriptingEngineRegistry,
    private readonly options: ScriptingEngineHostOptions,
  ) {}

  async prepare(language: ScriptLanguage, reference: ScriptReference, instanceId: string): Promise<PreparedScript> {
    const engine = this.registry.get(language);
    if (!engine) throw new Error(`No scripting engine registered for language "${language}".`);
    return engine.prepare(reference, instanceId);
  }

  execute(
    prepared: PreparedScript,
    instanceId: string,
    inputs: Inputs,
    handlers: ExecutionHandlers,
    options: {
      props?: Inputs;
      mode?: ExecutionMode;
      historyState?: "backfill" | "complete";
      /** Budget identity for this engine run, or a provider read per request. */
      runId?: string | (() => string);
    } = {},
  ): ExecutionSession {
    const engine = this.registry.get(prepared.language);
    if (!engine) {
      handlers.onError?.(
        new Error(`No scripting engine registered for language "${prepared.language}".`),
      );
      return noopSession();
    }
    const visibleRange = this.options.getVisibleRange?.();
    const runId = options.runId;
    const runIdFor = typeof runId === "function" ? runId : () => runId;
    const request: ExecutionRequest = {
      prepared,
      market: this.options.getMarket(),
      bars: this.options.getBars(),
      getBars: this.options.getBars,
      ...(this.options.fetchSeries
        ? { fetchSeries: (symbol, timeframe, range) => this.options.fetchSeries!(symbol, timeframe, range, runIdFor()) }
        : {}),
      ...(this.options.fetchLowerTimeframe
        ? { fetchLowerTimeframe: (symbol, timeframe, range) => this.options.fetchLowerTimeframe!(symbol, timeframe, range, runIdFor()) }
        : {}),
      ...(this.options.fetchFootprint
        ? { fetchFootprint: (symbol, timeframe, range) => this.options.fetchFootprint!(symbol, timeframe, range, runIdFor()) }
        : {}),
      inputs,
      ...(options.props ? { props: options.props } : {}),
      ...(visibleRange ? { visibleRange } : {}),
      mode: options.mode ?? "static",
      historyState: options.historyState ?? "complete",
    };
    try {
      return engine.execute(request, handlers);
    } catch (error) {
      handlers.onError?.(error instanceof Error ? error : new Error(String(error)));
      return noopSession();
    }
  }
}

function noopSession(): ExecutionSession {
  return {
    stop: () => undefined,
    update: () => undefined,
    setVisibleRange: () => undefined,
    notifyBars: () => undefined,
    getContext: async () => null,
  };
}

/** Convenience: default input values for a prepared script. */
export function scriptInputDefaults(inputs: readonly InputSchema[]): Inputs {
  const values: Inputs = {};
  for (const input of inputs) values[input.key] = input.defval;
  return values;
}

/** Convenience: merge overrides over declared defaults. */
export function mergeScriptInputs(
  inputs: readonly InputSchema[],
  overrides: Inputs | undefined,
): Inputs {
  const values = scriptInputDefaults(inputs);
  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (inputs.some((input) => input.key === key)) values[key] = value;
    }
  }
  return values;
}
