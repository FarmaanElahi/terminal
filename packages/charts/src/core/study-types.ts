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

/** Value semantics, independent of how the pane axis is drawn. */
export type StudyValueDomain = "price" | "percent" | "ratio" | "volume" | "count" | "flag" | "oscillator";
/** Presentation format for legend/labels. */
export type StudyValueFormat = "price" | "percent" | "volume" | "number";
/** Output class used by scale/legend/alert policy. */
export type StudyOutputKind = "series" | "structural" | "colorer" | "data" | "alertcondition";
/** How a study depends on the visible range or a stable anchor. */
export type StudyViewportDependency = "none" | "visible-range" | "anchor";

/** TradingView-compatible display-target bitmask. */
export const StudyPlotDisplayTarget = {
  None: 0,
  Pane: 1,
  DataWindow: 2,
  PriceScale: 4,
  StatusLine: 8,
  PineScreener: 16,
  All: 4294967295,
} as const;
export type StudyPlotDisplayTarget = number;

/**
 * Explicit plot/output renderers. The first group mirrors Deepvue's authored
 * output model; `line-breaks`/`step-breaks`/`step-diamonds`/`area-breaks`
 * are Atlas extensions. `band`/`steps`/`markers` remain accepted legacy names.
 */
export type StudyPlotType =
  | "line"
  | "stepline"
  | "histogram"
  | "columns"
  | "area"
  | "ohlc"
  | "candle"
  | "marker"
  | "chars"
  | "bgcolor"
  | "barcolor"
  | "line-breaks"
  | "step-breaks"
  | "step-diamonds"
  | "area-breaks"
  | "cross"
  | "circles"
  | "step"
  | "band"
  | "steps"
  | "markers";
export type NormalizedStudyPlotType = Exclude<StudyPlotType, "band" | "steps" | "markers" | "step">;

/** Deepvue-compatible marker shapes. */
export type StudyMarkerShape =
  | "arrow_up"
  | "arrow_down"
  | "triangle_up"
  | "triangle_down"
  | "circle"
  | "cross"
  | "xcross"
  | "square"
  | "diamond"
  | "flag"
  | "label_up"
  | "label_down";

/** Deepvue-compatible marker/character locations. */
export type StudyMarkerLocation = "above_bar" | "below_bar" | "top" | "bottom" | "absolute";

/** Deepvue-compatible positioned-label styles. */
export type StudyLabelStyle =
  | "label_up"
  | "label_down"
  | "label_left"
  | "label_right"
  | "label_center"
  | "label_lower_left"
  | "label_lower_right"
  | "label_upper_left"
  | "label_upper_right"
  | "none";

/** Complete indicator output surface: plot series, static overlays, and drawings. */
export type StudyOverlayType = "hline" | "band" | "fill";
export type StudyDrawingType = "line" | "label" | "box" | "table";
export type StudyOutputType = NormalizedStudyPlotType | StudyOverlayType | StudyDrawingType;

export type StudyValueShape = "scalar" | "ohlc" | "none";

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
  colorUp?: string;
  colorDown?: string;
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
  /** Marker/character shape and placement. */
  markerShape?: StudyMarkerShape;
  markerLocation?: StudyMarkerLocation;
  /** Marker, character, or label size in CSS pixels. */
  size?: number;
  /** Static marker/character label; per-bar text comes from `StudyPlotResult.texts`. */
  label?: string;
  textColor?: string;
  backgroundColor?: string;
  /** Horizontal label alignment for plain labels. */
  textAlign?: "left" | "center" | "right";
  labelStyle?: StudyLabelStyle;
  /** Rendering-only displacement in bars. Positive moves right. */
  offset?: number;
  /**
   * Data shape supplied by the study. Scalar outputs can use line/column/
   * marker families; OHLC outputs can additionally render candle/OHLC bars.
   * Inferred from the result when omitted.
   */
  valueShape?: StudyValueShape;
  /** Optional allow-list for per-instance renderer switching. */
  switchable?: readonly StudyPlotType[];
  /** Area baseline in output units. Defaults to zero. */
  baseline?: number;
  /** Draw the latest value as a price-axis badge. */
  priceLine?: boolean;
  /** Bridge null holes instead of breaking the path. */
  connectSparse?: boolean;
  format?: StudyValueFormat;
  precision?: number;
  /** Output class; defaults to `series` (or `colorer` for bgcolor/barcolor). */
  outputKind?: StudyOutputKind;
  /** Display-target bitmask; defaults to All for series and None for non-visual. */
  display?: StudyPlotDisplayTarget;
  /** Explicit alert policy; defaults to the scalar-series heuristic. */
  alertable?: boolean;
  /** Structural output that must not affect autoscale or alerts. */
  structural?: boolean;
  /** Value semantics for formatting/parity. */
  valueDomain?: StudyValueDomain;
  /** Human-readable unit, e.g. "%", "ratio", "price", "volume", "flag". */
  unit?: string;
  /** First finite index for this plot at default inputs, if known. */
  warmup?: number;
}

export interface StudyFillSchema {
  from: string;
  to: string;
  color: string;
  opacity?: number;
  /** Optional semantic fill colors; when set, `color` is the fallback. */
  aboveColor?: string;
  belowColor?: string;
  /** Stop the fill at the series intersection instead of extending to the edge. */
  fillToIntersection?: boolean;
}

export interface StudyPlotResult {
  /**
   * Numeric series aligned to `bars`; null marks a warm-up/gap. Structural
   * outputs (barcolor/bgcolor) may use an empty array or a visibility flag.
   */
  values: (number | null)[];
  /** Per-bar color overrides for line/step/histogram/columns/area/marker/chars. */
  colors?: (string | null)[];
  /** Per-bar dash patterns; undefined falls back to the plot style. */
  dashes?: (readonly number[] | null)[];
  /** Per-bar text for `chars` and label-style outputs. */
  texts?: (string | null)[];
  /** Synthetic OHLC series for `candle`/`ohlc` outputs. */
  open?: (number | null)[];
  high?: (number | null)[];
  low?: (number | null)[];
  close?: (number | null)[];
  /** Component-specific source-bar recolor overrides for `barcolor`/`candle`. */
  bodyColors?: (string | null)[];
  wickColors?: (string | null)[];
  borderColors?: (string | null)[];
}

/** Fully resolved source-bar color override, used by the main-series painter. */
export interface StudyBarColorOverride {
  color?: string;
  bodyColor?: string;
  wickColor?: string;
  borderColor?: string;
}

export interface StudyMarker {
  index: number;
  price?: number;
  label?: string;
  color?: string;
  shape?: StudyMarkerShape;
  location?: StudyMarkerLocation;
  size?: number;
}

export interface StudyLevel {
  value: number;
  label?: string;
  color?: string;
  dashed?: boolean;
  width?: number;
  /** Draw a price-axis badge for the level. */
  priceAxisLabel?: boolean;
  /** Optional subscription input that owns the level value. */
  valueParam?: string;
}

/** Static horizontal band output (Deepvue `band`). */
export interface StudyBand {
  upper: number;
  lower: number;
  fillColor?: string;
  lineColor?: string;
  width?: number;
  opacity?: number;
  label?: string;
  /** Optional clipping series/condition, retained for schema parity. */
  source?: string;
  fillWhen?: "above" | "below";
}

/** Common identity for indicator-issued drawing events (still transient). */
export interface StudyDrawingBase {
  /** Stable within one evaluation; used for future crosshair/tooltip targeting. */
  id?: string;
  /** Paint order within the study output. */
  zOrder?: number;
  /** Optional pane ownership; defaults to the study pane. */
  paneId?: string;
  owner?: "indicator";
}

/** Indicator-issued drawing events are recomputed with the study, never persisted as user drawings. */
export interface StudyLineDrawing extends StudyDrawingBase {
  kind: "line";
  index1: number;
  value1: number;
  index2: number;
  value2: number;
  color?: string;
  width?: number;
  dash?: readonly number[];
  extend?: "none" | "left" | "right" | "both";
}

export interface StudyLabelDrawing extends StudyDrawingBase {
  kind: "label";
  index: number;
  value: number;
  text: string;
  color?: string;
  textColor?: string;
  size?: number;
  style?: StudyLabelStyle;
  offsetX?: number;
  offsetY?: number;
  textAlign?: "left" | "center" | "right";
  lineHeightFactor?: number;
  collisionGroup?: string;
  collisionWindowBars?: number;
  collisionGap?: number;
  anchorEdgeGap?: number;
  bold?: boolean;
  fontWeight?: number;
  italic?: boolean;
  /** Font family family for authored labels. */
  fontType?: "default" | "monospace";
  tooltip?: string;
  /** Optional background; omitted labels render plain text. */
  backgroundColor?: string;
}

export interface StudyBoxDrawing extends StudyDrawingBase {
  kind: "box";
  left: number;
  top: number;
  right: number;
  bottom: number;
  fillColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: "solid" | "dashed" | "dotted";
}

export type StudyTablePosition =
  | "top_left"
  | "top_center"
  | "top_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";

export interface StudyTableCellStyle {
  textColor?: string;
  backgroundColor?: string;
  leftBorderColor?: string;
  leftBorderWidth?: number;
  bottomBorderColor?: string;
  bottomBorderWidth?: number;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  /** Explicit cell width as a percentage of the pane width. */
  widthInPercent?: number;
  /** Explicit cell height as a percentage of the pane height. */
  heightInPercent?: number;
  /** Cell covered by a merged/spanning cell; it carries no rendered text. */
  merged?: boolean;
  fontSize?: number;
  fontType?: "default" | "monospace";
  bold?: boolean;
  italic?: boolean;
  tooltip?: string;
}

export interface StudyTableCell extends StudyTableCellStyle {
  column: number;
  row: number;
  text: string;
}

export interface StudyTableDrawing extends StudyDrawingBase {
  kind: "table";
  id: string;
  position: StudyTablePosition;
  columns: number;
  rows: number;
  cells: readonly StudyTableCell[];
  borderColor?: string;
  borderWidth?: number;
  frameColor?: string;
  frameWidth?: number;
  textSize?: number;
  textColor?: string;
  backgroundColor?: string;
  crosshairReactive?: boolean;
}

export type StudyDrawing = StudyLineDrawing | StudyLabelDrawing | StudyBoxDrawing | StudyTableDrawing;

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
  bands?: StudyBand[];
  profile?: StudyProfile;
  /** Indicator-issued line/label/box/table drawing events. */
  drawings?: StudyDrawing[];
}

export interface StudyContext {
  bars: readonly Bar[];
  symbol: SymbolInfo;
  timeframe: Timeframe;
  session: SessionInfo;
  visible: VisibleRange;
  /** Caller-owned data/style revision. Used by engine caching, not by formulas. */
  revision?: number | string;
  /** Optional data mutation hint used to gate incremental tail evaluation. */
  dataMutation?: "append" | "replace" | "reset" | "none";
}

export interface StudyDefinition {
  id: string;
  name: string;
  shortName: string;
  category: StudyCategory;
  /** Descriptor revision used by revision metadata; defaults to "1". */
  version?: string;
  inputs: readonly StudyInputSchema[];
  plots: readonly StudyPlotSchema[];
  fills?: readonly StudyFillSchema[];
  pane: StudyPane;
  scale: StudyScale;
  /** Value semantics for the study as a whole. */
  valueDomain?: StudyValueDomain;
  /** Human-readable unit, e.g. "%", "ratio", "price", "volume", "flag". */
  unit?: string;
  /** Main-pane band study with its own 0..max normalization (volume). */
  band?: boolean;
  /** Indicator-level defaults; instance settings take precedence. */
  precision?: number | null;
  labelsOnPriceScale?: boolean;
  valuesInStatusLine?: boolean;
  inputsInStatusLine?: boolean;
  /** Minimum bars required before the first non-null output can appear. */
  warmup: number;
  /**
   * Maximum source bars needed to recompute the latest output for a windowed
   * study. Present only when a suffix recomputation is semantically safe.
   */
  tailLookback?: (inputs: StudyInputs) => number;
  /** First finite index per plot at default inputs, when plots differ. */
  plotWarmup?: Readonly<Record<string, number>>;
  /** False for studies with no plot-alert operands (profiles/levels/pivots). */
  alertable?: boolean;
  /** Revision/cache dependency class; metadata only until T05b wires it. */
  viewportDependency?: StudyViewportDependency;
  /** Built-in dependency hints for the graph/legend. */
  requires?: readonly string[];
  /** Source for host-authored JavaScript studies; absent for native studies. */
  source?: string;
  calculate: (context: StudyContext, inputs: StudyInputs) => StudyResult;
}

export interface StudyPlotStyleOverride {
  /** Per-instance renderer override, e.g. turn an EMA line into columns. */
  type?: StudyPlotType;
  color?: string;
  width?: number;
  dash?: "solid" | "dashed" | "dotted";
  visible?: boolean;
  /** Display-target bitmask; presentation only. */
  display?: StudyPlotDisplayTarget;
  /** Plot opacity for columns/histograms and band overlays. */
  opacity?: number;
  /** Fill overrides apply to the plot that starts a declared fill. */
  fillColor?: string;
  fillOpacity?: number;
  markerShape?: StudyMarkerShape;
  markerLocation?: StudyMarkerLocation;
  size?: number;
  textColor?: string;
  backgroundColor?: string;
  /** Rendering-only displacement in bars. Positive moves right. */
  offset?: number;
}

export interface StudyConfigWarning {
  code: "pane-scale" | "unknown-plot";
  message: string;
}

export interface StudyInstance {
  /** Stable instance id, not the study type id. */
  id: string;
  type: string;
  /** Descriptor revision the instance was created against, when known. */
  descriptorVersion?: string;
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
  /** Optional revision metadata; not wired to chart evaluation in T05a. */
  revision?: StudyRevisionMetadata;
}

/** Per-study revision identity; split calculation from presentation. */
export interface StudyRevisionMetadata {
  descriptorVersion: string;
  dataRevision?: string;
  viewportDependency?: StudyViewportDependency;
  viewportRevision?: string;
  anchorId?: string;
  styleRevision?: string;
  calcRevision: string;
  renderRevision: string;
}

export interface StudyRevisionContext {
  dataRevision?: string;
  viewportDependency?: StudyViewportDependency;
  viewportRevision?: string;
  anchorId?: string;
  styleRevision?: string;
  descriptorVersion?: string;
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
  colorUp?: string;
  colorDown?: string;
  width: number;
  dash: "solid" | "dashed" | "dotted";
  visible: boolean;
  opacity: number;
  fillColor?: string;
  fillOpacity?: number;
  markerShape?: StudyMarkerShape;
  markerLocation?: StudyMarkerLocation;
  size?: number;
  textColor?: string;
  backgroundColor?: string;
  offset?: number;
}

const LEGACY_PLOT_TYPES: Record<"band" | "steps" | "markers" | "step", NormalizedStudyPlotType> = {
  band: "area",
  steps: "stepline",
  step: "stepline",
  markers: "circles",
};

export function normalizeStudyPlotType(type: StudyPlotType | string | undefined): NormalizedStudyPlotType {
  if (type === "band" || type === "steps" || type === "step" || type === "markers") {
    return LEGACY_PLOT_TYPES[type];
  }
  switch (type) {
    case "line":
    case "stepline":
    case "line-breaks":
    case "step-breaks":
    case "step-diamonds":
    case "histogram":
    case "cross":
    case "area":
    case "area-breaks":
    case "columns":
    case "circles":
    case "ohlc":
    case "candle":
    case "marker":
    case "chars":
    case "bgcolor":
    case "barcolor":
      return type;
    default:
      return "line";
  }
}

/**
 * Resolve what data a plot supplies. Native studies can declare the shape up
 * front; runtime results are inspected so compare/OHLC studies can expose
 * additional renderers without a second schema.
 */
export function studyPlotValueShape(
  plot: StudyPlotSchema,
  result?: StudyPlotResult,
): StudyValueShape {
  if (plot.valueShape) return plot.valueShape;
  if (result && (result.open || result.high || result.low || result.close)) return "ohlc";
  if (plot.type === "candle" || plot.type === "ohlc") return "ohlc";
  if (plot.type === "bgcolor" || plot.type === "barcolor") return "none";
  return "scalar";
}

const SCALAR_SWITCH_TYPES: readonly StudyPlotType[] = [
  "line",
  "stepline",
  "histogram",
  "columns",
  "area",
  "marker",
  "chars",
  "line-breaks",
  "step-breaks",
  "step-diamonds",
  "area-breaks",
  "cross",
  "circles",
];

const OHLC_SWITCH_TYPES: readonly StudyPlotType[] = [
  "line",
  "stepline",
  "columns",
  "area",
  "ohlc",
  "candle",
  "line-breaks",
  "area-breaks",
];

/**
 * Renderer switches that make sense for a plot's data shape. A definition may
 * narrow this further with `plot.switchable`.
 */
export function allowedStudyPlotTypes(
  plot: StudyPlotSchema,
  result?: StudyPlotResult,
): readonly StudyPlotType[] {
  const shape = studyPlotValueShape(plot, result);
  if (shape === "none") return [plot.type];
  const base = shape === "ohlc" ? OHLC_SWITCH_TYPES : SCALAR_SWITCH_TYPES;
  return plot.switchable ? base.filter((type) => plot.switchable?.includes(type)) : base;
}

/**
 * Alerts compare numeric plot samples. Synthetic candle/OHLC series, color
 * channels, glyphs, and drawings are presentation outputs and cannot be alert
 * operands.
 */
export function studyPlotOutputKind(plot: StudyPlotSchema): StudyOutputKind {
  if (plot.outputKind) return plot.outputKind;
  const type = normalizeStudyPlotType(plot.type);
  return type === "bgcolor" || type === "barcolor" ? "colorer" : "series";
}

/** True for colorers, data/dataoffset, alertcondition, and other non-pane outputs. */
export function studyPlotIsNonVisual(plot: StudyPlotSchema): boolean {
  return studyPlotOutputKind(plot) !== "series";
}

/** Structural outputs must not affect autoscale or alerts. */
export function studyPlotIsStructural(plot: StudyPlotSchema): boolean {
  return plot.structural === true || studyPlotOutputKind(plot) === "structural";
}

/** Resolved display-target bitmask; non-visual outputs default to None. */
export function studyPlotDisplay(plot: StudyPlotSchema): StudyPlotDisplayTarget {
  if (plot.display !== undefined) return plot.display;
  return studyPlotIsNonVisual(plot) ? StudyPlotDisplayTarget.None : StudyPlotDisplayTarget.All;
}

/** Presentation-only outputs must not influence price/percent/volume autoscale. */
export function studyPlotContributesToScale(plot: StudyPlotSchema): boolean {
  if (studyPlotIsNonVisual(plot) || studyPlotIsStructural(plot)) return false;
  return studyPlotDisplay(plot) !== StudyPlotDisplayTarget.None;
}

export function studyPlotIsAlertable(
  plot: StudyPlotSchema,
  result?: StudyPlotResult,
  renderedType?: NormalizedStudyPlotType,
): boolean {
  if (studyPlotValueShape(plot, result) !== "scalar") return false;
  if (plot.alertable === false) return false;
  if (plot.alertable === true) return true;
  if (studyPlotIsNonVisual(plot) || studyPlotIsStructural(plot)) return false;
  if (studyPlotDisplay(plot) === StudyPlotDisplayTarget.None) return false;
  if (["marker", "chars", "bgcolor", "barcolor", "candle", "ohlc"].includes(plot.type)) return false;
  if (renderedType && ["marker", "chars", "bgcolor", "barcolor", "candle", "ohlc"].includes(renderedType)) {
    return false;
  }
  return true;
}

/**
 * Instance-aware alert policy for T05b wiring. T05a exposes it so hidden plots
 * and instance visibility can be tested without editing chart.ts.
 */
export function studyPlotIsAlertableForInstance(
  definition: StudyDefinition,
  instance: StudyInstance,
  plotId: string,
  result?: StudyPlotResult,
): boolean {
  if (instance.visible === false) return false;
  const plot = definition.plots.find((item) => item.id === plotId);
  if (!plot || !result) return false;
  const override = instance.plots?.[plotId];
  if (override?.visible === false) return false;
  const display = override?.display ?? studyPlotDisplay(plot);
  if (display === StudyPlotDisplayTarget.None && plot.alertable !== true) return false;
  const renderedType = override?.type ? normalizeStudyPlotType(override.type) : undefined;
  return studyPlotIsAlertable(plot, result, renderedType);
}

/** First finite index for a plot at default inputs. */
export function studyPlotWarmup(definition: StudyDefinition, plotId: string): number {
  return definition.plotWarmup?.[plotId]
    ?? definition.plots.find((plot) => plot.id === plotId)?.warmup
    ?? definition.warmup;
}

/** Value semantics for a study; `scale` is only a pane-axis fallback. */
export function studyValueDomain(definition: StudyDefinition): StudyValueDomain {
  if (definition.valueDomain) return definition.valueDomain;
  if (definition.scale === "percent") return "percent";
  if (definition.scale === "volume") return "volume";
  if (definition.scale === "bounded") return "oscillator";
  return "price";
}

function canonicalize(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

function hashStudyKey(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  const input = parts.join("|");
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * T05a revision metadata. Pure and unwired: chart.ts/preparedRevision wiring is
 * T05b. Style/display overrides affect only renderRevision; visible-range and
 * anchor identity affect calcRevision exactly as documented in T05 §5.1.2.
 */
export function studyRevisionMetadata(
  definition: StudyDefinition,
  instance: StudyInstance,
  context: StudyRevisionContext = {},
): StudyRevisionMetadata {
  const descriptorVersion = context.descriptorVersion ?? definition.version ?? instance.descriptorVersion ?? "1";
  const viewportDependency = context.viewportDependency ?? definition.viewportDependency ?? "none";
  const dataRevision = context.dataRevision ?? "";
  const viewportRevision = viewportDependency === "visible-range" ? context.viewportRevision ?? "" : "";
  const anchorId = viewportDependency === "anchor" ? context.anchorId ?? "" : "";
  const styleRevision = context.styleRevision
    ?? hashStudyKey([canonicalize(instance.plots ?? {}), String(instance.visible ?? true)]);
  const calcRevision = hashStudyKey([
    dataRevision,
    instance.id,
    instance.type,
    descriptorVersion,
    canonicalize(instance.inputs),
    viewportRevision,
    anchorId,
  ]);
  return {
    descriptorVersion,
    ...(dataRevision ? { dataRevision } : {}),
    viewportDependency,
    ...(viewportRevision ? { viewportRevision } : {}),
    ...(anchorId ? { anchorId } : {}),
    styleRevision,
    calcRevision,
    renderRevision: hashStudyKey([calcRevision, styleRevision]),
  };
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
  /** Value semantics for formatting/parity. */
  valueDomain: StudyValueDomain;
  /** Human-readable unit. */
  unit?: string;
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
    const type = normalizeStudyPlotType(override?.type ?? plot.type);
    const markerShape =
      override?.markerShape ??
      plot.markerShape ??
      (type === "cross" ? "cross" : type === "circles" ? "circle" : type === "marker" ? "circle" : undefined);
    plots[plot.id] = {
      type,
      color: override?.color ?? plot.color,
      ...(plot.colorUp !== undefined ? { colorUp: plot.colorUp } : {}),
      ...(plot.colorDown !== undefined ? { colorDown: plot.colorDown } : {}),
      width: override?.width ?? plot.width ?? 1.5,
      dash: override?.dash ?? "solid",
      visible: override?.visible ?? true,
      opacity: override?.opacity ?? 1,
      ...(markerShape ? { markerShape } : {}),
      ...(override?.markerLocation ?? plot.markerLocation
        ? { markerLocation: override?.markerLocation ?? plot.markerLocation }
        : {}),
      ...(override?.size !== undefined || plot.size !== undefined
        ? { size: override?.size ?? plot.size }
        : {}),
      ...(override?.textColor !== undefined || plot.textColor !== undefined
        ? { textColor: override?.textColor ?? plot.textColor }
        : {}),
      ...(override?.backgroundColor !== undefined || plot.backgroundColor !== undefined
        ? { backgroundColor: override?.backgroundColor ?? plot.backgroundColor }
        : {}),
      ...(override?.offset !== undefined || plot.offset !== undefined
        ? { offset: override?.offset ?? plot.offset }
        : {}),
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
    valueDomain: studyValueDomain(definition),
    ...(definition.unit ? { unit: definition.unit } : {}),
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
