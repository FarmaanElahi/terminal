/** Declarative study contracts shared by native calculations, renderers, and the runtime seam. */

import type { Bar, SessionInfo, SymbolInfo, Timeframe, VisibleRange } from "./types.js";
import { formatCompact } from "./utils.js";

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
/** Explicit plot renderers. `band`/`steps`/`markers` are legacy aliases. */
export type StudyPlotType =
  | "line"
  | "line-breaks"
  | "step"
  | "step-breaks"
  | "step-diamonds"
  | "histogram"
  | "cross"
  | "area"
  | "area-breaks"
  | "columns"
  | "circles"
  | "band"
  | "steps"
  | "markers";
export type NormalizedStudyPlotType = Exclude<StudyPlotType, "band" | "steps" | "markers">;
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
  /** Color columns/histograms per bar direction unless the instance overrides the plot color. */
  colorByDirection?: boolean;
  /** Use the full bar slot instead of the candle-style gapped ratio. */
  slotWidth?: boolean;
  /** Fixed pixel gap between slot-width columns; volume uses 1px. */
  slotGap?: number;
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
  /** Main-pane band study with its own 0..max normalization (volume). */
  band?: boolean;
  /** Indicator-level defaults; instance settings take precedence. */
  precision?: number | null;
  labelsOnPriceScale?: boolean;
  valuesInStatusLine?: boolean;
  inputsInStatusLine?: boolean;
  /** Minimum bars required before the first non-null output can appear. */
  warmup: number;
  /** Built-in dependency hints for the graph/legend. */
  requires?: readonly string[];
  calculate: (context: StudyContext, inputs: StudyInputs) => StudyResult;
}

export interface StudyPlotStyleOverride {
  /** Per-instance renderer override, e.g. turn an EMA line into columns. */
  type?: StudyPlotType;
  color?: string;
  width?: number;
  dash?: "solid" | "dashed" | "dotted";
  visible?: boolean;
  /** Plot opacity for columns/histograms and band overlays. */
  opacity?: number;
  /** Fill overrides apply to the plot that starts a declared fill. */
  fillColor?: string;
  fillOpacity?: number;
}

export interface StudyConfigWarning {
  code: "pane-scale" | "unknown-plot";
  message: string;
}

export interface StudyInstance {
  /** Stable instance id, not the study type id. */
  id: string;
  type: string;
  inputs: StudyInputs;
  visible?: boolean;
  pane?: StudyPane;
  scale?: StudyScale;
  /** Internal pane identity. Never shown as a name. */
  paneId?: string;
  /** Internal pane scale identity. `null` means No scale (fullscreen). */
  scaleId?: string | null;
  /** Explicit No-scale choice; distinguishes it from the volume band's private scale. */
  noScale?: boolean;
  /** Indicator-level output/status settings apply to every plot. */
  precision?: number | null;
  labelsOnPriceScale?: boolean;
  valuesInStatusLine?: boolean;
  inputsInStatusLine?: boolean;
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
  /** Non-fatal configuration problem; the study remains rendered with a safe placement. */
  warning: StudyConfigWarning | null;
  durationMs: number;
}

export interface EffectiveStudyPlotStyle {
  type: NormalizedStudyPlotType;
  color: string;
  width: number;
  dash: "solid" | "dashed" | "dotted";
  visible: boolean;
  opacity: number;
  fillColor?: string;
  fillOpacity?: number;
}

const LEGACY_PLOT_TYPES: Record<"band" | "steps" | "markers", NormalizedStudyPlotType> = {
  band: "area",
  steps: "step",
  markers: "circles",
};

export function normalizeStudyPlotType(type: StudyPlotType | string | undefined): NormalizedStudyPlotType {
  if (type === "band" || type === "steps" || type === "markers") return LEGACY_PLOT_TYPES[type];
  switch (type) {
    case "line":
    case "line-breaks":
    case "step":
    case "step-breaks":
    case "step-diamonds":
    case "histogram":
    case "cross":
    case "area":
    case "area-breaks":
    case "columns":
    case "circles":
      return type;
    default:
      return "line";
  }
}

function precisionOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(4, Math.round(value)))
    : null;
}

/** Scale-aware value formatting shared by labels, legend/status rows, and tests. */
export function formatStudyValue(value: number | null, scale: StudyScale, precision: number | null = null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (precision != null) {
    const digits = Math.max(0, Math.min(4, Math.round(precision)));
    if (scale === "percent") return `${value.toFixed(digits)}%`;
    if (scale === "volume") return formatCompact(value);
    return value.toFixed(digits);
  }
  switch (scale) {
    case "percent":
      return `${value.toFixed(2)}%`;
    case "bounded":
      return value.toFixed(1);
    case "volume":
      return formatCompact(value);
    default:
      return value.toFixed(2);
  }
}

export interface EffectiveStudyConfig {
  visible: boolean;
  /** Resolved placement. `auto` is never returned to render/layout code. */
  pane: "main" | "separate";
  scale: StudyScale;
  /**
   * A main-pane volume-scaled study drawn inside the lower chart band. The
   * band has its own 0..max normalization and never uses the price scale.
   */
  band: boolean;
  /** Indicator-level output/status settings, shared by all plots. */
  precision: number | null;
  labelsOnPriceScale: boolean;
  valuesInStatusLine: boolean;
  inputsInStatusLine: boolean;
  plots: Record<string, EffectiveStudyPlotStyle>;
  warnings: StudyConfigWarning[];
}

export function effectiveStudyConfig(instance: StudyInstance, definition: StudyDefinition): EffectiveStudyConfig {
  const plots: EffectiveStudyConfig["plots"] = {};
  const warnings: StudyConfigWarning[] = [];
  const knownPlots = new Set(definition.plots.map((plot) => plot.id));
  for (const id of Object.keys(instance.plots ?? {})) {
    if (!knownPlots.has(id)) {
      warnings.push({
        code: "unknown-plot",
        message: `${definition.shortName} has no plot named "${id}".`,
      });
    }
  }
  for (const plot of definition.plots) {
    const override = instance.plots?.[plot.id];
    const fill = definition.fills?.find((item) => item.from === plot.id);
    plots[plot.id] = {
      type: normalizeStudyPlotType(override?.type ?? plot.type),
      color: override?.color ?? plot.color,
      width: override?.width ?? plot.width ?? 1.5,
      dash: override?.dash ?? "solid",
      visible: override?.visible ?? true,
      opacity: override?.opacity ?? 1,
      ...(override?.fillColor !== undefined || fill?.color !== undefined
        ? { fillColor: override?.fillColor ?? fill?.color }
        : {}),
      ...(override?.fillOpacity !== undefined || fill?.opacity !== undefined
        ? { fillOpacity: override?.fillOpacity ?? fill?.opacity }
        : {}),
    };
  }

  const requestedPane = instance.pane ?? definition.pane;
  const scale: StudyScale = definition.band ? "volume" : instance.scale ?? definition.scale;
  let pane: "main" | "separate";
  if (requestedPane === "auto") {
    const fallback = definition.pane === "auto"
      ? (scale === "price" ? "main" : "separate")
      : definition.pane;
    pane = fallback;
  } else {
    pane = requestedPane;
  }
  if (pane === "main" && (scale === "percent" || scale === "bounded")) {
    warnings.push({
      code: "pane-scale",
      message: `${definition.shortName} uses a ${scale} scale and cannot share the main price scale. It is rendered in an isolated pane.`,
    });
    pane = "separate";
  }
  const band = pane === "main" && (definition.band === true || scale === "volume");

  return {
    visible: instance.visible ?? true,
    pane,
    scale,
    band,
    precision: precisionOrNull(instance.precision ?? definition.precision),
    labelsOnPriceScale: instance.labelsOnPriceScale ?? definition.labelsOnPriceScale ?? false,
    valuesInStatusLine: instance.valuesInStatusLine ?? definition.valuesInStatusLine ?? true,
    inputsInStatusLine: instance.inputsInStatusLine ?? definition.inputsInStatusLine ?? false,
    plots,
    warnings,
  };
}

/**
 * Main-pane studies participate in the main price autoscale only when they
 * share the price scale. Bounded/percent/volume studies never distort it.
 */
export function studyContributesToMainAutoscale(evaluation: StudyEvaluation): boolean {
  if (evaluation.error) return false;
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  return config.visible && config.pane === "main" && config.scale === "price";
}

/** True when a study renders in the main chart's internal volume band. */
export function studyUsesVolumeBand(evaluation: StudyEvaluation): boolean {
  if (evaluation.error) return false;
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  return config.visible && config.band;
}

export function normalizeStudyConfig(
  instance: StudyInstance,
  definition: StudyDefinition,
): { instance: StudyInstance; warnings: StudyConfigWarning[] } {
  const config = effectiveStudyConfig(instance, definition);
  const needsPaneNormalization = config.warnings.some((warning) => warning.code === "pane-scale");
  const needsScaleNormalization = definition.band === true && instance.scale !== config.scale;
  if (!needsPaneNormalization && !needsScaleNormalization) {
    return { instance, warnings: config.warnings };
  }
  return {
    instance: {
      ...instance,
      ...(needsPaneNormalization ? { pane: config.pane } : {}),
      ...(needsScaleNormalization ? { scale: config.scale } : {}),
    },
    warnings: config.warnings,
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
