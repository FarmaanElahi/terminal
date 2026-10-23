/** Declarative study contracts shared by native calculations, renderers, and the runtime seam. */

import type { Bar, SessionInfo, SymbolInfo, Timeframe, VisibleRange } from "./types.js";

export type StudyCategory =
  | "trend"
  | "momentum"
  | "volatility"
  | "volume"
  | "profile"
  | "session"
  | "breadth"
  | "custom";

export type StudyPane = "main" | "separate" | "auto";
export type StudyScale = "price" | "percent" | "bounded" | "volume";
export type StudyPlotType = "line" | "histogram" | "columns" | "area" | "band" | "steps" | "markers";
export type StudyInputValue = number | string | boolean | null;
export type StudyInputs = Record<string, StudyInputValue>;

export interface StudyInputSchema {
  id: string;
  label: string;
  type: "number" | "source" | "boolean" | "enum" | "color" | "timeframe" | "symbol";
  default: StudyInputValue;
  min?: number;
  max?: number;
  step?: number;
  options?: readonly string[];
}

export interface StudyPlotSchema {
  id: string;
  title: string;
  type: StudyPlotType;
  color: string;
  width?: number;
  /** Optional fill partner, e.g. a band lower/upper plot. */
  fillTo?: string;
  fillColor?: string;
  /** A profile or level series that is not aligned one-to-one with bars. */
  aligned?: boolean;
}

export interface StudyFillSchema {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

export interface StudyPlotResult {
  /** Values are aligned to `bars`; null marks a warm-up/gap. */
  values: (number | null)[];
}

export interface StudyMarker {
  index: number;
  price?: number;
  label?: string;
  color?: string;
  shape?: "circle" | "square" | "triangle-up" | "triangle-down";
}

export interface StudyLevel {
  value: number;
  label?: string;
  color?: string;
  dashed?: boolean;
}

export interface StudyProfileBin {
  price: number;
  volume: number;
}

export interface StudyProfile {
  bins: StudyProfileBin[];
  pointOfControl: number | null;
  valueAreaHigh: number | null;
  valueAreaLow: number | null;
}

export interface StudyResult {
  plots: Record<string, StudyPlotResult>;
  fills?: StudyFillSchema[];
  markers?: StudyMarker[];
  levels?: StudyLevel[];
  profile?: StudyProfile;
}

export interface StudyContext {
  bars: readonly Bar[];
  symbol: SymbolInfo;
  timeframe: Timeframe;
  session: SessionInfo;
  visible: VisibleRange;
}

export interface StudyDefinition {
  id: string;
  name: string;
  shortName: string;
  category: StudyCategory;
  inputs: readonly StudyInputSchema[];
  plots: readonly StudyPlotSchema[];
  fills?: readonly StudyFillSchema[];
  pane: StudyPane;
  scale: StudyScale;
  /** Minimum bars required before the first non-null output can appear. */
  warmup: number;
  /** Built-in dependency hints for the graph/legend. */
  requires?: readonly string[];
  calculate: (context: StudyContext, inputs: StudyInputs) => StudyResult;
}

export interface StudyPlotStyleOverride {
  color?: string;
  width?: number;
  dash?: "solid" | "dashed" | "dotted";
  visible?: boolean;
}

export interface StudyInstance {
  /** Stable instance id, not the study type id. */
  id: string;
  type: string;
  inputs: StudyInputs;
  visible?: boolean;
  pane?: StudyPane;
  scale?: StudyScale;
  plots?: Record<string, StudyPlotStyleOverride>;
}

export interface StudyError {
  studyId: string;
  code: "not-found" | "invalid-input" | "calculate" | "timeout" | "output";
  message: string;
}

export interface StudyEvaluation {
  instance: StudyInstance;
  definition: StudyDefinition;
  result: StudyResult;
  error: StudyError | null;
  durationMs: number;
}

export interface EffectiveStudyConfig {
  visible: boolean;
  pane: StudyPane;
  scale: StudyScale;
  plots: Record<string, Required<Omit<StudyPlotStyleOverride, "color">> & { color: string }>;
}

export function effectiveStudyConfig(instance: StudyInstance, definition: StudyDefinition): EffectiveStudyConfig {
  const plots: EffectiveStudyConfig["plots"] = {};
  for (const plot of definition.plots) {
    const override = instance.plots?.[plot.id];
    plots[plot.id] = {
      color: override?.color ?? plot.color,
      width: override?.width ?? plot.width ?? 1.5,
      dash: override?.dash ?? "solid",
      visible: override?.visible ?? true,
    };
  }
  return {
    visible: instance.visible ?? true,
    pane: instance.pane ?? definition.pane,
    scale: instance.scale ?? definition.scale,
    plots,
  };
}

export interface StudyRuntimeInput {
  bars: readonly Bar[];
  symbol: SymbolInfo;
  timeframe: Timeframe;
  session: SessionInfo;
  visible: VisibleRange;
  inputs: StudyInputs;
}

export interface StudyRuntimeResult {
  result: StudyResult;
  meta: { runtime: string; version: string; durationMs: number };
}

export interface StudyRuntime {
  readonly id: string;
  readonly version: string;
  execute(definition: StudyDefinition, input: StudyRuntimeInput, signal?: AbortSignal): StudyRuntimeResult;
}

export function numberInput(inputs: StudyInputs, id: string, fallback: number): number {
  const value = inputs[id];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function stringInput(inputs: StudyInputs, id: string, fallback: string): string {
  const value = inputs[id];
  return typeof value === "string" ? value : fallback;
}

export function booleanInput(inputs: StudyInputs, id: string, fallback: boolean): boolean {
  const value = inputs[id];
  return typeof value === "boolean" ? value : fallback;
}

export function sourceSeries(bars: readonly Bar[], source: string): number[] {
  switch (source) {
    case "open":
      return bars.map((bar) => bar.o);
    case "high":
      return bars.map((bar) => bar.h);
    case "low":
      return bars.map((bar) => bar.l);
    case "volume":
      return bars.map((bar) => bar.v);
    case "hl2":
      return bars.map((bar) => (bar.h + bar.l) / 2);
    case "hlc3":
      return bars.map((bar) => (bar.h + bar.l + bar.c) / 3);
    case "ohlc4":
      return bars.map((bar) => (bar.o + bar.h + bar.l + bar.c) / 4);
    case "close":
    default:
      return bars.map((bar) => bar.c);
  }
}

export function emptyPlot(length: number): (number | null)[] {
  return new Array(length).fill(null);
}
