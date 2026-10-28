/**
 * Language-agnostic scripting-engine boundary.
 *
 * The Atlas chart owns bars, symbol/timeframe, visible range, and rendering. A
 * scripting engine owns source preparation and execution for one language. The
 * engine never touches the renderer directly: it emits renderer-neutral
 * `NativeIndicatorOutput` scenes, exactly like a native indicator.
 */

import type { Bar, Timeframe } from "../types.js";
import type { InputSchema, InputValue } from "../indicator/model/inputs.js";
import type { NativeIndicatorOutput } from "../indicator/NativeIndicator.js";

/** Stable language id used to select an engine, e.g. "pine". */
export type ScriptLanguage = string;

/** Stable reference to source held by a host library. */
export interface ScriptReference {
  engine: ScriptLanguage;
  scriptId: string;
  /** Source/library revision used to invalidate prepared artifacts. */
  revision?: string;
}

export type Inputs = Record<string, InputValue>;

/** Input schema exposed by a prepared script. */
export type ScriptInputSchema = InputSchema;

/** Declaration metadata extracted from a script; no market data is involved. */
export interface ScriptIndicatorMeta {
  title: string;
  shorttitle?: string;
  overlay: boolean;
  precision?: number;
  format?: string;
}

/** A script parsed by an engine; source inspection only. */
export interface PreparedScript {
  language: ScriptLanguage;
  reference: ScriptReference;
  inputs: readonly InputSchema[];
  /** Declaration-property schema, when the language exposes mutable props. */
  props?: readonly InputSchema[];
  meta: ScriptIndicatorMeta;
  /** Whether the source reads a viewport-dependent built-in. */
  reactsToViewport: boolean;
  /** Engine-private compile/parse artifact. The chart treats it as opaque. */
  token: unknown;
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

/** Symbol fields PineTS exposes through `syminfo`. Kept neutral. */
export interface ScriptSymbolInfo {
  symbol: string;
  name?: string;
  exchange?: string;
  currency?: string;
  type?: string;
  timezone?: string;
  session?: string;
}

/** Market context for one execution. */
export interface ExecutionMarket {
  symbol: string;
  timeframe: Timeframe;
  /** Provider symbol metadata. May be absent on the first run. */
  symbolInfo?: ScriptSymbolInfo;
}

/** Secondary-series range request. */
export interface BarRange {
  from?: number;
  to?: number;
  limit?: number;
  session?: string;
  adjustments?: "raw" | "split" | "dividend";
}

export type FetchSeries = (
  symbol: string,
  timeframe: Timeframe,
  range: BarRange,
) => Promise<readonly Bar[]>;

export interface LowerTimeframeSeries {
  symbol: string;
  timeframe: string;
  bars: readonly Bar[];
}

export type FetchLowerTimeframe = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<LowerTimeframeSeries>;

export interface FootprintLevel {
  price: number;
  bid?: number;
  ask?: number;
  volume?: number;
}

export interface FootprintBar {
  time: number;
  levels: readonly FootprintLevel[];
  totalVolume?: number;
}

export type FetchFootprint = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<readonly FootprintBar[]>;

export type ExecutionMode = "static" | "live";
export type BarsChangeReason = "backfill" | "complete";

export interface ExecutionRequest {
  prepared: PreparedScript;
  market: ExecutionMarket;
  /** Initial bar snapshot. */
  bars: readonly Bar[];
  /** Live accessor for a streaming engine. */
  getBars?: () => readonly Bar[];
  fetchSeries?: FetchSeries;
  fetchLowerTimeframe?: FetchLowerTimeframe;
  fetchFootprint?: FetchFootprint;
  inputs?: Inputs;
  props?: Inputs;
  visibleRange?: VisibleBarRange;
  mode: ExecutionMode;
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
  barIndex: number;
  meta: ScriptIndicatorMeta;
  plots: Record<string, ReadonlyArray<{ time: number; value: unknown }>>;
  variables: Record<string, unknown>;
  strategy?: ScriptStrategyState;
  trades?: readonly ScriptTrade[];
  warnings: readonly EngineWarning[];
}

export type ContextSelect = ReadonlyArray<keyof EngineContextSnapshot>;

export interface ExecutionHandlers {
  /** A complete renderer-neutral scene from the script. */
  onOutput?(output: NativeIndicatorOutput, meta: ScriptIndicatorMeta): void;
  onAlert?(alert: EngineAlert): void;
  onWarning?(warning: EngineWarning): void;
  onError?(error: Error): void;
  /** A static run finished. Not fired for an open live stream. */
  onDone?(): void;
}

/** Control surface returned synchronously by `ScriptingEngine.execute`. */
export interface ExecutionSession {
  getContext?(select?: ReadonlyArray<keyof EngineContextSnapshot>): Promise<EngineContextSnapshot | null>;
  stop(): void;
  /** Re-run/re-stream with merged input and declaration-prop overrides. */
  update(inputs: Inputs, props?: Inputs): void;
  setVisibleRange(range: VisibleBarRange): void;
  notifyBars(reason?: BarsChangeReason): void;
}

/** A scripting language implementation. */
export interface ScriptingEngine {
  readonly language: ScriptLanguage;
  readonly capabilities: EngineCapabilities;
  prepare(reference: ScriptReference, instanceId: string): Promise<PreparedScript>;
  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession;
}

export function scriptInputDefaults(inputs: readonly InputSchema[]): Inputs {
  const values: Inputs = {};
  for (const input of inputs) values[input.key] = input.defval;
  return values;
}

export function mergeScriptInputs(
  inputs: readonly InputSchema[],
  overrides: Inputs | undefined,
): Inputs {
  const values = scriptInputDefaults(inputs);
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (inputs.some((input) => input.key === key)) values[key] = value;
  }
  return values;
}
