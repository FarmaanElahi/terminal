import { DataStore, SYMBOL_INFO, symbolSession } from "./core/data.js";
import { PriceScale, TimeScale, timeTicks } from "./core/scale.js";
import {
  expandFlatPriceRange,
  modeChangeEffect,
  priceToLogical,
  resolveBaseValue,
} from "./core/scale-model.js";
import type { ScaleMode } from "./core/scale-model.js";
import { chartTypeOption, isChartType, isCloseOnlyChartType, studySourceForChartType, CHART_TYPE_OPTIONS } from "./core/chart-types.js";
import type { BarPage, ChartFeed } from "./core/feed.js";
import { MarketDataFeed } from "./core/market-data-feed.js";
import type { FeedResolveOptions } from "./core/market-data-feed.js";
import type { MarketDataProvider, ProviderInfo, SymbolDescriptor } from "./core/provider.js";
import type { ProviderSummary, ResolvedSymbol } from "./core/provider-registry.js";
import type {
  SymbolSearchOptions,
  SymbolSearchPage,
} from "./core/symbol-search.js";
import type { ChartTypeOption, ChartTypeOptions, PreparedSeries } from "./core/chart-types.js";
import { alertConstantLevel, alertMatchesChart } from "@terminal/alerts-core";
import type {
  AlertCreateInput,
  AlertDefinition,
  AlertDefinitionPatch,
  AlertEvent,
  AlertProvider,
  AlertProviderChange,
  AlertStudyPlotOperand,
} from "@terminal/alerts-core";
import { WHEEL_PAN_PX_PER_NOTCH, normalizeWheelNotches, pinchMidpoint, pinchScale } from "./core/gestures.js";
import type { WheelPlatform } from "./core/gestures.js";
import { AxisController } from "./core/interaction/axis-controller.js";
import { resolveCursor } from "./core/interaction/cursor-controller.js";
import type { CursorInput, CursorToken } from "./core/interaction/cursor-controller.js";
import { KeyboardController } from "./core/interaction/keyboard-controller.js";
import type { KeyboardHost, KeyboardInput } from "./core/interaction/keyboard-controller.js";
import { PointerSession } from "./core/interaction/pointer-session.js";
import { SplitterController } from "./core/interaction/splitter-controller.js";
import { WheelController } from "./core/interaction/wheel-controller.js";
import { ViewportTransactions } from "./core/interaction/viewport-transaction.js";
import { HistoryPort } from "./core/history.js";
import type { HistoryRunOptions } from "./core/history.js";
import type {
  GesturePhase,
  GestureSurface,
  PriceScaleSnapshot,
  TimeViewportSnapshot,
} from "./core/interaction/types.js";
import { Telemetry } from "./core/telemetry.js";
import type { TelemetrySink } from "./core/telemetry.js";
import { ReplayController } from "./core/replay.js";
import type { ReplaySnapshot } from "./core/replay.js";
import { StudyEngine, StudyWorkerClient } from "./core/study-engine.js";
import { IndicatorRegistry } from "./core/indicator-registry.js";
import { IndicatorEvaluationCoordinator } from "./core/indicator-evaluation-coordinator.js";
import type { IndicatorRecord } from "./core/indicator-registry.js";
import { ScriptingEngineHost, ScriptingEngineRegistry, mergeScriptInputs } from "./core/script-engine.js";
import { ScriptDataBroker } from "./core/script-data-broker.js";
import type { ScriptDataBrokerOptions } from "./core/script-data-broker.js";
import type { ContextSelect, EngineAlert, EngineCapabilities, EngineContextSnapshot, ExecutionHandlers, ExecutionSession, FootprintBar, InputValue, LowerTimeframeSeries, PreparedScript, ScriptReference, ScriptingEngine } from "./core/script-engine.js";
import type {
  StudyDataPrefetchOptions,
  StudyDataRequirement,
  StudyDataTraceEntry,
} from "./core/study-model/data/gateway.js";
import { StudyDataError, planRequirement, seriesKey } from "./core/study-model/data/gateway.js";
import type { WorkerLike } from "./core/study-engine.js";
import { studyRegistry, resolveStudyColor } from "./core/study-definitions.js";
import { createStudyPlotOperand, studyInputsHash } from "./core/study-alert.js";
import type { StudyBarColorOverride, StudyContext, StudyEvaluation, StudyInstance, StudyPlotSchema, StudyPlotType, StudyCategory, StudyFillSchema, StudyInputSchema, StudyPane, StudyRuntime, StudyScale, StudySchema } from "./core/study-types.js";
import {
  effectiveStudyConfig,
  normalizeStudyConfig,
  studyPlotIsAlertable,
} from "./core/study-types.js";
import type { StudyLegendRow } from "./core/study-legend.js";
import { StudyModelRenderSource, resolveStudyModelBarColorOverrides } from "./core/study-model/consumers/render-source.js";
import { buildStudyRenderScene } from "./core/study-model/consumers/renderer.js";
import { createStudyScaleSources } from "./core/study-model/consumers/scale.js";
import { createStudyTimeline } from "./core/study-model/consumers/timeline.js";
import { assembleStudyRun } from "./core/study-model/assemble.js";
import type { StudyOutput, StudyOutputDraft } from "./core/study-model/types.js";
import { studyLegendRows } from "./core/study-legend.js";
import { DEFAULT_CHART_SETTINGS, cloneChartSettings, mergeChartSettings, resolveChartTheme } from "./core/chart-settings.js";
import type { ChartSettings, ChartSettingsPatch } from "./core/chart-settings.js";
import { createTimelineProjection } from "./core/timeline.js";
import type { TimelineProjection } from "./core/timeline.js";
import { alertLineChip, alertLineChipVisible } from "./core/alert-line.js";
import { studyBandRect } from "./render/study-band.js";
import type { AlertLineChip } from "./core/alert-line.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "./core/document.js";
import { instanceToPersistedStudy, persistedStudyToInstance } from "./core/study-model/persistence.js";
import type { ChartDocumentV1 } from "./core/document.js";
import {
  addPaneRelative,
  MAIN_PANE_ID,
  addPaneScale,
  createEmptyPaneLayout,
  deletePane,
  moveStudyRelative,
  moveStudyToPane,
  reconcilePaneLayout,
  reorderPane,
  resetPaneScaleRange,
  resizePaneBoundary,
  scaleModeCompatible,
  setPaneCollapsed,
  setPaneHeight,
  setPaneScaleLog,
  setPaneScaleRange,
  visiblePaneIds,
} from "./core/pane-layout.js";
import type { PaneLayoutState, PaneScaleState } from "./core/pane-layout.js";
import type { ScaleSource } from "./core/scale-source.js";
import type { StudyPriceLabel } from "./render/study-output-labels.js";
import type { StudyPlotHit } from "./render/study-output-hit.js";
import {
  DRAWING_TOOLS,
  DrawingEditSession,
  copyDrawing,
  createDrawing,
  drawingBounds,
  drawingCapabilities,
  drawingSettingsTabs,
  drawingTool,
  effectiveDrawingStyle,
  isDrawingVisibleForTimeframe,
  mergeDrawingPatch,
  parseDrawingDocument,
  reorderDrawing,
  screenPoints,
  serializeDrawingDocument,
} from "./core/drawings.js";
import type { DrawingCapabilities, DrawingPatch, DrawingSettingsTab, DrawingToolDefinition } from "./core/drawings.js";
import { buildDrawingGeometry } from "./core/drawing-geometry.js";
import { createDrawingSources } from "./core/drawing-source.js";
import { SHORTCUTS } from "./core/shortcuts.js";
import type { ShortcutDefinition } from "./core/shortcuts.js";
import { clamp, formatPercent } from "./core/utils.js";
import { defaultVisibleBars, formatTimeframe, parseScriptTimeframe, timeframeEquals, timeframeStepMs } from "./core/timeframe.js";
import {
  normalizeFeedTimeframeConfig,
  resolveFeedTimeframeConfig,
  timeframeConfigEquals,
  validateTimeframe as validateTimeframeRequest,
} from "./core/feed-config.js";
import type { FeedTimeframeConfig, FeedTimeframeConfigInput, TimeframeValidation } from "./core/feed-config.js";
import {
  CHART_TYPE_RENDERERS,
  FONT_STACK,
  THEMES,
  LayerStack,
  computeLayout,
  computePaneLayout,
  resolvedStudyPriceLabels,
} from "./render/renderer.js";
import type { ThemeName, RenderState } from "./render/renderer.js";
import { InvalidationLevel, InvalidationMask, legacyInvalidationEvent } from "./render/invalidation.js";
import type { InvalidationEvent, LegacyInvalidation } from "./render/invalidation.js";
import { PaneViewRegistry, createStageATargets } from "./render/render-source.js";
import type { FramePlan, FrameScope, RenderTarget, RenderViewport } from "./render/render-source.js";
import { createChartSources } from "./render/chart-sources.js";
import type { ChartSourceRegistration } from "./render/chart-sources.js";
import type {
  Bar,
  ChartLayout,
  ChartPoint,
  ChartTheme,
  ChartTool,
  ChartType,
  DataPoint,
  Drawing,
  DrawingAnchor,
  DrawingHandleHover,
  DrawingType,
  HoverState,
  PaneLayoutRect,
  PaneScaleSide,
  PendingDrawing,
  PendingPreview,
  PriceScaleMode,
  Timeframe,
  TimeTick,
  VisibleRange,
} from "./core/types.js";

/** Distinct theme tokens used when a new plot would repeat an existing color. */
const STUDY_COLOR_PALETTE = ["series", "sma20", "sma50", "rsi", "up", "down"] as const;
const TOOLS = new Set<ChartTool>(["cursor", ...DRAWING_TOOLS.map((tool) => tool.type)]);

/**
 * reference platform price-scale margins are fractions of pane height. Atlas's
 * legacy `margins.topPercent/bottomPercent` defaults were range percentages;
 * Step 2 maps the legacy 20/20 pair to the documented 10/8 height defaults.
 * T09/T10 should replace this bridge with explicit height-margin fields.
 */
const DEFAULT_SCALE_MARGIN_TOP = 0.1;
const DEFAULT_SCALE_MARGIN_BOTTOM = 0.08;
const MAX_SCALE_MARGIN_PERCENT = 30;

function scaleModeForPolicy(mode: PriceScaleMode): ScaleMode {
  return mode === "linear" ? "normal" : mode;
}

function copyChartTypeOptions(options: ChartTypeOptions | undefined): ChartTypeOptions {
  const copy: ChartTypeOptions = {};
  for (const [key, value] of Object.entries(options ?? {})) {
    if (value !== undefined && value !== null && Number.isFinite(value)) {
      (copy as Record<string, number>)[key] = value;
    }
  }
  return copy;
}

function sameAnchor(a: DrawingAnchor, b: DrawingAnchor): boolean {
  return a.t === b.t && Math.abs(a.price - b.price) < 1e-9;
}

export type { ChartFeed, BarPage } from "./core/feed.js";

export interface LegendPayload {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  /**
   * Index into the legend bar's series space. It is the display index for
   * bar-set styles (Renko/Kagi/P&F/line break/HA) and the source index for
   * ordinary styles and drawdown.
   */
  index: number;
  /** Display index under the cursor; differs for sequence chart types. */
  displayIndex: number;
  /** Source bar index backing the display bar. */
  sourceIndex: number;
  /** Length of the index space used by `index` (display or source). */
  total: number;
  /** Legend bar: display bar for bar-set styles, source bar otherwise. */
  bar: Bar;
  /** Raw source bar when `bar` is a transformed display bar. */
  sourceBar?: Bar | null;
  previousClose: number;
  change: number;
  changePct: number;
  /** Display-series close (e.g. drawdown percent) when it differs from the source bar. */
  chartValue?: number | null;
  chartValueLabel?: string;
  genericStudies?: StudyLegendRow[];
}

export interface StatusPayload {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  bars: number;
  frameMs: number;
  scaleMode: PriceScaleMode;
  loading: boolean;
  replay?: ReplaySnapshot | null;
}

export interface LoadingPayload {
  loading: boolean;
  symbol: string;
  timeframe: Timeframe;
}

export interface SymbolPayload {
  symbol: string;
  timeframe: Timeframe;
}

export interface TimeframeConfigPayload {
  symbol: string;
  timeframe: Timeframe;
  config: FeedTimeframeConfig;
  /** True when the config or selected timeframe changed. */
  changed: boolean;
  /** Present when an unavailable timeframe was replaced by the feed default. */
  reason?: string;
}

export interface CrosshairPayload {
  index: number;
  time: number;
  price: number;
  x: number;
  y: number;
  /** Vertical position within the main pane, 0 at the top and 1 at the bottom. */
  yRatio: number;
}

export interface ViewportPayload extends ViewportSnapshot {
  symbol: string;
  timeframe: Timeframe;
  /** Timestamp at the first visible display bar. */
  fromTime: number;
  /** Timestamp at the last visible display bar. */
  toTime: number;
}

export interface PaneScaleControl {
  paneId: string;
  scaleId: string | null;
  /** True when the pane's primary scale follows the visible data. */
  auto: boolean;
  /** True when the primary scale uses logarithmic projection. */
  log: boolean;
  /** False for bounded and volume panes, where a log projection is invalid. */
  canLog: boolean;
}

export interface PaneLayoutPayload {
  paneLayout: PaneLayoutState;
  layout: ChartLayout | null;
  maximizedPaneId: string | null;
  scaleControls: PaneScaleControl[];
}

export interface DrawingsPayload {
  /** `symbol|timeframe` bucket that changed. */
  key: string;
  drawings: readonly Drawing[];
}

export interface HistoryPayload {
  canUndo: boolean;
  canRedo: boolean;
}

export interface SelectionPayload {
  hasSelection: boolean;
}

export interface DrawingSettingsPayload {
  id: string;
  type: DrawingType;
}

export interface StudySettingsPayload {
  /** Exact study instance id, not the type alone. */
  id: string;
  /** Study type, e.g. "ema". */
  type: string;
  plotId: string;
  plotType: string;
  kind: "plot" | "price-label";
}

export interface ViewportSnapshot {
  from: number;
  to: number;
  barSpacing: number;
  firstBar: number;
  rightOffset: number;
}

export interface AlertsPayload {
  definitions: readonly AlertDefinition[];
}

/** Screen-space marker supplied by the chart cache to the overlay renderer. */
export interface AlertMarker {
  id: string;
  alertId: string;
  label: string;
  time: number;
  value: number;
  paneId?: string;
  scaleId?: string | null;
}

export interface StudyAlertDescriptor {
  instanceId: string;
  studyType: string;
  studyName: string;
  plots: { id: string; title: string; visible: boolean }[];
  inputsHash: string;
}

export type AtlasChartEventName =
  | "symbol"
  | "chartType"
  | "loading"
  | "error"
  | "legend"
  | "status"
  | "history"
  | "selection"
  | "tool"
  | "scale"
  | "alert"
  | "alerts"
  | "settings"
  | "crosshair"
  | "viewport"
  | "drawings"
  | "drawingSettings"
  | "studySettings"
  | "timeframeConfig"
  | "paneLayout"
  | "studies"
  | "studyAlert"

export interface AddScriptStudyOptions {
  /** Optional stable instance id (used when restoring a workspace). */
  id?: string;
  reference: ScriptReference;
  inputs?: Record<string, InputValue>;
  props?: Record<string, InputValue>;
  config?: Partial<Pick<StudyInstance, "visible" | "pane" | "scale" | "paneId" | "scaleId" | "noScale" | "plots" | "precision" | "labelsOnPriceScale" | "valuesInStatusLine" | "inputsInStatusLine">>;
}

interface ScriptStudyRuntime {
  prepared: PreparedScript;
  definition: StudySchema;
  reference: ScriptReference;
  instance: StudyInstance;
  session: ExecutionSession;
  /** Budget identity for the current engine invocation. */
  dataRunId: string;
  dataRunSeq: number;
  /** Hidden instances keep their schema/model but do not execute. */
  suspended?: boolean;
}

/**
 * Vela-style control surface for the chart-owned market data feed.
 *
 * `registerProvider` is available when the chart owns a `MarketDataFeed`
 * (the default) or when the host passes one explicitly. A plain custom
 * `ChartFeed` manages its own routing and exposes no provider registry.
 */
export interface ChartDataControl {
  readonly feed: ChartFeed;
  readonly ownsFeed: boolean;
  readonly canRegisterProviders: boolean;
  registerProvider(name: string, provider: MarketDataProvider): ChartDataControl;
  unregisterProvider(name: string): boolean;
  hasProvider(name: string): boolean;
  getProvider(name: string): MarketDataProvider | undefined;
  providers(): ProviderSummary[];
  symbols(provider?: string): Promise<SymbolDescriptor[]>;
  symbolsNow(provider?: string): SymbolDescriptor[];
  searchSymbols(query: string, options?: SymbolSearchOptions): Promise<SymbolSearchPage>;
  searchSymbolsNow(query: string, options?: SymbolSearchOptions): SymbolSearchPage;
  resolve(symbol: string, options?: FeedResolveOptions): Promise<ResolvedSymbol | null>;
  resolveNow(symbol: string, options?: FeedResolveOptions): ResolvedSymbol | null;
  canonicalSymbol(symbol: string): string | null;
  displayPrefix(symbol: string): string | null;
  ready(): Promise<void>;
  onProvidersChanged(listener: () => void): () => void;
}

function pendingFeedTimeframeConfig(timeframe: Timeframe): FeedTimeframeConfig {
  return normalizeFeedTimeframeConfig({
    supportedTimeframes: [timeframe],
    defaultTimeframe: timeframe,
    allowCustomIntervals: false,
    baseTimeframe: timeframe,
    supportsTicks: true,
    supportsVolumeBars: true,
    supportsRangeBars: true,
    trades: true,
  });
}

export interface AtlasChartOptions {
  /**
   * Optional custom chart feed. When omitted the chart owns a
   * `MarketDataFeed`; register providers through `chart.data`.
   * When supplied, this feed overrides the internal one.
   */
  feed?: ChartFeed;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
  chartTypeOptions?: ChartTypeOptions;
  theme?: ThemeName;
  settings?: ChartSettingsPatch;
  /** Declarative study instances from the generic study framework. */
  studyInstances?: StudyInstance[];
  /** Optional custom native study runtime. */
  studyRuntime?: StudyRuntime;
  /** Optional scripting engines registered for this chart. */
  scriptEngines?: readonly ScriptingEngine[];
  /**
   * Host overrides for script-study secondary data: cache limits, budgets,
   * timeout, lower-timeframe loader and footprint loader.
   */
  studyData?: ScriptDataBrokerOptions;
  /** Optional worker for asynchronous native-study evaluation; main-series paint stays synchronous. */
  studyWorker?: WorkerLike | null;
  /** Host-level alert provider. The chart renders it but never evaluates it. */
  alertProvider?: AlertProvider | null;
  /** Persisted pane order/heights/collapse/scales. */
  paneLayout?: PaneLayoutState | null;
  /** Optional shell prompt for text/callout drawings. Return null to cancel. */
  onTextRequest?: (tool: DrawingType) => string | null;
  /**
   * Opt-in persistence. Default `false` means the chart performs no storage
   * reads or writes. `key` should be unique per chart instance.
   */
  persistence?: false | { storage?: Storage; key: string };
  /** @deprecated Use `persistence`. */
  storage?: Storage | null;
  /** @deprecated Use `persistence`. */
  storageKey?: string;
  telemetry?: TelemetrySink;
  onLegend?: (payload: LegendPayload) => void;
  onStatus?: (payload: StatusPayload) => void;
  onLoading?: (payload: LoadingPayload) => void;
  onSymbol?: (payload: SymbolPayload) => void;
  onTimeframeConfig?: (payload: TimeframeConfigPayload) => void;
  onChartType?: (chartType: ChartType) => void;
  onHistory?: (payload: HistoryPayload) => void;
  onSelection?: (payload: SelectionPayload) => void;
  onTool?: (tool: ChartTool) => void;
  /** Fired when a drawing requests the expanded settings UI (double-click). */
  onDrawingSettings?: (payload: DrawingSettingsPayload) => void;
  /** Fired when a study plot or indicator price label is double-clicked. */
  onStudySettings?: (payload: StudySettingsPayload) => void;
  onScale?: (mode: PriceScaleMode) => void;
  onAlert?: (events: AlertEvent[]) => void;
  /** Fired when a script indicator emits an engine alert event. */
  onStudyAlert?: (alert: EngineAlert) => void;
  /** Fired after a script indicator updates its model/schema. */
  /** Provider-backed alert definitions were created/updated/deleted. */
  onAlerts?: (payload: AlertsPayload) => void;
  onSettings?: (settings: ChartSettings) => void;
  onCrosshair?: (payload: CrosshairPayload | null) => void;
  onViewport?: (payload: ViewportPayload) => void;
  onDrawings?: (payload: DrawingsPayload) => void;
  onPaneLayout?: (payload: PaneLayoutPayload) => void;
  /** Fired whenever the evaluated study list changes, including worker completion. */
  onStudies?: (evaluations: readonly StudyEvaluation[]) => void;
  onError?: (error: unknown) => void;
}

/** Semantic version of the public chart API implemented by this package. */
export const ATLAS_CHART_API_VERSION = "0.1.0";

export type AtlasChartReadyState = "idle" | "loading" | "ready" | "error" | "destroyed";

export type AtlasChartErrorCode =
  | "feed"
  | "timeframe"
  | "import"
  | "render"
  | "destroy"
  | "unknown";

export class AtlasChartError extends Error {
  readonly code: AtlasChartErrorCode;
  readonly recoverable: boolean;
  override readonly cause?: unknown;

  constructor(
    code: AtlasChartErrorCode,
    message: string,
    options: { cause?: unknown; recoverable?: boolean } = {},
  ) {
    super(message);
    this.name = "AtlasChartError";
    this.code = code;
    this.cause = options.cause;
    this.recoverable = options.recoverable ?? code !== "destroy";
  }
}

export type Unsubscribe = () => void;

export interface AtlasChartEventMap {
  symbol: SymbolPayload;
  chartType: ChartType;
  loading: LoadingPayload;
  error: AtlasChartError;
  legend: LegendPayload;
  status: StatusPayload;
  history: HistoryPayload;
  selection: SelectionPayload;
  tool: ChartTool;
  scale: PriceScaleMode;
  alert: AlertEvent[];
  alerts: AlertsPayload;
  settings: ChartSettings;
  crosshair: CrosshairPayload | null;
  viewport: ViewportPayload;
  drawings: DrawingsPayload;
  drawingSettings: DrawingSettingsPayload;
  studySettings: StudySettingsPayload;
  timeframeConfig: TimeframeConfigPayload;
  paneLayout: PaneLayoutPayload;
  /** Evaluated study list, including async worker completion. */
  studies: readonly StudyEvaluation[];
  /** A script indicator emitted an alert event. */
  studyAlert: EngineAlert;
  /** A script indicator produced a new model/schema. */
}

export interface ChartCapabilities {
  chartTypes: readonly ChartType[];
  studies: readonly string[];
  drawingTools: readonly DrawingType[];
  timeframes: readonly Timeframe[];
  panes: boolean;
  replay: boolean;
  /** True only when an alert provider is attached. */
  alerts: boolean;
  customStudies: boolean;
  /** Registered scripting-engine language ids, in registration order. */
  scriptEngines: readonly string[];
}

export interface AtlasChartState {
  version: string;
  ready: boolean;
  readyState: AtlasChartReadyState;
  loading: boolean;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: ThemeName;
  viewport: ViewportSnapshot;
  panes: {
    layout: PaneLayoutState;
    scaleControls: PaneScaleControl[];
    maximizedPaneId: string | null;
  };
  legend: LegendPayload | null;
  status: StatusPayload;
  capabilities: ChartCapabilities;
  persistence: { enabled: boolean; key: string | null };
}

export interface DrawingEditor {
  begin(drawingId: string): boolean;
  preview(patch: DrawingPatch): boolean;
  commit(): boolean;
  cancel(): boolean;
  bounds(): { left: number; right: number; top: number; bottom: number } | null;
  pointAt(drawingId: string): ChartPoint | null;
}

export interface StudyCatalogEntry {
  id: string;
  /** Execution path for the catalog entry. */
  kind: "native" | "script";
  /** Native or the scripting-engine language id. */
  engine: string;
  name: string;
  shortName: string;
  category: StudyCategory;
  inputs: readonly StudyInputSchema[];
  plots: readonly StudyPlotSchema[];
  fills: readonly StudyFillSchema[];
  pane: StudyPane;
  scale: StudyScale;
  band: boolean;
  warmup: number;
  requires: readonly string[];
  /** Engine limits/abilities for script entries; absent for native studies. */
  capabilities?: EngineCapabilities;
}

export interface DrawingToolInfo extends DrawingToolDefinition {
  capabilities: DrawingCapabilities;
  settingsTabs: readonly DrawingSettingsTab[];
}

function toAtlasChartError(value: unknown, code: AtlasChartErrorCode = "unknown"): AtlasChartError {
  if (value instanceof AtlasChartError) return value;
  const message =
    value instanceof Error
      ? value.message
      : typeof value === "string"
        ? value
        : "Chart operation failed";
  return new AtlasChartError(code, message, { cause: value });
}

function cloneLegendPayload(payload: LegendPayload): LegendPayload {
  return {
    ...payload,
    bar: { ...payload.bar },
    sourceBar: payload.sourceBar ? { ...payload.sourceBar } : payload.sourceBar,
    genericStudies: payload.genericStudies?.map((row) => ({
      ...row,
      plots: row.plots.map((plot) => ({ ...plot })),
    })),
  };
}

interface DirtyState {
  grid: boolean;
  data: boolean;
  drawings: boolean;
  overlay: boolean;
}

interface PanState {
  x: number;
  y: number;
  moved: boolean;
}

interface HandleDrag {
  drawingId: string;
  pointIndex: number;
  kind: "handle" | "body";
  before: Drawing;
  moved: boolean;
  startPoint: ChartPoint;
  startPrice: number;
  startTime: number;
}

export type { DrawingPatch } from "./core/drawings.js";

export class AtlasChart {
  readonly host: HTMLElement;
  readonly options: AtlasChartOptions;
  readonly feed: ChartFeed;
  readonly data: ChartDataControl;
  private readonly _providerFeed: MarketDataFeed | null;
  private readonly _ownsFeed: boolean;
  private _initialFeedPending = false;
  private _initialLoadScheduled = false;
  private _feedTimeframeConfig: FeedTimeframeConfig;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  themeName: ThemeName;
  theme: ChartTheme;
  settings: ChartSettings;
  scaleMode: PriceScaleMode = "linear";
  chartTypeOptions: ChartTypeOptions;
  readonly studyEngine: StudyEngine;
  private readonly _studyWorker: StudyWorkerClient | null;
  private _studyWorkerToken = 0;
  private _studyMutation: StudyContext["dataMutation"] = "none";
  private readonly _indicatorRegistry = new IndicatorRegistry();
  private readonly _scriptEngines = new ScriptingEngineRegistry();
  private readonly _scriptSessions = new Map<string, ScriptStudyRuntime>();
  private readonly _scriptDefinitions = new Map<string, StudySchema>();
  private readonly _evaluations = new IndicatorEvaluationCoordinator();
  private readonly _secondaryLoads = new Set<string>();
  private readonly _secondaryFailures = new Set<string>();
  private readonly _compareModeOwners = new Set<string>();
  private _compareModeRestore: PriceScaleMode | null = null;
  private readonly _scriptDataBroker: ScriptDataBroker;
  private readonly _scriptHost: ScriptingEngineHost;
  get studyInstances(): StudyInstance[] {
    return this._indicatorRegistry.instances();
  }
  studyEvaluations: StudyEvaluation[] = [];
  private _studyPaletteCursor = 0;
  paneLayout: PaneLayoutState = createEmptyPaneLayout();
  readonly paneScales = new Map<string, PriceScale>();
  maximizedPaneId: string | null = null;
  paneScrollTop = 0;
  replay: ReplayController | null = null;
  readonly alertProvider: AlertProvider | null;
  private _alertDefinitions: AlertDefinition[] = [];
  private _alertEvents: AlertEvent[] = [];
  private readonly _alertUnsubs: (() => void)[] = [];
  readonly telemetry: Telemetry;

  readonly store = new DataStore();
  preparedSeries: PreparedSeries = { ...CHART_TYPE_RENDERERS.candle.prepare([]), revision: 0 };
  private _timeline: TimelineProjection | null = null;
  private _timelineKey = "";
  /** Display bars currently painted. Derived from `preparedSeries`. */
  get paintBars(): readonly Bar[] {
    return this.preparedSeries.bars;
  }
  readonly priceScale = new PriceScale();
  readonly timeScale = new TimeScale();
  layout: ChartLayout | null = null;
  visible: VisibleRange = { from: 0, to: 0 };

  readonly layers: LayerStack;
  readonly renderTargets: RenderTarget[];
  readonly chartSources: ChartSourceRegistration[];
  readonly registry = new PaneViewRegistry();
  private _mask = InvalidationMask.full();
  private _layoutRevision = 1;
  private _styleRevision = 0;
  private _themeRevision = 0;
  private _chartTypeRevision = 0;
  tool: ChartTool = "cursor";
  drawings: Drawing[] = [];
  readonly drawingsByKey = new Map<string, Drawing[]>();
  selectedId: string | null = null;
  pending: PendingDrawing | null = null;
  pointer: ChartPoint | null = null;
  hover: HoverState | null = null;
  hoveredHandle: DrawingHandleHover | null = null;
  panning: PanState | null = null;
  loadToken = 0;
  private _feedRequestId = 0;
  private _feedAbort: AbortController | null = null;
  private _unsubscribeBars: (() => void) | null = null;
  private _subscriptionKey = "";
  private _backfillAbort: AbortController | null = null;
  private _backfillRequestId = 0;
  private _backfillPending = false;
  private _backfillExhausted = false;
  destroyed = false;
  raf = 0;
  dirty: DirtyState = { grid: true, data: true, drawings: true, overlay: true };
  readonly stats = {
    frameMs: 0,
    resizeCount: 0,
    resizeSkipped: 0,
    resizePaintCount: 0,
    resizeScheduled: 0,
    frames: 0,
    paintErrors: 0,
    layerPaints: { grid: 0, data: 0, drawings: 0, overlay: 0 },
  };
  readonly storageKey: string;
  private _legendKey = "";
  private _viewportKey = "";
  private _crosshairKey = "";
  private _paneScaleControlKey = "";
  private _lastStatusAt = -Infinity;
  private _loading = false;
  private resizeObserver: ResizeObserver | null = null;
  private _preparedKey = "";
  private _preparedCache: PreparedSeries | null = null;
  private _preparedRevision = 0;
  private _studyVisibleKey = "";
  private _handleDrag: HandleDrag | null = null;
  private _drawingEdit: { id: string; session: DrawingEditSession } | null = null;
  private readonly _pointer = new PointerSession();
  private readonly _wheel = new WheelController();
  private readonly _splitter = new SplitterController();
  private _splitterBefore: { layout: PaneLayoutState; boundaryIndex: number } | null = null;
  private readonly _touchPointers = new Map<number, ChartPoint>();
  private _pinch: { startDistance: number; lastScale: number } | null = null;
  private readonly _viewportTransactions: ViewportTransactions;
  private readonly _axis = new AxisController();
  private readonly _keyboard: KeyboardController;
  private readonly _platform: WheelPlatform;
  private _hostRect: DOMRect | null = null;
  private _hoveredDrawingId: string | null = null;
  private _storage: Storage | null = null;
  private _resizeFrame = 0;
  private _resizeKey = "";
  private _resizing = false;
  private _stateStorageKey: string;
  private _persistTimer: ReturnType<typeof setTimeout> | null = null;
  private _a11y: HTMLElement | null = null;
  private _studyTooltip: HTMLDivElement | null = null;
  private readonly _explicitSymbol: boolean;
  private readonly _explicitTimeframe: boolean;

  readonly history: HistoryPort;
  readonly editor: DrawingEditor;

  private readonly _listeners = new Map<AtlasChartEventName, Set<(payload: unknown) => void>>();
  private readonly _studyModelSources = new Map<string, StudyModelRenderSource>();
  private readonly _studyModelSourceCleanups = new Map<string, () => void>();
  private readonly _studyOutputs = new Map<string, StudyOutput>();
  private readonly _studyOutputSequences = new Map<string, number>();
  private readonly _studyOutputSources = new Map<string, {
    source: StudyModelRenderSource;
    cleanup: () => void;
  }>();
  private _legendPayload: LegendPayload | null = null;
  private _readyState: AtlasChartReadyState = "idle";
  private readonly _readyPromise: Promise<void>;
  private _resolveReady!: () => void;
  private _rejectReady!: (reason?: unknown) => void;
  private _readySettled = false;
  private readonly _hostRole: string | null;
  private readonly _hostAriaLabel: string | null;
  private readonly _hostTabIndex: string | null;

  private readonly _onPointerDown: (event: PointerEvent) => void;
  private readonly _onPointerMove: (event: PointerEvent) => void;
  private readonly _onPointerUp: (event: PointerEvent) => void;
  private readonly _onPointerCancel: (event: PointerEvent) => void;
  private readonly _onLostCapture: (event: PointerEvent) => void;
  private readonly _onPointerLeave: () => void;
  private readonly _onWheel: (event: WheelEvent) => void;
  private readonly _onDoubleClick: (event: MouseEvent) => void;
  private readonly _onKeyDown: (event: KeyboardEvent) => void;
  private readonly _onKeyUp: (event: KeyboardEvent) => void;
  private readonly _onWindowBlur: () => void;
  private readonly _onVisibilityChange: () => void;
  private readonly _onBeforeUnload: () => void;

  constructor(host: HTMLElement, options: AtlasChartOptions = {}) {
    this.host = host;
    this.options = options;
    const feed = options.feed ?? new MarketDataFeed();
    this.feed = feed;
    this._providerFeed = feed instanceof MarketDataFeed ? feed : null;
    this._ownsFeed = options.feed == null;
    this.symbol = options.symbol ?? "NVDA";
    this._explicitSymbol = options.symbol !== undefined;
    this._explicitTimeframe = options.timeframe !== undefined;
    this._initialFeedPending = this._providerFeed != null &&
      this._providerFeed.providers().length === 0;
    const initialTimeframe = options.timeframe ?? "1D";
    this._feedTimeframeConfig = this._initialFeedPending
      ? pendingFeedTimeframeConfig(initialTimeframe)
      : resolveFeedTimeframeConfig(this.feed, this.symbol, initialTimeframe);
    this.timeframe = options.timeframe ?? this._feedTimeframeConfig.defaultTimeframe;
    this.data = this._createDataControl();
    this.chartType = isChartType(options.chartType) ? options.chartType : "candle";
    this.chartTypeOptions = copyChartTypeOptions(options.chartTypeOptions);
    this.studyEngine = new StudyEngine({
      registry: studyRegistry,
      runtime: options.studyRuntime,
    });
    for (const engine of options.scriptEngines ?? []) this._scriptEngines.register(engine);
    this._scriptDataBroker = new ScriptDataBroker(
      (query) => this._loadScriptSeries(query),
      {
        ...(options.studyData ?? {}),
        loadLowerTimeframe: options.studyData?.loadLowerTimeframe
          ?? (async (query) => this._loadScriptLowerTimeframe(query)),
        closedThrough: options.studyData?.closedThrough
          ?? (() => this._scriptClosedThrough()),
      },
    );
    this._scriptHost = new ScriptingEngineHost(this._scriptEngines, {
      getBars: () => this._sourceBars(),
      getMarket: () => this._scriptMarket(),
      getVisibleRange: () => this._scriptVisibleRange(),
      fetchSeries: (symbol, timeframe, range, runId) => this._fetchScriptSeries(symbol, timeframe, range, runId),
      fetchLowerTimeframe: (symbol, timeframe, range, runId) => this._fetchScriptLowerTimeframe(symbol, timeframe, range, runId),
      ...(options.studyData?.loadFootprint
        ? { fetchFootprint: (symbol: string, timeframe: string, range: { from?: number; to?: number; limit?: number; session?: string }, runId?: string) => this._fetchScriptFootprint(symbol, timeframe, range, runId) }
        : {}),
    });
    const initialStudies = options.studyInstances ?? [];
    this._replaceStudyInstances(this._nativeStudyInstances(initialStudies));
    this._restoreScriptInstances(this._scriptStudyInstances(initialStudies));
    this._studyWorker = options.studyWorker
      ? new StudyWorkerClient(options.studyWorker, this.studyEngine)
      : null;
    this.telemetry = new Telemetry(options.telemetry ?? null);
    this.alertProvider = options.alertProvider ?? null;
    this.themeName = options.theme ?? "dark";
    this.settings = mergeChartSettings(DEFAULT_CHART_SETTINGS, options.settings ?? {});
    this.chartTypeOptions = copyChartTypeOptions({
      ...this.settings.symbol.chartTypeOptions,
      ...this.chartTypeOptions,
    });
    this.settings.symbol.chartTypeOptions = copyChartTypeOptions(this.chartTypeOptions);
    this.scaleMode = this.settings.scales.mode;
    this.theme = resolveChartTheme(THEMES[this.themeName] ?? THEMES.dark, this.settings);
    const persistence =
      options.persistence === undefined
        ? options.storageKey !== undefined
          ? { key: options.storageKey, storage: options.storage }
          : false
        : options.persistence;
    this.storageKey = persistence === false ? "" : persistence.key;
    this._stateStorageKey = this.storageKey ? `${this.storageKey}:state` : "";
    if (persistence !== false) {
      try {
        this._storage = persistence.storage === undefined ? window.localStorage : persistence.storage;
      } catch {
        this._storage = null;
      }
    }
    this._hostRole = host.getAttribute("role");
    this._hostAriaLabel = host.getAttribute("aria-label");
    this._hostTabIndex = host.getAttribute("tabindex");
    this._readyPromise = new Promise<void>((resolve, reject) => {
      this._resolveReady = resolve;
      this._rejectReady = reject;
    });
    this._readyPromise.catch(() => {
      // The host may never await readiness; keep destroy from surfacing as an
      // unhandled rejection while still rejecting explicit consumers.
    });

    this.layers = new LayerStack(host);
    this.renderTargets = [...createStageATargets()];
    for (const target of this.renderTargets) this.registry.registerTarget(target);
    this.chartSources = [...createChartSources()];
    for (const registration of this.chartSources) {
      this.registry.registerSource(registration.source);
      this.registry.registerView(
        registration.source.id,
        registration.targetId,
        registration.view,
      );
    }
    this.layers.onBitmapChange = () => {
      this._resizeKey = "";
      this.invalidateEvent({
        type: "dpr",
        bitmapWidth: this.layers.bitmapWidth,
        bitmapHeight: this.layers.bitmapHeight,
      });
    };
    this._installAccessibility();
    let editorId: string | null = null;
    this.editor = {
      begin: (drawingId: string) => {
        const ok = this.beginDrawingEdit(drawingId);
        editorId = ok ? drawingId : null;
        return ok;
      },
      preview: (patch: DrawingPatch) => (editorId ? this.previewDrawing(editorId, patch) : false),
      commit: () => {
        const ok = this.commitDrawingEdit();
        if (ok) editorId = null;
        return ok;
      },
      cancel: () => {
        const ok = this.cancelDrawingEdit();
        if (ok) editorId = null;
        return ok;
      },
      bounds: () => this.getSelectionBounds(),
      pointAt: (drawingId: string) => this.drawingScreenPoint(drawingId),
    };
    this._initAlerts();
    this._loadStoredState();
    this._syncAlertCache();
    if (options.paneLayout) this.paneLayout = options.paneLayout;
    this._syncPaneLayout();
    if (!this._initialFeedPending) this._refreshFeedTimeframeConfig(false);
    this._loadStoredDrawings();
    this._applyViewportSettings();

    this.history = new HistoryPort({
      onChange: () => {
        this._emitHistory();
        this._persistDrawings();
      },
    });
    this._viewportTransactions = new ViewportTransactions(this.history, {
      captureTime: () => ({ firstBar: this.timeScale.firstBar, barSpacing: this.timeScale.barSpacing }),
      restoreTime: (snapshot) => {
        this.timeScale.barSpacing = this.timeScale.clampBarSpacing(snapshot.barSpacing);
        this.timeScale.firstBar = snapshot.firstBar;
        this.timeScale.clampToData(this._seriesLength());
      },
      captureScale: (paneId, scaleId) => this._captureScaleSnapshot(paneId, scaleId),
      restoreScale: (snapshot) => this._restoreScaleSnapshot(snapshot),
    });
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this._onLostCapture = this._handleLostCapture.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onDoubleClick = this._handleDoubleClick.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onWindowBlur = this._handleWindowBlur.bind(this);
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onBeforeUnload = () => this._persistStateNow();
    this._platform =
      typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "mac" : "other";
    this._keyboard = new KeyboardController(this._keyboardHost());

    this._bind();
    this._observeResize();
    this._updateCursor();
    this._readyState = "loading";
    if (!this._initialFeedPending) this._startInitialLoad();
  }

  private _createDataControl(): ChartDataControl {
    const control: ChartDataControl = {
      feed: this.feed,
      ownsFeed: this._ownsFeed,
      canRegisterProviders: this._providerFeed != null,
      registerProvider: (name, provider) => {
        this._registerProvider(name, provider);
        return control;
      },
      unregisterProvider: (name) => this._unregisterProvider(name),
      hasProvider: (name) => this._providerFeed?.hasProvider(name) ?? false,
      getProvider: (name) => this._providerFeed?.getProvider(name),
      providers: () => this._providerFeed?.providers() ?? [],
      symbols: (provider) => this._providerFeed?.symbols(provider) ?? Promise.resolve([]),
      symbolsNow: (provider) => this._providerFeed?.symbolsNow(provider) ?? [],
      searchSymbols: (query, options) =>
        this._providerFeed?.searchSymbols(query, options) ?? Promise.resolve({ results: [], total: 0 }),
      searchSymbolsNow: (query, options) =>
        this._providerFeed?.searchSymbolsNow(query, options) ?? { results: [], total: 0 },
      resolve: (symbol, options) => this._providerFeed?.resolve(symbol, options) ?? Promise.resolve(null),
      resolveNow: (symbol, options) => this._providerFeed?.resolveNow(symbol, options) ?? null,
      canonicalSymbol: (symbol) => this._providerFeed?.canonicalSymbol(symbol) ?? null,
      displayPrefix: (symbol) => this._providerFeed?.displayPrefix(symbol) ?? null,
      ready: () => this._providerFeed?.ready() ?? Promise.resolve(),
      onProvidersChanged: (listener) =>
        this._providerFeed?.onProvidersChanged(listener) ?? (() => {}),
    };
    return control;
  }

  private _registerProvider(name: string, provider: MarketDataProvider): void {
    if (this.destroyed) {
      throw new AtlasChartError("destroy", "Cannot register a provider on a destroyed chart.");
    }
    const feed = this._providerFeed;
    if (!feed) {
      throw new AtlasChartError(
        "feed",
        "Provider registration requires the chart-owned MarketDataFeed. A custom ChartFeed manages its own providers.",
        { recoverable: true },
      );
    }
    feed.registerProvider(name, provider);

    if (this._initialFeedPending) {
      if (!this._initialLoadScheduled) {
        this._initialLoadScheduled = true;
        // A microtask lets a host register several providers in one turn before
        // the first load commits to a default provider.
        queueMicrotask(() => {
          this._initialLoadScheduled = false;
          if (this.destroyed) return;
          if (!feed.providers().length) {
            this._initialFeedPending = true;
            return;
          }
          this._initialFeedPending = false;
          this._refreshFeedTimeframeConfig(true);
          if (!this._explicitTimeframe) {
            this.timeframe = this._feedTimeframeConfig.defaultTimeframe;
          }
          this._startInitialLoad();
        });
      }
      return;
    }

    const changed = this._refreshFeedTimeframeConfig(true);
    if (changed) this._startInitialLoad();
  }

  private _unregisterProvider(name: string): boolean {
    const feed = this._providerFeed;
    if (!feed) return false;
    const removed = feed.unregisterProvider(name);
    if (removed) {
      const changed = this._refreshFeedTimeframeConfig(true);
      if (changed) this._startInitialLoad();
    }
    return removed;
  }

  private _startInitialLoad(): void {
    if (this.destroyed || this._initialFeedPending) return;
    void this.loadData().catch((error: unknown) => {
      this._failReady(toAtlasChartError(error, "feed"));
    });
  }

  private _installAccessibility(): void {
    this.host.setAttribute("role", "application");
    if (!this.host.hasAttribute("aria-label")) {
      this.host.setAttribute(
        "aria-label",
        "Interactive financial chart. Use Tab to focus, arrow keys to pan, plus and minus to zoom, Shift plus arrow keys to inspect bars, and drawing shortcuts to create annotations.",
      );
    }
    if (!this.host.hasAttribute("tabindex")) this.host.tabIndex = 0;
    const live = document.createElement("div");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("aria-atomic", "true");
    live.style.cssText =
      "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;";
    this.host.appendChild(live);
    this._a11y = live;
    const tooltip = document.createElement("div");
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    tooltip.style.cssText =
      `position:fixed;z-index:30;max-width:320px;padding:5px 8px;border-radius:3px;border:1px solid rgba(127,144,155,.45);box-shadow:0 4px 14px rgba(0,0,0,.28);font:11px/1.35 ${FONT_STACK};white-space:pre-wrap;pointer-events:none;`;
    this.host.appendChild(tooltip);
    this._studyTooltip = tooltip;
  }

  private _announce(text: string): void {
    if (this._a11y && this._a11y.textContent !== text) this._a11y.textContent = text;
  }

  private _loadStoredDrawings(): void {
    const raw = this._storage?.getItem(this.storageKey);
    const document = parseDrawingDocument(raw ?? null);
    if (document) {
      this.drawingsByKey.clear();
      for (const [key, drawings] of Object.entries(document.byKey)) {
        this.drawingsByKey.set(key, drawings);
      }
    }
    this.drawings = this.drawingsByKey.get(this.key()) ?? [];
    if (this.drawings.length) this.selectedId = this.drawings[0]?.id ?? null;
  }

  private _loadStoredState(): void {
    const raw = this._storage?.getItem(this._stateStorageKey);
    const document = parseChartDocument(raw ?? null);
    if (!document) return;
    if (!this._explicitSymbol && document.symbol) this.symbol = document.symbol;
    if (!this._explicitTimeframe) this.timeframe = document.timeframe;
    if (THEMES[document.theme as ThemeName]) {
      this.themeName = document.theme as ThemeName;
    }
    this.settings = document.settings;
    this.chartTypeOptions = copyChartTypeOptions(document.settings.symbol.chartTypeOptions);
    this.scaleMode = document.settings.scales.mode;
    this.theme = resolveChartTheme(THEMES[this.themeName] ?? THEMES.dark, this.settings);
    this._replaceStudyInstances(document.studies.map(persistedStudyToInstance));
    if (document.paneLayout) this.paneLayout = document.paneLayout;
    this.chartType = isChartType(document.chartType) ? document.chartType : this.chartType;
  }

  private _persistStateSoon(): void {
    if (!this._storage) return;
    if (this._persistTimer) clearTimeout(this._persistTimer);
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null;
      this._persistStateNow();
    }, 200);
  }

  private _persistStateNow(): void {
    if (!this._storage || this.destroyed) return;
    try {
      this._storage.setItem(this._stateStorageKey, this.exportStateString());
    } catch {
      // Storage can be disabled or full; in-memory state remains usable.
    }
  }

  private _persistDrawings(): void {
    if (this.destroyed) return;
    this.drawingsByKey.set(this.key(), this.drawings);
    try {
      this._storage?.setItem(this.storageKey, serializeDrawingDocument(this.drawingsByKey));
    } catch {
      // Storage can be disabled or full; drawing remains usable in memory.
    }
    this._persistStateSoon();
    this.emit("drawings", { key: this.key(), drawings: this.drawings });
  }

  exportDrawings(): string {
    this.drawingsByKey.set(this.key(), this.drawings);
    return serializeDrawingDocument(this.drawingsByKey);
  }

  exportState(): ChartDocumentV1 {
    this.drawingsByKey.set(this.key(), this.drawings);
    const drawings: Record<string, Drawing[]> = {};
    for (const [key, bucket] of this.drawingsByKey) drawings[key] = bucket;
    return createChartDocument({
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      theme: this.themeName,
      studies: this.studyInstances.map((instance) => instanceToPersistedStudy(instance, {
        ...(this.studyEngine.registry.get(instance.type)?.version ? { definitionVersion: this.studyEngine.registry.get(instance.type)!.version } : {}),
        ...(this._studyOutputs.get(instance.id) ? { output: this._studyOutputs.get(instance.id)! } : {}),
      })),
      drawings,
      settings: this.settings,
      paneLayout: this.getPaneLayout(),
    });
  }

  exportStateString(): string {
    return serializeChartDocument(this.exportState());
  }

  importState(raw: string): boolean {
    const document = parseChartDocument(raw);
    if (!document) return false;
    const nextConfig = resolveFeedTimeframeConfig(this.feed, document.symbol, document.timeframe);
    const validation = validateTimeframeRequest(nextConfig, document.timeframe);
    if (!validation.ok || !validation.timeframe) return false;
    const configChanged = !timeframeConfigEquals(this._feedTimeframeConfig, nextConfig);
    this.drawingsByKey.clear();
    for (const [key, bucket] of Object.entries(document.drawings)) this.drawingsByKey.set(key, bucket);
    this._clearScriptStudies();
    this._clearStudyData();
    const imported = document.studies.map(persistedStudyToInstance);
    this._replaceStudyInstances(this._nativeStudyInstances(imported));
    this._restoreScriptInstances(this._scriptStudyInstances(imported));
    // TODO(T10): legacy pane min/max were projected scale units. Step 2 stores
    // raw price units in the existing pane-layout shape; the final migration
    // must convert old documents without bumping the schema version here.
    this.paneLayout = document.paneLayout ?? createEmptyPaneLayout();
    this._syncPaneLayout();
    this.settings = document.settings;
    this.chartTypeOptions = copyChartTypeOptions(document.settings.symbol.chartTypeOptions);
    this.scaleMode = document.settings.scales.mode;
    this._applyViewportSettings();
    this.chartType = isChartType(document.chartType) ? document.chartType : "candle";
    if (THEMES[document.theme as ThemeName]) {
      this.themeName = document.theme as ThemeName;
      this.theme = resolveChartTheme(THEMES[this.themeName], this.settings);
    } else {
      this.theme = resolveChartTheme(THEMES[this.themeName] ?? THEMES.dark, this.settings);
    }
    this.priceScale.clearManualRange();
    this._drawingEdit = null;
    this.selectedId = null;
    this.pending = null;
    this.history.clear();
    const requiresLoad =
      document.symbol !== this.symbol || !timeframeEquals(validation.timeframe, this.timeframe);
    this.symbol = document.symbol;
    this._feedTimeframeConfig = nextConfig;
    this.timeframe = validation.timeframe;
    this._clearStudyData();
    this._syncAlertCache();
    if (configChanged) {
      this.emit("timeframeConfig", {
        symbol: this.symbol,
        timeframe: this.timeframe,
        config: nextConfig,
        changed: true,
      });
    }
    if (requiresLoad) {
      void this.loadData();
      return true;
    }
    this.drawings = this.drawingsByKey.get(this.key()) ?? [];
    this._prepareSeries();
    this._syncCompareLease();
    this._evaluateStudies(true);
    if (this.layout) this._relayout();
    this._invalidate("full");
    this._persistDrawings();
    return true;
  }

  importDrawings(raw: string): boolean {
    const document = parseDrawingDocument(raw);
    if (!document) return false;
    this._drawingEdit = null;
    this.drawingsByKey.clear();
    for (const [key, drawings] of Object.entries(document.byKey)) {
      this.drawingsByKey.set(key, drawings);
    }
    this.drawings = this.drawingsByKey.get(this.key()) ?? [];
    this.selectedId = null;
    this.pending = null;
    this.history.clear();
    this._invalidate("full");
    this.emit("selection", { hasSelection: false });
    this._persistDrawings();
    return true;
  }

  startReplay(cursor?: number): ReplaySnapshot | null {
    if (!this.store.length) return null;
    this._clearStudyData();
    this.replay = new ReplayController(this.store.bars, cursor);
    this._prepareSeries();
    this._evaluateStudies(true);
    if (this.layout) this._relayout();
    this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
    this._invalidate("full");
    return this.replay.snapshot();
  }

  stopReplay(): void {
    if (!this.replay) return;
    this._clearStudyData();
    this.replay = null;
    this._prepareSeries();
    this._evaluateStudies(true);
    if (this.layout) this._relayout();
    this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
    this._invalidate("full");
  }

  seekReplay(cursor: number): ReplaySnapshot | null {
    if (!this.replay) return null;
    this._clearStudyData();
    const wasAtRight = this.timeScale.isAtLatest(this._seriesLength());
    const snapshot = this.replay.seek(cursor);
    this._prepareSeries();
    this._evaluateStudies(true);
    if (wasAtRight) this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
    this.timeScale.clampToData(this._seriesLength());
    this._invalidate("full");
    return snapshot;
  }

  stepReplay(delta = 1): ReplaySnapshot | null {
    if (!this.replay) return null;
    return this.seekReplay(this.replay.cursor + delta);
  }

  getReplay(): ReplaySnapshot | null {
    return this.replay?.snapshot() ?? null;
  }

  private _initAlerts(): void {
    if (!this.alertProvider) return;
    this._alertUnsubs.push(
      this.alertProvider.subscribe((change) => this._handleAlertProviderChange(change)),
      this.alertProvider.subscribeEvents((event) => this._handleAlertEvent(event)),
    );
    this._syncAlertCache();
  }

  private _handleAlertProviderChange(change: AlertProviderChange): void {
    void change;
    this._syncAlertCache();
    this._invalidate("overlay");
    this.emit("alerts", { definitions: this.getAlerts() });
  }

  private _handleAlertEvent(event: AlertEvent): void {
    this._syncAlertCache();
    this._invalidate("overlay");
    const timeframe = formatTimeframe(this.timeframe);
    if (
      event.symbol === this.symbol &&
      (event.alertType === "price" || event.timeframe === timeframe)
    ) {
      this.emit("alert", [event]);
    }
  }

  /** Provider definitions are the source of truth; this is a render cache. */
  private _syncAlertCache(): void {
    if (!this.alertProvider) {
      this._alertDefinitions = [];
      this._alertEvents = [];
      return;
    }
    const timeframe = formatTimeframe(this.timeframe);
    this._alertDefinitions = this.alertProvider
      .list({ symbol: this.symbol })
      .filter((definition) =>
        alertMatchesChart(definition, this.symbol, timeframe) &&
        !(definition.trigger === "once" && definition.lastTriggeredAt != null),
      );
    this._alertEvents = this.alertProvider
      .history({ symbol: this.symbol })
      .filter((event) => event.alertType === "price" || event.timeframe === timeframe)
      .slice(-50);
  }

  getAlerts(): AlertDefinition[] {
    return this._alertDefinitions
      .filter((definition) => !(definition.trigger === "once" && definition.lastTriggeredAt != null))
      .map((definition) => ({ ...definition }));
  }

  /** Chart-space price-line chips for rendering, hit testing, and tests. */
  getAlertLineChips(): (AlertLineChip & { alertId: string })[] {
    if (!this.layout || this.theme.alertLinesVisible === false || this.theme.alertLabelsVisible === false) return [];
    const chips: (AlertLineChip & { alertId: string })[] = [];
    for (const alert of this.getAlerts()) {
      if (alert.display !== "priceLine" || alert.stale) continue;
      const level = alertConstantLevel(alert);
      if (level == null) continue;
      const chip = alertLineChip(level, this.priceScale, this.layout);
      if (chip) chips.push({ alertId: alert.id, ...chip });
    }
    return chips;
  }

  private _alertTrashAt(point: { x: number; y: number }): string | null {
    for (const chip of this.getAlertLineChips()) {
      if (!alertLineChipVisible(chip, point)) continue;
      const trash = chip.trash;
      if (
        point.x >= trash.x &&
        point.x <= trash.x + trash.width &&
        point.y >= trash.y &&
        point.y <= trash.y + trash.height
      ) {
        return chip.alertId;
      }
    }
    return null;
  }

  getAlertHistory(): readonly AlertEvent[] {
    return this._alertEvents;
  }

  /** Render-ready plot trigger markers (also used by browser verification). */
  getAlertMarkers(): AlertMarker[] {
    return this._alertMarkers();
  }

  getAlertProvider(): AlertProvider | null {
    return this.alertProvider;
  }

  async createAlert(input: AlertCreateInput): Promise<AlertDefinition | null> {
    if (!this.alertProvider) return null;
    const definition = await this.alertProvider.create(input);
    this._syncAlertCache();
    this._invalidate("overlay");
    return definition;
  }

  async updateAlert(id: string, patch: AlertDefinitionPatch): Promise<AlertDefinition | null> {
    if (!this.alertProvider) return null;
    const definition = await this.alertProvider.update(id, patch);
    this._syncAlertCache();
    this._invalidate("overlay");
    return definition;
  }

  async deleteAlert(id: string): Promise<boolean> {
    if (!this.alertProvider) return false;
    const removed = await this.alertProvider.delete(id);
    this._syncAlertCache();
    this._invalidate("overlay");
    return removed;
  }

  async rearmAlert(id: string): Promise<AlertDefinition | null> {
    if (!this.alertProvider?.rearm) return null;
    const definition = await this.alertProvider.rearm(id);
    this._syncAlertCache();
    this._invalidate("overlay");
    return definition;
  }

  getStudyAlertDescriptor(studyInstanceId: string): StudyAlertDescriptor | null {
    const evaluation = this.studyEvaluations.find((item) => item.instance.id === studyInstanceId);
    if (!evaluation) return null;
    const rows = studyLegendRows(this.studyEvaluations, this.theme, 0, this.preparedSeries.bars.map((bar) => bar.t));
    const row = rows.find((item) => item.id === studyInstanceId);
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    return {
      instanceId: studyInstanceId,
      studyType: evaluation.instance.type,
      studyName: row?.label ?? evaluation.definition.shortName,
      plots: evaluation.definition.plots
        .filter((plot) =>
          evaluation.output?.series.some((series) => series.key === plot.id || series.id === plot.id)
          && studyPlotIsAlertable(plot, undefined, config.plots[plot.id]?.type),
        )
        .map((plot) => ({
          id: plot.id,
          title: plot.title,
          visible: evaluation.instance.plots?.[plot.id]?.visible !== false,
        })),
      inputsHash: studyInputsHash(evaluation.definition, evaluation.instance),
    };
  }

  createStudyPlotOperand(studyInstanceId: string, plotId: string): AlertStudyPlotOperand | null {
    const evaluation = this.studyEvaluations.find((item) => item.instance.id === studyInstanceId);
    if (!evaluation) return null;
    const plot = evaluation.definition.plots.find((item) => item.id === plotId);
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (
      !plot
      || !evaluation.output?.series.some((series) => series.key === plot.id || series.id === plot.id)
      || !studyPlotIsAlertable(plot, undefined, config.plots[plot.id]?.type)
    ) {
      return null;
    }
    const descriptor = this.getStudyAlertDescriptor(studyInstanceId);
    if (!descriptor) return null;
    return createStudyPlotOperand(evaluation, plotId, descriptor.studyName);
  }

  /** Live study inputs for host-side stale detection. */
  getStudyAlertBindings(): {
    symbol: string;
    timeframe: string;
    instanceId: string;
    studyType: string;
    studyName: string;
    inputsHash: string;
  }[] {
    const rows = studyLegendRows(this.studyEvaluations, this.theme, 0, this.preparedSeries.bars.map((bar) => bar.t));
    const timeframe = formatTimeframe(this.timeframe);
    return this.studyEvaluations.map((evaluation) => ({
      symbol: this.symbol,
      timeframe,
      instanceId: evaluation.instance.id,
      studyType: evaluation.instance.type,
      studyName: rows.find((row) => row.id === evaluation.instance.id)?.label
        ?? evaluation.definition.shortName,
      inputsHash: studyInputsHash(evaluation.definition, evaluation.instance),
    }));
  }

  private _alertMarkers(): AlertMarker[] {
    if (!this.alertProvider || !this._alertEvents.length) return [];
    const timeframe = formatTimeframe(this.timeframe);
    const definitions = new Map(this._alertDefinitions.map((definition) => [definition.id, definition]));
    const rows = studyLegendRows(this.studyEvaluations, this.theme, 0, this.preparedSeries.bars.map((bar) => bar.t));
    const markers: AlertMarker[] = [];
    for (const event of this._alertEvents) {
      const definition = definitions.get(event.alertId);
      if (!definition || definition.alertType !== "plot" || definition.display !== "marker") continue;
      if (definition.stale) continue;
      if (!alertMatchesChart(definition, this.symbol, timeframe)) continue;
      const operand = definition.lhs.kind === "studyPlot"
        ? definition.lhs
        : definition.rhs.kind === "studyPlot"
          ? definition.rhs
          : null;
      if (!operand) continue;
      const row = rows.find((item) =>
        item.type === operand.studyType && item.label === operand.studyName
      );
      const evaluation = operand.studyId
        ? this.studyEvaluations.find((item) => item.instance.id === operand.studyId)
        : row
          ? this.studyEvaluations.find((item) => item.instance.id === row.id)
          : this.studyEvaluations.find((item) => item.instance.type === operand.studyType);
      if (!evaluation) continue;
      const value = definition.lhs.kind === "studyPlot" ? event.value : event.rhs;
      markers.push({
        id: event.id,
        alertId: event.alertId,
        label: definition.name,
        time: event.time,
        value: Number.isFinite(value) ? value : event.markerPrice,
        paneId: evaluation.instance.paneId,
        scaleId: evaluation.instance.scaleId ?? null,
      });
    }
    return markers;
  }

  /** Current normalized feed capabilities for this chart's symbol. */
  getTimeframeConfig(): FeedTimeframeConfig {
    return this._feedTimeframeConfig;
  }

  getAvailableTimeframes(): readonly Timeframe[] {
    return this._feedTimeframeConfig.supportedTimeframes;
  }

  validateTimeframe(timeframe: Timeframe): TimeframeValidation {
    return validateTimeframeRequest(this._feedTimeframeConfig, timeframe);
  }

  /**
   * Re-read feed capabilities after a host swaps feeds or symbol routing.
   * Falls back to the feed default when the current timeframe is unsupported.
   */
  refreshTimeframeConfig(): FeedTimeframeConfig {
    const previousTimeframe = this.timeframe;
    const changed = this._refreshFeedTimeframeConfig(true);
    if (!timeframeEquals(previousTimeframe, this.timeframe)) {
      this.drawings = this.drawingsByKey.get(this.key()) ?? [];
      this.selectedId = null;
    }
    if (changed) {
      this._clearStudyData();
        void this.loadData();
    }
    return this._feedTimeframeConfig;
  }

  private _refreshFeedTimeframeConfig(emitEvent: boolean): boolean {
    if (this._initialFeedPending) return false;
    const previous = this._feedTimeframeConfig;
    const next = resolveFeedTimeframeConfig(this.feed, this.symbol, this.timeframe);
    const configChanged = !timeframeConfigEquals(previous, next);
    this._feedTimeframeConfig = next;
    const validation = validateTimeframeRequest(next, this.timeframe);
    let reason: string | undefined;
    let changed = configChanged;
    if (!validation.ok || !validation.timeframe) {
      const fallbackValidation = validateTimeframeRequest(next, next.defaultTimeframe);
      const fallback = fallbackValidation.ok && fallbackValidation.timeframe
        ? fallbackValidation.timeframe
        : next.supportedTimeframes[0] ?? "1D";
      reason = `${validation.reason ?? "Timeframe is not available for this feed."} Using ${formatTimeframe(fallback)}.`;
      this.timeframe = fallback;
      changed = true;
    } else if (validation.timeframe) {
      if (!timeframeEquals(validation.timeframe, this.timeframe)) changed = true;
      this.timeframe = validation.timeframe;
    }
    if (emitEvent && changed) {
      this.emit("timeframeConfig", {
        symbol: this.symbol,
        timeframe: this.timeframe,
        config: next,
        changed,
        ...(reason ? { reason } : {}),
      });
    }
    return changed;
  }

  private _applyViewportSettings(): void {
    const defaults = DEFAULT_CHART_SETTINGS.margins;
    const margins = this.settings.margins;
    margins.topPercent = clamp(
      Number.isFinite(margins.topPercent) ? margins.topPercent : defaults.topPercent,
      0,
      MAX_SCALE_MARGIN_PERCENT,
    );
    margins.bottomPercent = clamp(
      Number.isFinite(margins.bottomPercent) ? margins.bottomPercent : defaults.bottomPercent,
      0,
      MAX_SCALE_MARGIN_PERCENT,
    );
    margins.leftBars = Math.max(
      0,
      Math.round(Number.isFinite(margins.leftBars) ? margins.leftBars : defaults.leftBars),
    );
    margins.rightBars = Math.max(
      0,
      Math.round(Number.isFinite(margins.rightBars) ? margins.rightBars : defaults.rightBars),
    );
    margins.pastBars = clamp(
      Number.isFinite(margins.pastBars) ? Math.round(margins.pastBars) : defaults.pastBars,
      0,
      5000,
    );
    margins.futureBars = clamp(
      Number.isFinite(margins.futureBars) ? Math.round(margins.futureBars) : defaults.futureBars,
      0,
      5000,
    );
    this.timeScale.marginLeft = margins.leftBars;
    this.timeScale.marginRight = margins.rightBars;
    this.timeScale.limitLeft = margins.pastBars;
    this.timeScale.limitRight = margins.futureBars;
  }

  private _defaultVisibleBars(): number {
    return defaultVisibleBars(this.timeframe);
  }

  private _prepareSeries(): void {
    const sourceBars = this._sourceBars();
    const session = symbolSession(this.symbol);
    const key = [
      this.symbol,
      formatTimeframe(this.timeframe),
      session.timezone,
      session.open,
      session.close,
      this.chartType,
      studySourceForChartType(this.chartType),
      this.store.revision,
      sourceBars.length,
      sourceBars[0]?.t ?? "",
      sourceBars[sourceBars.length - 1]?.t ?? "",
      this.replay?.cursor ?? "",
      JSON.stringify(this.chartTypeOptions),
    ].join("|");
    if (this._preparedCache && key === this._preparedKey) {
      this.preparedSeries = this._preparedCache;
      return;
    }
    this._preparedRevision += 1;
    const prepared = CHART_TYPE_RENDERERS[this.chartType].prepare(
      sourceBars,
      this.chartTypeOptions,
    );
    this.preparedSeries = { ...prepared, revision: this._preparedRevision };
    this._preparedCache = this.preparedSeries;
    this._preparedKey = key;
  }

  private _seriesLength(): number {
    return this.preparedSeries.bars.length;
  }

  private _timelineProjection(): TimelineProjection | null {
    const bars = this.preparedSeries.bars;
    if (!bars.length) {
      this._timeline = null;
      this._timelineKey = "";
      return null;
    }
    const first = bars[0];
    const last = bars[bars.length - 1];
    const key = [
      this.symbol,
      formatTimeframe(this.timeframe),
      this.chartType,
      bars.length,
      first?.t ?? 0,
      last?.t ?? 0,
      this.timeScale.limitLeft,
      this.timeScale.limitRight,
    ].join("|");
    if (!this._timeline || key !== this._timelineKey) {
      this._timeline = createTimelineProjection({
        bars,
        timeframe: this.timeframe,
        session: symbolSession(this.symbol),
        pastBars: this.timeScale.limitLeft,
        futureBars: this.timeScale.limitRight,
      });
      this._timelineKey = key;
    }
    return this._timeline;
  }

  /** Real projected timestamp for a display index, including empty margins. */
  getTimeAt(index: number): number {
    return this._timelineProjection()?.timeAt(index) ?? 0;
  }

  /** Nearest display index for a timestamp, including empty margins. */
  getIndexForTime(time: number): number {
    const first = this.preparedSeries.bars[0];
    const last = this.preparedSeries.bars[this.preparedSeries.bars.length - 1];
    if (first && last && Number.isFinite(time) && time >= first.t && time <= last.t) {
      return this.preparedSeries.displayIndexForTime(time);
    }
    return this._timelineProjection()?.indexForTime(time) ?? -1;
  }

  /** Alias used by drawing/screen mapping and host integrations. */
  displayIndexForTime(time: number): number {
    return this.getIndexForTime(time);
  }

  private _timelineVisibleBounds(): VisibleRange {
    const length = this._seriesLength();
    if (!length) return { from: 0, to: -1 };
    const left = this.timeScale.limitLeft;
    const right = this.timeScale.limitRight;
    return {
      from: Math.max(-left, Math.floor(this.timeScale.firstBar) - 1),
      to: Math.min(length - 1 + right, Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount) + 1),
    };
  }

  private _sourceBars(): readonly Bar[] {
    return this.replay ? this.replay.bars : this.store.bars;
  }

  private _allStudyDefinitions(): StudySchema[] {
    return [...this.studyEngine.registry.list(), ...this._scriptDefinitions.values()];
  }

  private _scriptMarket(): { symbol: string; timeframe: Timeframe; symbolInfo: import("./core/types.js").SymbolInfo; chartStyle: ChartType } {
    const base = SYMBOL_INFO[this.symbol] ?? {
      symbol: this.symbol,
      name: this.symbol,
      exchange: "SIM",
      currency: "USD",
      type: "equity" as const,
    };
    return {
      symbol: this.symbol,
      timeframe: this.timeframe,
      symbolInfo: { ...base, session: symbolSession(this.symbol) },
      chartStyle: this.chartType,
    };
  }

  private _scriptVisibleRange(): { left: number; right: number } | undefined {
    const bars = this._sourceBars();
    if (!bars.length) return undefined;
    const from = Math.max(0, Math.min(bars.length - 1, this.visible.from));
    const to = Math.max(from, Math.min(bars.length - 1, this.visible.to));
    return { left: bars[from]!.t, right: bars[to]!.t };
  }

  private async _fetchScriptSeries(
    symbol: string,
    timeframe: Timeframe,
    range: { from?: number; to?: number; limit?: number; session?: string; adjustments?: "raw" | "split" | "dividend" },
    runId?: string,
  ): Promise<readonly Bar[]> {
    const parsed = parseScriptTimeframe(timeframe);
    if (parsed === null) throw new Error(`Invalid script timeframe "${String(timeframe)}".`);
    const primarySymbol = symbol.length === 0 || symbol === "chart" || symbol === this.symbol;
    const canonicalPrimary = range.session === undefined && range.adjustments === undefined;
    if (primarySymbol && canonicalPrimary && timeframeEquals(parsed, this.timeframe)) {
      return sliceScriptBars(this._sourceBars(), range);
    }
    return this._scriptDataBroker.load({ symbol, timeframe: parsed, ...range, ...(runId !== undefined ? { runId } : {}) });
  }

  /**
   * Latest time the chart can prove is closed. A live or static feed alone is
   * not proof: a static feed may still deliver a provisional last bar and
   * pushBar can replace one. Only replay (a host-owned historical snapshot) and
   * an explicit host closedThrough provider are cacheable boundaries.
   */
  private _scriptClosedThrough(): number | undefined {
    if (this.replay === null) return undefined;
    const bars = this._sourceBars();
    const last = bars[bars.length - 1];
    if (last === undefined) return undefined;
    return last.t + (timeframeStepMs(this.timeframe) ?? 1);
  }

  private async _fetchScriptLowerTimeframe(
    symbol: string,
    timeframe: string,
    range: { from?: number; to?: number; limit?: number; session?: string; adjustments?: "raw" | "split" | "dividend" },
    runId?: string,
  ): Promise<LowerTimeframeSeries> {
    const parsed = parseScriptTimeframe(timeframe);
    if (parsed === null) throw new Error(`Invalid script lower timeframe "${String(timeframe)}".`);
    return this._scriptDataBroker.loadLowerTimeframe({
      symbol,
      timeframe: parsed,
      ...range,
      ...(runId !== undefined ? { runId } : {}),
    });
  }

  private async _fetchScriptFootprint(
    symbol: string,
    timeframe: string,
    range: { from?: number; to?: number; limit?: number; session?: string; adjustments?: "raw" | "split" | "dividend" },
    runId?: string,
  ): Promise<readonly FootprintBar[]> {
    const parsed = parseScriptTimeframe(timeframe);
    if (parsed === null) throw new Error(`Invalid script footprint timeframe "${String(timeframe)}".`);
    return this._scriptDataBroker.loadFootprint({
      symbol,
      timeframe: parsed,
      ...range,
      ...(runId !== undefined ? { runId } : {}),
    });
  }

  private async _loadScriptLowerTimeframe(query: {
    symbol: string;
    timeframe: Timeframe;
    from?: number;
    to?: number;
    limit?: number;
    session?: string;
    adjustments?: "raw" | "split" | "dividend";
    signal?: AbortSignal;
  }): Promise<LowerTimeframeSeries> {
    const bars = await this._loadScriptSeries(query);
    return {
      symbol: query.symbol,
      timeframe: formatTimeframe(query.timeframe),
      bars,
    };
  }

  /** Raw data requests made through the script-study gateway. */
  getScriptDataTrace(): readonly StudyDataTraceEntry[] {
    return this._scriptDataBroker.trace;
  }

  /**
   * Resolve declarative secondary-data requirements before the next study run.
   * A miss during execution still falls back to a lazy request.
   */
  prefetchScriptData(
    requirements: readonly StudyDataRequirement[],
    options: StudyDataPrefetchOptions = {},
  ): Promise<readonly StudyDataTraceEntry[]> {
    return this._scriptDataBroker.prefetch(requirements, {
      primarySymbol: this.symbol,
      primaryTimeframe: this.timeframe,
      primaryBars: this._sourceBars(),
      ...options,
    });
  }

  /** Move the accumulated data trace into a host run record. */
  drainScriptDataTrace(): StudyDataTraceEntry[] {
    return this._scriptDataBroker.drainTrace();
  }

  /** Cancel in-flight script secondary-data requests without dropping snapshots. */
  cancelScriptDataRequests(reason = "Chart script data requests cancelled"): void {
    this._scriptDataBroker.cancelAll(reason);
  }

  getScriptDataRevision(): number {
    return this._scriptDataBroker.revision;
  }

  private _mainScaleId(): string {
    return this._mainScaleState()?.id ?? "scale-main-price";
  }

  private _isCompareOnMainScale(instance: StudyInstance): boolean {
    return instance.type === "compare"
      && instance.paneId === MAIN_PANE_ID
      && instance.scaleId === this._mainScaleId()
      && instance.noScale !== true;
  }

  /**
   * Keep the main scale's percent lease aligned with the set of Same % Compare
   * instances. New scale/new pane Compare never acquire this lease.
   */
  private _syncCompareLease(): void {
    const desired = this.studyInstances.filter((instance) => this._isCompareOnMainScale(instance));
    const desiredIds = new Set(desired.map((instance) => instance.id));
    const restore = this._compareModeRestore;
    for (const id of [...this._compareModeOwners]) {
      if (desiredIds.has(id)) continue;
      this._compareModeOwners.delete(id);
      this.priceScale.releaseMode(id);
    }
    if (!desired.length) {
      if (this._compareModeOwners.size === 0 && restore) {
        this._compareModeRestore = null;
        this.scaleMode = restore;
        this.settings.scales.mode = restore;
        this.priceScale.setMode(restore, null);
        this.emit("scale", restore);
        this.emit("settings", this.getSettings());
      }
      return;
    }
    if (this._compareModeOwners.size === 0) {
      this._compareModeRestore = restore ?? this.scaleMode;
    }
    for (const instance of desired) {
      if (this._compareModeOwners.has(instance.id)) continue;
      this._compareModeOwners.add(instance.id);
      this.priceScale.leaseMode(instance.id, "percent", "percent");
    }
    this.scaleMode = "percent";
    this.settings.scales.mode = "percent";
    this.emit("scale", "percent");
    this.emit("settings", this.getSettings());
  }

  private async _loadScriptSeries(query: {
    symbol: string;
    timeframe: Timeframe;
    from?: number;
    to?: number;
    limit?: number;
    session?: string;
    adjustments?: "raw" | "split" | "dividend";
    provider?: string;
    fields?: readonly string[];
    signal?: AbortSignal;
  }): Promise<readonly Bar[]> {
    const page = await this.feed.loadBars({
      symbol: query.symbol,
      timeframe: query.timeframe,
      ...(query.from !== undefined ? { from: query.from } : {}),
      ...(query.to !== undefined ? { to: query.to } : {}),
      ...(query.limit !== undefined ? { countBack: query.limit } : {}),
      ...(query.provider !== undefined ? { provider: query.provider } : {}),
      ...(query.session !== undefined ? { session: query.session } : {}),
      ...(query.adjustments !== undefined ? { adjustments: query.adjustments } : {}),
      ...(query.fields !== undefined ? { fields: query.fields } : {}),
      ...(query.signal !== undefined ? { signal: query.signal } : {}),
      firstDataRequest: false,
      requestId: ++this._feedRequestId,
    });
    return page.bars;
  }

  private _studyDefinition(type: string): StudySchema | null {
    return this.studyEngine.registry.get(type) ?? this._scriptDefinitions.get(type) ?? null;
  }

  private _scriptInputs(inputs: StudyInstance["inputs"]): Record<string, InputValue> {
    const values: Record<string, InputValue> = {};
    for (const [key, value] of Object.entries(inputs)) {
      if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
        values[key] = value;
      }
    }
    return values;
  }

  private _scriptEvaluation(
    instance: StudyInstance,
    definition: StudySchema,
  ): StudyEvaluation {
    return {
      instance,
      definition,
      ...(this._studyOutputs.get(instance.id) ? { output: this._studyOutputs.get(instance.id) } : {}),
      error: null,
      warning: null,
      durationMs: 0,
    };
  }

  private _scriptSchemaFromOutput(runtime: ScriptStudyRuntime, draft: StudyOutputDraft): StudySchema {
    const prepared = runtime.prepared.study;
    const plotIdForElement = new Map<string, string>();
    const plots: StudyPlotSchema[] = [];
    for (const series of draft.series) {
      const id = series.key ?? series.id;
      plotIdForElement.set(series.id, id);
      if (series.family === "value") {
        plots.push({
          id,
          title: series.title,
          type: valuePlotType(series.render),
          color: series.style.color,
          width: series.style.width,
          ...(series.pane === "price" ? { overlay: true } : {}),
          ...(series.scale === "none" ? { scaleContribution: "none" as const } : {}),
        });
      } else {
        plots.push({
          id,
          title: series.title,
          type: series.render === "ohlcBar" ? "ohlc" : "candle",
          color: series.style.up,
          colorUp: series.style.up,
          colorDown: series.style.down,
          ...(series.pane === "price" ? { overlay: true } : {}),
        });
      }
    }
    for (const marker of draft.markers) {
      const id = marker.key ?? marker.id;
      plotIdForElement.set(marker.id, id);
      plots.push({
        id,
        title: marker.title,
        type: marker.style.shape === "none" ? "marker" : "chars",
        color: marker.style.color,
        markerShape: markerShape(marker.style.shape),
        markerLocation: markerLocation(marker.points[0]?.position),
        ...(marker.pane === "price" ? { overlay: true } : {}),
      });
    }
    const fills: StudyFillSchema[] = [];
    for (const overlay of draft.overlays) {
      if (overlay.family !== "fill") continue;
      if (overlay.from.kind !== "series" || overlay.to.kind !== "series") continue;
      const from = plotIdForElement.get(overlay.from.seriesId);
      const to = plotIdForElement.get(overlay.to.seriesId);
      if (!from || !to) continue;
      fills.push({
        from,
        to,
        color: overlay.color ?? "#2962ff",
        ...(overlay.opacity !== undefined ? { opacity: overlay.opacity } : {}),
        ...(overlay.pane === "price" ? { overlay: true } : {}),
      });
    }
    const schema: StudySchema = {
      ...prepared,
      id: runtime.instance.type,
      name: draft.meta.title,
      shortName: draft.meta.shortTitle ?? prepared.shortName,
      inputs: prepared.inputs,
      plots: plots.length ? plots : prepared.plots,
      ...(fills.length ? { fills } : prepared.fills ? { fills: prepared.fills } : {}),
      pane: draft.meta.overlay ? "main" : prepared.pane,
    };
    const previous = this._scriptDefinitions.get(runtime.instance.type);
    if (!previous || JSON.stringify(previous) !== JSON.stringify(schema)) {
      this._scriptDefinitions.set(runtime.instance.type, schema);
      runtime.definition = schema;
    }
    return schema;
  }

  private _startScriptSession(runtime: ScriptStudyRuntime): void {
    runtime.session.stop();
    this._bumpScriptDataRun(runtime);
    if (this.destroyed || runtime.instance.visible === false) {
      runtime.suspended = true;
      return;
    }
    runtime.suspended = false;
    const handlers: ExecutionHandlers = {
      onOutput: (draft) => {
        if (this.destroyed) return;
        const schema = this._scriptSchemaFromOutput(runtime, draft);
        const evaluation = this._scriptEvaluation(runtime.instance, schema);
        this._evaluations.setScript(runtime.instance.id, evaluation);
        this.studyEvaluations = [
          ...this.studyEvaluations.filter((item) => item.instance.id !== runtime.instance.id),
          evaluation,
        ];
        this._publishStudyOutput(runtime.instance, draft, this._sourceBars());
        if (this.layout) this._applyLayout(this._computeLayout(this.layout.width, this.layout.height));
        this._legendKey = "";
        this._updateLegend(this.hover?.index ?? null);
        this._invalidate("full");
      },
      onWarning: (warning) => {
        this.telemetry.record("study.warning", { detail: warning.message });
      },
      onAlert: (alert) => {
        this.telemetry.record("study.alert", { detail: alert.message });
        this.emit("studyAlert", alert);
      },
      onError: (error) => {
        if (this.destroyed) return;
        const evaluation: StudyEvaluation = {
          instance: runtime.instance,
          definition: runtime.definition,
          error: { studyId: runtime.instance.id, code: "calculate", message: error.message },
          warning: null,
          durationMs: 0,
        };
        this._evaluations.setScript(runtime.instance.id, evaluation);
        this.studyEvaluations = [
          ...this.studyEvaluations.filter((item) => item.instance.id !== runtime.instance.id),
          evaluation,
        ];
        this._invalidate("full");
      },
    };
    const engine = this._scriptEngines.get(runtime.prepared.language);
    // Atlas keeps one persistent script session from the initial load onward;
    // no tick is required to produce the first model.
    const live = engine?.capabilities.streaming === true;
    runtime.session = this._scriptHost.execute(
      runtime.prepared,
      runtime.instance.id,
      this._scriptInputs(runtime.instance.inputs),
      handlers,
      {
        props: this._scriptInputs(runtime.instance.props ?? {}),
        mode: live ? "live" : "static",
        historyState: "complete",
        runId: () => runtime.dataRunId,
      },
    );
  }

  private _notifyScriptSessions(reason?: "backfill" | "complete"): void {
    for (const runtime of this._scriptSessions.values()) {
      if (runtime.suspended) continue;
      this._bumpScriptDataRun(runtime);
      runtime.session.notifyBars(reason);
    }
  }

  private _bumpScriptDataRun(runtime: ScriptStudyRuntime): void {
    runtime.dataRunSeq += 1;
    runtime.dataRunId = `script:${runtime.instance.id}:${runtime.dataRunSeq}`;
    this._scriptDataBroker.resetBudget(runtime.dataRunId);
  }

  private _setScriptVisibleRange(): void {
    const range = this._scriptVisibleRange();
    if (!range) return;
    for (const runtime of this._scriptSessions.values()) {
      if (!runtime.suspended) runtime.session.setVisibleRange(range);
    }
  }

  private _restartScriptSessions(): void {
    for (const runtime of this._scriptSessions.values()) this._startScriptSession(runtime);
  }

  private _setScriptVisibility(id: string): void {
    const runtime = this._scriptSessions.get(id);
    if (!runtime) return;
    if (runtime.instance.visible === false) {
      runtime.session.stop();
      runtime.suspended = true;
      return;
    }
    if (runtime.suspended) this._startScriptSession(runtime);
  }

  private _reconcileStudyInstances(instances: readonly StudyInstance[]): void {
    this._indicatorRegistry.reconcile(instances, (type) => this._studyDefinition(type));
    for (const runtime of this._scriptSessions.values()) {
      const record = this._indicatorRegistry.get(runtime.instance.id);
      if (record) runtime.instance = record.instance;
    }
  }


  private _restoreScriptInstances(instances: readonly StudyInstance[]): void {
    for (const instance of instances) {
      if (!instance.script) continue;
      const config = { ...instance };
      delete (config as { script?: unknown }).script;
      void this.addScriptStudy({
        id: instance.id,
        reference: instance.script,
        inputs: this._scriptInputs(instance.inputs),
        props: this._scriptInputs(instance.props ?? {}),
        config,
      }).catch((error: unknown) => {
        this.telemetry.record("study.error", { detail: error instanceof Error ? error.message : String(error) });
      });
    }
  }

  private _clearScriptStudies(): void {
    for (const runtime of this._scriptSessions.values()) runtime.session.stop();
    this._scriptDataBroker.cancelAll("Script sessions stopped");
    this._scriptSessions.clear();
    this._evaluations.clearScripts();
    this._scriptDefinitions.clear();
  }

  private _nativeInstances(): StudyInstance[] {
    return this.studyInstances.filter((instance) => this._indicatorRegistry.get(instance.id)?.kind === "native");
  }

  private _nativeStudyInstances(instances: readonly StudyInstance[]): StudyInstance[] {
    return instances.filter((instance) => !instance.script);
  }

  private _scriptStudyInstances(instances: readonly StudyInstance[]): StudyInstance[] {
    return instances.filter((instance) => !!instance.script);
  }

  private _replaceStudyInstances(instances: readonly StudyInstance[]): void {
    this._indicatorRegistry.replaceNative(instances, (type) => this.studyEngine.registry.get(type));
  }

  private _syncPaneLayout(): void {
    const result = reconcilePaneLayout(
      this.paneLayout,
      this.studyInstances,
      (type) => this._studyDefinition(type),
    );
    this.paneLayout = result.layout;
    this._reconcileStudyInstances(result.studies);
  }

  private _computeLayout(width: number, height: number): ChartLayout {
    return computePaneLayout(
      width,
      height,
      this.paneLayout,
      this.maximizedPaneId,
      this.paneScrollTop,
    );
  }

  private _applyLayout(layout: ChartLayout): void {
    if (layout.panes?.length) {
      const evaluations = new Map(this.studyEvaluations.map((evaluation) => [evaluation.instance.id, evaluation]));
      const hasMainBand = this.studyEvaluations.some((evaluation) => {
        if (evaluation.error) return false;
        const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
        return config.visible && config.band;
      });
      if (!hasMainBand) layout.volumeHeight = 0;
      layout.studyPanes = layout.panes
        .filter((pane) => !pane.main && pane.visible)
        .map((pane) => {
          const firstId = pane.studyIds[0] ?? pane.id;
          return {
            id: firstId,
            title: evaluations.get(firstId)?.definition.shortName ?? "",
            top: pane.top,
            bottom: pane.bottom,
            height: pane.height,
          };
        });
    }
    this.layout = layout;
    this._layoutRevision += 1;
    this.paneScrollTop = layout.paneScrollTop ?? 0;
    if (!this.maximizedPaneId && layout.panes?.length && !layout.panes.some((pane) => pane.collapsed)) {
      const heights = new Map(
        layout.panes.filter((pane) => !pane.collapsed).map((pane) => [pane.id, pane.height]),
      );
      this.paneLayout = {
        ...this.paneLayout,
        panes: this.paneLayout.panes.map((pane) => ({
          ...pane,
          height: pane.collapsed ? pane.height : heights.get(pane.id) ?? pane.height,
        })),
      };
    }
    this.timeScale.setBounds(layout.plotLeft, layout.plotWidth);
    this.priceScale.setBounds(layout.main.top, layout.main.height);
    this._syncPaneScales();
    this._emitPaneLayoutPayload(true);
  }

  private _emitPaneLayoutPayload(force = false): void {
    if (!this.layout) return;
    const paneLayout = this.getPaneLayout();
    const scaleControls = this.getPaneScaleControls();
    const key = scaleControls
      .map((control) => `${control.paneId}:${control.scaleId ?? ""}:${control.auto}:${control.log}:${control.canLog}`)
      .join("|");
    if (!force && key === this._paneScaleControlKey) return;
    this._paneScaleControlKey = key;
    const payload: PaneLayoutPayload = {
      paneLayout,
      layout: this.layout,
      maximizedPaneId: this.maximizedPaneId,
      scaleControls,
    };
    this.emit("paneLayout", payload);
    if (typeof CustomEvent === "function") {
      this.host.dispatchEvent(new CustomEvent("atlas:pane-layout", { detail: payload }));
    }
  }

  private _primaryPaneScale(paneId: string): { paneId: string; scale: PaneScaleState } | null {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    if (!pane) return null;
    const scale =
      pane.scales.find((item) => item.side === "right" && item.domain === "price") ??
      pane.scales.find((item) => item.side === "right") ??
      pane.scales[0] ??
      null;
    return scale ? { paneId: pane.id, scale } : null;
  }

  /** Per-pane state for the bottom-right A/L controls. */
  getPaneScaleControls(): PaneScaleControl[] {
    return this.paneLayout.panes.map((pane) => {
      const primary = this._primaryPaneScale(pane.id);
      const scale = primary?.scale ?? null;
      const hasRange = !!scale?.manualRange;
      const loggable = scale?.domain === "price" || scale?.domain === "volume";
      const canLog = !!scale && loggable && (pane.main
        ? this.chartType !== "drawdown"
        : true);
      return {
        paneId: pane.id,
        scaleId: scale?.id ?? null,
        auto: !hasRange,
        log: pane.main
          ? this.scaleMode === "log"
          : scale?.mode === "log",
        canLog,
      };
    });
  }

  /** Switch a pane between autoscale and its current manual range. */
  togglePaneAutoScale(paneId: string): boolean {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    const primary = this._primaryPaneScale(paneId);
    if (!pane || !primary) return false;
    const { scale } = primary;
    if (!scale.manualRange) {
      const live = pane.main ? this.priceScale : this.paneScales.get(scale.id);
      const raw = live ? this._rawRange(live) : null;
      if (!live || !raw) return false;
      this.paneLayout = setPaneScaleRange(this.paneLayout, paneId, scale.id, raw.min, raw.max);
    } else {
      this.paneLayout = resetPaneScaleRange(this.paneLayout, paneId, scale.id);
      if (pane.main) this.priceScale.clearManualRange();
    }
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  /** Toggle logarithmic projection for a pane's primary scale. */
  togglePaneLogScale(paneId: string): boolean {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    const primary = this._primaryPaneScale(paneId);
    if (!pane || !primary) return false;
    const control = this.getPaneScaleControls().find((item) => item.paneId === paneId);
    if (!control?.canLog) return false;
    if (pane.main) {
      this.setScaleMode(control.log ? "linear" : "log");
      return true;
    }
    this.paneLayout = setPaneScaleLog(this.paneLayout, paneId, primary.scale.id, !control.log);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  private _clearStudyOutputs(): void {
    for (const entry of this._studyOutputSources.values()) entry.cleanup();
    this._studyOutputSources.clear();
    this._studyOutputs.clear();
    this._studyOutputSequences.clear();
  }

  private _hideStudyOutputSource(instanceId: string): void {
    const entry = this._studyOutputSources.get(instanceId);
    if (!entry) return;
    entry.cleanup();
    this._studyOutputSources.delete(instanceId);
  }

  private _removeStudyOutput(instanceId: string): void {
    const entry = this._studyOutputSources.get(instanceId);
    if (entry) {
      entry.cleanup();
      this._studyOutputSources.delete(instanceId);
    }
    this._studyOutputs.delete(instanceId);
    this._studyOutputSequences.delete(instanceId);
  }

  private _publishStudyOutput(
    instance: StudyInstance,
    draft: StudyOutputDraft,
    bars: readonly Bar[],
  ): StudyOutput | null {
    const sequence = this._studyOutputSequences.get(instance.id) ?? 0;
    const run = assembleStudyRun(draft, {
      instanceId: instance.id,
      runId: `chart:${instance.id}:${sequence}`,
      sequence,
      cause: "initial",
      mode: "static",
      dataRevision: `${this.store.revision}|${this._scriptDataBroker.revision}`,
      barTimes: bars.map((bar) => bar.t),
      startedAt: Date.now(),
    });
    if (run.run === null) {
      for (const diagnostic of run.diagnostics) {
        this.telemetry.record("study.error", { detail: `${diagnostic.code}: ${diagnostic.message}` });
      }
      return null;
    }
    this._studyOutputSequences.set(instance.id, sequence + 1);
    this._studyOutputs.set(instance.id, run.run.output);
    const evaluation = this.studyEvaluations.find((item) => item.instance.id === instance.id);
    if (evaluation) evaluation.output = run.run.output;
    this._syncStudyOutputSource(instance, run.run.output);
    this._legendKey = "";
    this._invalidate("full");
    return run.run.output;
  }

  private _syncStudyOutputSource(instance: StudyInstance, rawOutput: StudyOutput): void {
    if (!this.layout) return;
    if (instance.visible === false) {
      this._hideStudyOutputSource(instance.id);
      return;
    }
    this._adoptOutputStyleOverrides(instance, rawOutput);
    const output = this._applyStudyInstanceStyle(rawOutput, instance);
    const definition = this._studyDefinition(instance.type);
    const config = definition ? effectiveStudyConfig(instance, definition) : null;
    const band = config?.band === true;
    const separate = config?.pane === "separate";
    const bandPaneId = `volume-band:${instance.id}`;
    const paneId = band ? bandPaneId : instance.paneId ?? MAIN_PANE_ID;
    const scaleId = instance.scaleId === null ? null : instance.scaleId ?? this._mainScaleId();
    const pricePaneId = band ? bandPaneId : separate ? paneId : MAIN_PANE_ID;
    const priceScaleId = scaleId ?? this._mainScaleId();
    const placement = {
      paneId,
      scaleId,
      pricePaneId,
      priceScaleId,
    };
    const scene = buildStudyRenderScene(output, placement);
    let entry = this._studyOutputSources.get(instance.id);
    if (!entry) {
      const source = new StudyModelRenderSource(`study-output:${instance.id}`, scene, {
        paneId: placement.paneId,
        scaleId: placement.scaleId,
        targetId: "pane:main:base",
        zOrder: 500,
        paneForPane: (paneId) => {
          if (paneId === bandPaneId) return this.layout ? studyBandRect(this.layout) : null;
          if (paneId === MAIN_PANE_ID) return this.layout?.main ?? null;
          return this.layout?.panes?.find((pane) => pane.id === paneId) ?? null;
        },
        scaleForLayer: (layer) => {
          const id = layer.scaleId ?? (layer.paneIntent === "price" ? this._mainScaleId() : null);
          return (id ? this.paneScales.get(id) : null)
            ?? (layer.paneIntent === "price" ? this.priceScale : null)
            ?? this.priceScale;
        },
        valueForLayer: (layer, value, visible) => {
          void layer;
          const projection = this._studyOutputProjection(instance, output);
          if (!projection) return value;
          return projection(value, visible) ?? value;
        },
        primaryBars: () => this.preparedSeries.bars,
      });
      source.setPrimaryBarsProvider(
        () => this.preparedSeries.bars,
        () => `${this.store.revision}|${this.preparedSeries.revision}`,
      );
      try {
        const cleanup = this.registerStudyModelSource(source);
        entry = { source, cleanup };
        this._studyOutputSources.set(instance.id, entry);
      } catch (error) {
        this.telemetry.record("study.error", {
          detail: error instanceof Error ? error.message : String(error),
        });
        return;
      }
    } else {
      entry.source.setScene(scene);
    }
  }

  /**
   * Persisted chart documents key presentation overrides by stable output-element
   * id, while workspace documents use plot ids. Normalize both into the runtime
   * `plots` overrides so settings, legend, and renderer share one source of truth.
   */
  private _adoptOutputStyleOverrides(instance: StudyInstance, output: StudyOutput): void {
    if (!instance.outputStyles) return;
    const definition = this._studyDefinition(instance.type);
    if (!definition) return;
    const elements = [
      ...output.series,
      ...output.markers,
      ...output.overlays,
      ...output.drawings,
      ...output.barColors,
      ...output.profiles,
    ];
    const plots = { ...(instance.plots ?? {}) };
    const remaining = { ...instance.outputStyles };
    let changed = false;
    for (const plot of definition.plots) {
      const element = elements.find((item) => "key" in item && item.key === plot.id);
      if (!element) continue;
      const persisted = instance.outputStyles[element.id] ?? instance.outputStyles[plot.id];
      if (!persisted) continue;
      const current = plots[plot.id] ?? {};
      plots[plot.id] = {
        ...(persisted.render !== undefined ? { type: persisted.render as StudyPlotType } : {}),
        ...(persisted.color !== undefined ? { color: persisted.color } : {}),
        ...(persisted.width !== undefined ? { width: persisted.width } : {}),
        ...(persisted.opacity !== undefined ? { opacity: persisted.opacity } : {}),
        ...(persisted.lineStyle !== undefined ? { dash: persisted.lineStyle } : {}),
        ...current,
      };
      delete remaining[element.id];
      delete remaining[plot.id];
      changed = true;
    }
    if (!changed) return;
    instance.plots = plots;
    instance.outputStyles = Object.keys(remaining).length ? remaining : undefined;
  }

  private _applyStudyInstanceStyle(output: StudyOutput, instance: StudyInstance): StudyOutput {
    const overrides = instance.plots ?? {};
    const outputOverrides = instance.outputStyles ?? {};
    const outputVisibility = instance.outputVisibility ?? {};
    const styleElement = <T extends { id: string; key?: string; display?: { pane?: boolean; priceScale?: boolean; legend?: boolean; dataWindow?: boolean } }>(element: T): T | null => {
      const key = element.key;
      const override = key ? overrides[key] : undefined;
      const outputOverride = outputOverrides[element.id] ?? (key ? outputOverrides[key] : undefined);
      if (outputVisibility[element.id] === false || override?.visible === false) return null;
      if (!override && !outputOverride) return element;
      const next = { ...element } as T & {
        style?: Record<string, unknown>;
        display?: Record<string, boolean>;
        render?: string;
      };
      // Persisted output-element styles are the fallback. Runtime plot styles
      // are the current settings and must win when both are present.
      if (outputOverride) {
        if (outputOverride.render !== undefined && "render" in next) next.render = outputOverride.render;
        if (outputOverride.display !== undefined) next.display = { ...outputOverride.display };
        if (outputOverride.zOrder !== undefined && "zOrder" in next) next.zOrder = outputOverride.zOrder;
        if (outputOverride.color !== undefined || outputOverride.width !== undefined || outputOverride.lineStyle !== undefined) {
          if (next.style && typeof next.style === "object") {
            const style = { ...next.style };
            if (outputOverride.color !== undefined) style.color = outputOverride.color;
            if (outputOverride.width !== undefined) style.width = outputOverride.width;
            if (outputOverride.opacity !== undefined) style.opacity = outputOverride.opacity;
            if (outputOverride.lineStyle !== undefined) style.lineStyle = outputOverride.lineStyle;
            next.style = style;
          } else if (outputOverride.color !== undefined) {
            (next as T & { color?: string }).color = outputOverride.color;
          }
        }
      }
      if (override?.display !== undefined) {
        next.display = {
          pane: (override?.display & 1) !== 0,
          priceScale: (override?.display & 4) !== 0,
          legend: (override?.display & 8) !== 0,
          dataWindow: (override?.display & 2) !== 0,
        };
      }
      if (next.style && typeof next.style === "object") {
        const style = { ...next.style };
        if (override?.color !== undefined) style.color = override?.color;
        if (override?.width !== undefined) style.width = override?.width;
        if (override?.dash !== undefined) style.lineStyle = override?.dash;
        if (override?.opacity !== undefined) style.opacity = override?.opacity;
        if (override?.fillColor !== undefined) style.fillColor = override?.fillColor;
        if (override?.size !== undefined) style.size = override?.size <= 8 ? "tiny" : override?.size <= 10 ? "small" : override?.size <= 13 ? "normal" : override?.size <= 17 ? "large" : "huge";
        next.style = style;
      } else if (override?.color !== undefined) {
        (next as T & { color?: string }).color = override?.color;
      }
      if (override?.type !== undefined && "render" in next) {
        next.render = override.type === "line-breaks"
          ? "lineBreaks"
          : override.type === "step-breaks"
            ? "stepBreaks"
            : override.type === "step-diamonds"
              ? "stepDiamonds"
              : override.type === "area-breaks"
                ? "areaBreaks"
                : override.type === "stepline"
                  ? "step"
                  : override.type;
      }
      return next;
    };
    const map = <T extends { id: string; key?: string }>(items: readonly T[]): T[] =>
      items.flatMap((item) => {
        const next = styleElement(item);
        return next === null ? [] : [next];
      });
    return {
      ...output,
      series: map(output.series),
      markers: map(output.markers),
      overlays: map(output.overlays),
      drawings: map(output.drawings),
      barColors: map(output.barColors),
      trades: map(output.trades),
      profiles: map(output.profiles),
    };
  }

  private _syncNativeStudyOutputs(
    evaluations: readonly StudyEvaluation[],
    context: StudyContext,
  ): void {
    for (const evaluation of evaluations) {
      if (evaluation.error) {
        this._removeStudyOutput(evaluation.instance.id);
        continue;
      }
      if (!evaluation.outputDraft) continue;
      const published = this._publishStudyOutput(evaluation.instance, evaluation.outputDraft, context.bars);
      if (published) evaluation.output = published;
    }
  }

  private _clearStudyData(): void {
    this._secondaryLoads.clear();
    this._secondaryFailures.clear();
    this._scriptDataBroker.clear();
  }

  private _secondaryContext(
    instances: readonly StudyInstance[],
    context: StudyContext,
  ): ReadonlyMap<string, readonly Bar[]> {
    const secondary = new Map<string, readonly Bar[]>();
    for (const instance of instances) {
      const definition = this.studyEngine.registry.get(instance.type);
      const requirements = definition?.dataRequirements?.(instance.inputs) ?? [];
      for (const requirement of requirements) {
        const request = planRequirement(requirement, {
          primarySymbol: context.symbol.symbol,
          primaryTimeframe: context.timeframe,
          primaryBars: context.bars,
          runId: `study:${instance.id}`,
        });
        if (request === null) {
          secondary.set(requirement.key, context.bars);
          continue;
        }
        const key = seriesKey(request);
        if (this._secondaryFailures.has(key)) continue;
        const bars = this._scriptDataBroker.peek(request);
        if (bars !== undefined) {
          secondary.set(requirement.key, bars);
          continue;
        }
        if (this._secondaryLoads.has(key)) continue;
        this._secondaryLoads.add(key);
        void this._scriptDataBroker.loadRequest(request).then(() => {
          this._secondaryLoads.delete(key);
          if (this.destroyed) return;
          this.studyEngine.clearCache();
          this._studyVisibleKey = "";
          this._legendKey = "";
          this._evaluateStudies(true);
          this._invalidate("full");
        }, (error: unknown) => {
          this._secondaryLoads.delete(key);
          this._secondaryFailures.add(key);
          if (error instanceof StudyDataError) {
            this.telemetry.record("study.error", { detail: `${error.code}: ${error.message}` });
          }
        });
      }
    }
    return secondary;
  }

  private _evaluateStudies(force = false): void {
    const visible = this._visibleBounds();
    const prepared = this.preparedSeries;
    const key = [
      this.symbol,
      this.timeframe,
      prepared.revision,
      prepared.studySource,
      this.store.revision,
      this.replay?.cursor ?? "",
      visible.from,
      visible.to,
      this.studyInstances.map((instance) => `${instance.id}:${instance.type}:${JSON.stringify(instance.inputs)}:${instance.visible ?? true}:${instance.pane ?? ""}:${instance.scale ?? ""}:${instance.paneId ?? ""}:${instance.scaleId === null ? "no-scale" : instance.scaleId ?? ""}:${JSON.stringify(instance.plots ?? {})}`).join(","),
    ].join("|");
    if (!force && key === this._studyVisibleKey) return;
    this._studyVisibleKey = key;
    const symbol = SYMBOL_INFO[this.symbol] ?? {
      symbol: this.symbol,
      name: this.symbol,
      exchange: "SIM",
      currency: "USD",
      type: "equity" as const,
    };
    const context: StudyContext = {
      bars: prepared.studySource === "display" ? prepared.bars : this._sourceBars(),
      symbol,
      timeframe: this.timeframe,
      session: symbolSession(this.symbol),
      visible,
      revision: `${prepared.revision}|${this.store.revision}|${this.replay?.cursor ?? ""}|${this._scriptDataBroker.revision}`,
      dataMutation: this._studyMutation,
    };
    const nativeInstances = this._nativeInstances();
    for (const [instanceId, output] of this._studyOutputs) {
      const instance = this.studyInstances.find((item) => item.id === instanceId);
      if (instance) this._syncStudyOutputSource(instance, output);
    }
    context.secondary = this._secondaryContext(nativeInstances, context);
    this._setScriptVisibleRange();
    if (!this._studyWorker) {
      this.studyEvaluations = this._evaluations.merge(this.studyEngine.evaluate(nativeInstances, context));
      this._syncNativeStudyOutputs(
        this.studyEvaluations.filter((evaluation) => nativeInstances.some((item) => item.id === evaluation.instance.id)),
        context,
      );
      this.emit("studies", this.studyEvaluations);
      if (this.layout) {
        this._applyLayout(this._computeLayout(this.layout.width, this.layout.height));
      }
      return;
    }
    const token = ++this._studyWorkerToken;
    const activeIds = new Set(nativeInstances.map((instance) => instance.id));
    this.studyEvaluations = this.studyEvaluations.filter(
      (evaluation) => activeIds.has(evaluation.instance.id) || this._scriptSessions.has(evaluation.instance.id),
    );
    void Promise.all(
      nativeInstances.map(async (instance) => {
        try {
          return await this._studyWorker!.execute(instance, context);
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return null;
          throw error;
        }
      }),
    )
      .then((results) => {
        if (this.destroyed || token !== this._studyWorkerToken) return;
        this.studyEvaluations = this._evaluations.merge(
          results.filter((evaluation): evaluation is StudyEvaluation => evaluation !== null),
        );
        this._syncNativeStudyOutputs(
          this.studyEvaluations.filter((evaluation) => nativeInstances.some((item) => item.id === evaluation.instance.id)),
          context,
        );
        this.emit("studies", this.studyEvaluations);
        if (this.layout) {
          this._applyLayout(this._computeLayout(this.layout.width, this.layout.height));
        }
        this._legendKey = "";
        this._updateLegend(this.hover?.index ?? null);
        this._invalidate("full");
      })
      .catch((error: unknown) => {
        if (this.destroyed || token !== this._studyWorkerToken) return;
        console.error(error);
        this._invalidate("full");
      });
  }

  key(): string {
    return `${this.symbol}|${formatTimeframe(this.timeframe)}`;
  }

  emit(name: AtlasChartEventName, payload: unknown): void {
    if (this.destroyed) return;
    const normalized = name === "error" ? toAtlasChartError(payload) : payload;
    const handlerName = `on${name.charAt(0).toUpperCase()}${name.slice(1)}` as keyof AtlasChartOptions;
    const handler = this.options[handlerName];
    if (typeof handler === "function") {
      try {
        (handler as (value: unknown) => void)(normalized);
      } catch (error) {
        this._reportListenerError(error);
      }
    }
    const listeners = this._listeners.get(name);
    if (listeners) {
      for (const listener of [...listeners]) {
        try {
          listener(normalized);
        } catch (error) {
          this._reportListenerError(error);
        }
      }
    }
  }

  private _reportListenerError(error: unknown): void {
    console.error(error);
    this.telemetry.record("chart.error", {
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  private _settleReady(): void {
    if (this._readySettled) return;
    this._readySettled = true;
    this._readyState = "ready";
    this.telemetry.record("chart.ready", { symbol: this.symbol, timeframe: formatTimeframe(this.timeframe) });
    this._resolveReady();
  }

  private _failReady(error: AtlasChartError): void {
    if (this._readySettled) return;
    this._readySettled = true;
    this._readyState = "error";
    this._rejectReady(error);
  }

  private _bind(): void {
    const canvas = this.layers.overlayCanvas;
    canvas.addEventListener("pointerdown", this._onPointerDown);
    canvas.addEventListener("pointermove", this._onPointerMove);
    canvas.addEventListener("pointerup", this._onPointerUp);
    canvas.addEventListener("pointercancel", this._onPointerCancel);
    canvas.addEventListener("lostpointercapture", this._onLostCapture);
    canvas.addEventListener("pointerleave", this._onPointerLeave);
    canvas.addEventListener("wheel", this._onWheel, { passive: false });
    canvas.addEventListener("dblclick", this._onDoubleClick);
    this.host.addEventListener("keydown", this._onKeyDown);
    this.host.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("blur", this._onWindowBlur);
    window.addEventListener("beforeunload", this._onBeforeUnload);
    document.addEventListener?.("visibilitychange", this._onVisibilityChange);
  }

  private _observeResize(): void {
    this.resizeObserver = new ResizeObserver(() => this._queueResize());
    this.resizeObserver.observe(this.host);
    this._queueResize();
  }

  /** Coalesce every ResizeObserver burst into one resize/paint per frame. */
  private _queueResize(): void {
    if (this.destroyed || this._resizeFrame) return;
    this._resizeFrame = requestAnimationFrame(() => {
      this._resizeFrame = 0;
      this.resize();
    });
    this.stats.resizeScheduled += 1;
  }

  async loadData({
    quiet = false,
    resetViewport = true,
    viewport = null,
  }: {
    quiet?: boolean;
    resetViewport?: boolean;
    viewport?: ViewportSnapshot | null;
  } = {}): Promise<void> {
    if (this._initialFeedPending) return;
    const token = ++this.loadToken;
    this._detachSubscription();
    this.feed.cancelBars?.(this._feedRequestId);
    this._backfillAbort?.abort();
    if (this._backfillAbort) this.feed.cancelBars?.(this._backfillRequestId);
    this._backfillAbort = null;
    this._backfillPending = false;
    this._backfillExhausted = false;
    const validation = validateTimeframeRequest(this._feedTimeframeConfig, this.timeframe);
    if (!validation.ok || !validation.timeframe) {
      const error = new AtlasChartError(
        "timeframe",
        validation.reason ?? "Timeframe is not available for this feed.",
        { recoverable: true },
      );
      this._setLoading(false);
      this.emit("error", error);
      this._failReady(error);
      throw error;
    }
    this.timeframe = validation.timeframe;
    if (!quiet) this._setLoading(true);
    const requestId = ++this._feedRequestId;
    this._feedAbort?.abort();
    const controller = new AbortController();
    this._feedAbort = controller;
    try {
      const page: BarPage = await this.feed.loadBars({
        symbol: this.symbol,
        timeframe: this.timeframe,
        firstDataRequest: true,
        requestId,
        signal: controller.signal,
      });
      if (token !== this.loadToken || this.destroyed || controller.signal.aborted) return;
      const bars: readonly Bar[] = page.bars;
      if (token !== this.loadToken || this.destroyed || controller.signal.aborted) return;
      this.store.setBars(bars);
      this._prepareSeries();
      this._clearStudyData();
      this._restartScriptSessions();
      this._syncCompareLease();
      this._evaluateStudies(true);
      this.selectedId = null;
      this.pending = null;
      this.drawings = this.drawingsByKey.get(this.key()) ?? [];
      this.history.clear();
      // The first paint can arrive before a ResizeObserver callback. Force the
      // layout pass so the default visible bar count uses the real plot width.
      this._resizeKey = "";
      this.resize();
      if (!resetViewport && viewport) {
        this._restoreViewportAfterLoad(viewport);
      } else {
        this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
      }
      this._evaluateStudies(true);
        this._attachSubscription();
      this._setLoading(false);
      this._invalidate("full");
      this.emit("symbol", { symbol: this.symbol, timeframe: this.timeframe });
      this.emit("chartType", this.chartType);
      if (this.layout && this._seriesLength()) {
        if (this.raf) {
          cancelAnimationFrame(this.raf);
          this.raf = 0;
        }
        this._frame();
      } else {
        this._updateLegend();
        this._settleReady();
      }
      this.telemetry.record("chart.symbol", { symbol: this.symbol, timeframe: formatTimeframe(this.timeframe) });
    } catch (error) {
      if (token !== this.loadToken || this.destroyed || controller.signal.aborted) return;
      const chartError = toAtlasChartError(error, "feed");
      console.error(chartError);
      this._setLoading(false);
      this.emit("error", chartError);
      this.telemetry.record("chart.error", { detail: chartError.message });
      this._failReady(chartError);
    } finally {
      if (this._feedAbort === controller) this._feedAbort = null;
    }
  }

  private _setLoading(loading: boolean): void {
    this._loading = loading;
    if (!this._readySettled && loading) this._readyState = "loading";
    this.emit("loading", { loading, symbol: this.symbol, timeframe: this.timeframe });
  }

  private _restoreViewportAfterLoad(viewport: ViewportSnapshot): void {
    const length = this._seriesLength();
    if (!length) return;
    this.timeScale.barSpacing = this.timeScale.clampBarSpacing(viewport.barSpacing);
    const rightOffset = Number.isFinite(viewport.rightOffset)
      ? viewport.rightOffset
      : viewport.firstBar + this.timeScale.visibleCount - length;
    this.timeScale.firstBar = length - this.timeScale.visibleCount + rightOffset;
    this.timeScale.clampToData(length);
  }

  resize(): void {
    if (this.destroyed || this._resizing) return;
    const rect = this.host.getBoundingClientRect();
    this._hostRect = rect;
    const width = Math.max(220, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));
    if (!width || !height) return;
    const current = this.layers.rendering;
    const dpr = window.devicePixelRatio || 1;
    const key = `${width}x${height}@${dpr}@${current.bitmapWidth}x${current.bitmapHeight}`;
    if (this.layout && key === this._resizeKey) {
      this.stats.resizeSkipped += 1;
      return;
    }
    this._resizing = true;
    try {
      const length = this._seriesLength();
      const wasAtRight = length ? this.timeScale.isAtLatest(length) : true;
      this.layers.resize(width, height);
      this._applyLayout(this._computeLayout(width, height));
      if (length) {
        // Keep the current zoom/first bar; only follow-latest cells stay
        // pinned to the right edge when the plot width changes.
        if (wasAtRight) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
        this.timeScale.clampToData(length);
      }
      this._resizeKey = `${width}x${height}@${window.devicePixelRatio || 1}@${this.layers.bitmapWidth}x${this.layers.bitmapHeight}`;
      this.stats.resizeCount += 1;
      this._mask.invalidate({
        type: "dpr",
        bitmapWidth: this.layers.bitmapWidth,
        bitmapHeight: this.layers.bitmapHeight,
      });
      this._syncDirty();
      if (this.layout && length) {
        // Paint in this same task: canvas backing-store changes clear pixels,
        // so deferring to a later rAF would present a blank frame.
        if (this.raf) {
          cancelAnimationFrame(this.raf);
          this.raf = 0;
        }
        this._frame();
        this.stats.resizePaintCount += 1;
      }
    } finally {
      this._resizing = false;
    }
  }

  invalidate(level: LegacyInvalidation = "full", paneId = MAIN_PANE_ID): void {
    if (this.destroyed) return;
    this._mask.invalidate(legacyInvalidationEvent(level, paneId));
    this._syncDirty();
    this._schedule();
  }

  /**
   * Register a model-study scene source on an existing stage-A target.
   *
   * The host calls `source.setScene(next)` and then `chart.invalidate("data")`.
   * The source paints through the normal frame planner and layer stack.
   */
  registerStudyModelSource(source: StudyModelRenderSource): () => void {
    if (this.destroyed) {
      throw new Error("Cannot register a study model source on a destroyed chart");
    }
    if (this._studyModelSources.has(source.id)) {
      throw new Error(`Study model source "${source.id}" is already registered`);
    }
    const view = source.views()[0];
    if (!view) {
      throw new Error(`Study model source "${source.id}" has no view`);
    }
    const target = this.renderTargets.find((entry) => entry.id === view.targetId);
    if (!target || target.layer !== "data") {
      throw new Error(`Study model source "${source.id}" must target the data layer`);
    }
    const backdrop = source.createPriceBackdrop(`${source.id}:price-backdrop`);
    let unregisterBackdrop: (() => void) | null = null;
    let unregisterBackdropSource: (() => void) | null = null;
    if (backdrop !== null) {
      const backdropView = backdrop.views()[0];
      if (backdropView === undefined) {
        throw new Error(`Study model source "${backdrop.id}" has no view`);
      }
      unregisterBackdropSource = this.registry.registerSource(backdrop);
      try {
        unregisterBackdrop = this.registry.registerView(backdrop.id, backdropView.targetId, backdropView);
      } catch (error) {
        unregisterBackdropSource();
        throw error;
      }
    }
    let unregisterSource: () => void;
    try {
      unregisterSource = this.registry.registerSource(source);
    } catch (error) {
      unregisterBackdrop?.();
      unregisterBackdropSource?.();
      throw error;
    }
    let unregisterView: () => void;
    try {
      unregisterView = this.registry.registerView(source.id, view.targetId, view);
    } catch (error) {
      unregisterSource();
      unregisterBackdrop?.();
      unregisterBackdropSource?.();
      throw error;
    }
    const provider = () => this._sourceBars();
    const revision = () => this.preparedSeries.revision;
    source.setPrimaryBarsProvider(provider, revision);
    backdrop?.setPrimaryBarsProvider(provider, revision);
    this._studyModelSources.set(source.id, source);
    const cleanup = (): void => {
      this._studyModelSources.delete(source.id);
      this._studyModelSourceCleanups.delete(source.id);
      source.release();
      unregisterView();
      unregisterSource();
      unregisterBackdrop?.();
      unregisterBackdropSource?.();
      if (!this.destroyed) this.invalidate("data");
    };
    this._studyModelSourceCleanups.set(source.id, cleanup);
    this.invalidate("data");
    return cleanup;
  }

  /**
   * Typed invalidation seam for hosts and future render sources. Hover stays
   * top-only by default; pass affectsBase=true only when a source changes
   * pixels on the base target.
   */
  invalidateEvent(event: InvalidationEvent): void {
    if (this.destroyed) return;
    this._mask.invalidate(event);
    this._syncDirty();
    this._schedule();
    if (event.type === "viewport") this._maybeBackfill();
  }

  private _invalidate(level: LegacyInvalidation): void {
    this.invalidateEvent(legacyInvalidationEvent(level));
  }

  private _syncDirty(): void {
    const level = this._mask.fullInvalidation();
    const paneLevel = this._mask.forPane(MAIN_PANE_ID).level;
    const channels = this._mask.channels();
    const fallbackAll = channels.size === 0 && Math.max(level, paneLevel) >= InvalidationLevel.Light;
    this.dirty = {
      grid: level >= InvalidationLevel.Full || channels.has("grid") || fallbackAll,
      data: level >= InvalidationLevel.Full || channels.has("data") || fallbackAll,
      drawings: level >= InvalidationLevel.Full || channels.has("drawings") || fallbackAll,
      overlay:
        level >= InvalidationLevel.Full ||
        level >= InvalidationLevel.Cursor ||
        paneLevel >= InvalidationLevel.Cursor ||
        channels.has("overlay"),
    };
  }

  private _schedule(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this._frame();
    });
  }

  private _visibleBounds(): VisibleRange {
    const length = this._seriesLength();
    if (!length) return { from: 0, to: -1 };
    const from = Math.max(0, Math.floor(this.timeScale.firstBar) - 1);
    const to = Math.min(length - 1, Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount) + 1);
    return { from, to };
  }

  /** Bars whose centers are inside the plot; used for autoscale, not overscan. */
  private _strictVisibleRange(): VisibleRange {
    const length = this._seriesLength();
    if (!length) return { from: 0, to: -1 };
    const from = Math.max(0, Math.ceil(this.timeScale.firstBar - 0.5));
    const to = Math.min(
      length - 1,
      Math.floor(this.timeScale.firstBar + this.timeScale.visibleCount - 0.5),
    );
    return { from, to };
  }

  /**
   * Height margins in 0..1. The legacy settings values are range percentages;
   * the default 20/20 pair is bridged to the documented 10/8 height defaults.
   * Explicit non-default values keep their legacy range-padding meaning until
   * T09/T10 add dedicated height-margin fields.
   */
  private _scaleMargins(): { top: number; bottom: number } {
    const margins = this.settings.margins;
    const topPercent = clamp(margins.topPercent, 0, MAX_SCALE_MARGIN_PERCENT);
    const bottomPercent = clamp(margins.bottomPercent, 0, MAX_SCALE_MARGIN_PERCENT);
    const legacyDefaults = DEFAULT_CHART_SETTINGS.margins;
    if (topPercent === legacyDefaults.topPercent && bottomPercent === legacyDefaults.bottomPercent) {
      return { top: DEFAULT_SCALE_MARGIN_TOP, bottom: DEFAULT_SCALE_MARGIN_BOTTOM };
    }
    const topRange = topPercent / 100;
    const bottomRange = bottomPercent / 100;
    const visible = 1 + topRange + bottomRange;
    return { top: topRange / visible, bottom: bottomRange / visible };
  }

  private _mainScaleState(): PaneScaleState | null {
    const pane = this.paneLayout.panes.find((item) => item.main);
    if (!pane) return null;
    return (
      pane.scales.find((scale) => scale.domain === "price") ??
      pane.scales[0] ??
      null
    );
  }

  private _mainManualRange(): { min: number; max: number } | null {
    const scale = this._mainScaleState();
    if (!scale?.manualRange) return null;
    if (!Number.isFinite(scale.manualRange.min) || !Number.isFinite(scale.manualRange.max)) return null;
    if (scale.manualRange.max <= scale.manualRange.min) return null;
    return { min: scale.manualRange.min, max: scale.manualRange.max };
  }

  private _clearMainManualRange(): void {
    const pane = this.paneLayout.panes.find((item) => item.main);
    const scale = this._mainScaleState();
    if (pane && scale) this.paneLayout = resetPaneScaleRange(this.paneLayout, pane.id, scale.id);
  }

  private _rawRange(scale: PriceScale): { min: number; max: number } | null {
    if (!Number.isFinite(scale.min) || !Number.isFinite(scale.max) || scale.max <= scale.min) return null;
    const min = scale.unproject(scale.min);
    const max = scale.unproject(scale.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
    return { min, max };
  }

  private _resolveMainBase(bars: readonly Bar[], visible: VisibleRange): number | null {
    if (!bars.length) return null;
    return resolveBaseValue(bars.map((bar) => bar.c), visible.from);
  }

  /**
   * Apply the asymmetric reference platform mode-conversion policy to the one raw
   * main-scale range. Entering percent/indexed discards manual; leaving
   * percent/indexed and normal<->log convert or fall back to autoscale.
   */
  private _applyModeRangePolicy(from: PriceScaleMode, to: PriceScaleMode): void {
    const effect = modeChangeEffect(scaleModeForPolicy(from), scaleModeForPolicy(to));
    if (effect === "none") return;
    const raw = this._mainManualRange();
    if (effect === "convert-log") {
      if (!raw) return;
      if (to === "log") {
        const min = priceToLogical(raw.min, "log");
        const max = priceToLogical(raw.max, "log");
        if (min == null || max == null || !Number.isFinite(min) || !Number.isFinite(max)) {
          this._clearMainManualRange();
        }
      }
      return;
    }
    // force-autoscale, convert-to-price, convert-through-price
    this._clearMainManualRange();
  }

  private _mainSeriesSource(): ScaleSource {
    return {
      id: "_seriesId",
      domain: "price",
      visible: true,
      rawRange: (range) => {
        const bars = this.preparedSeries.bars;
        const closeOnly = isCloseOnlyChartType(this.chartType);
        let low = Infinity;
        let high = -Infinity;
        for (let index = range.from; index <= range.to; index += 1) {
          const bar = bars[index];
          if (!bar) continue;
          if (closeOnly) {
            low = Math.min(low, bar.c);
            high = Math.max(high, bar.c);
          } else {
            low = Math.min(low, bar.l);
            high = Math.max(high, bar.h);
          }
        }
        if (this.chartType === "drawdown") {
          low = Math.min(low, 0);
          high = Math.max(high, 0);
        }
        return Number.isFinite(low) && Number.isFinite(high) ? { min: low, max: high } : null;
      },
      firstVisibleValue: (range) => {
        const bars = this.preparedSeries.bars;
        for (let index = range.from; index <= range.to; index += 1) {
          const value = bars[index]?.c;
          if (value != null && Number.isFinite(value)) return value;
        }
        return null;
      },
    };
  }

  private _studyOutputScaleSourcesFor(
    instance: StudyInstance,
    output: StudyOutput,
  ): ReturnType<typeof createStudyScaleSources> {
    const definition = this._studyDefinition(instance.type);
    if (!definition) return [];
    const config = effectiveStudyConfig(instance, definition);
    const studyDomain = config.scale === "volume"
      ? "volume" as const
      : config.scale === "bounded"
        ? "bounded" as const
        : "price" as const;
    const scaleId = instance.scaleId === null ? null : instance.scaleId ?? this._mainScaleId();
    const separate = config.pane === "separate";
    const paneId = instance.paneId ?? MAIN_PANE_ID;
    const hidden = new Set<string>();
    for (const element of [
      ...output.series,
      ...output.markers,
      ...output.overlays,
      ...output.drawings,
      ...output.barColors,
      ...output.trades,
      ...output.profiles,
    ]) {
      if (instance.outputVisibility?.[element.id] === false) hidden.add(element.id);
      const key = "key" in element ? element.key : undefined;
      if (key && instance.plots?.[key]?.visible === false) hidden.add(element.id);
    }
    const sources = createStudyScaleSources(output, {
      timeline: createStudyTimeline(this.preparedSeries.bars.map((bar) => bar.t)),
      placement: {
        paneId,
        scaleId,
        pricePaneId: separate ? paneId : MAIN_PANE_ID,
        priceScaleId: scaleId,
      },
      domain: studyDomain,
      priceDomain: config.band || config.scale === "volume" ? studyDomain : "price",
    }).filter((source) => !hidden.has(source.elementId));
    const projection = this._studyOutputProjection(instance, output);
    if (!projection) return sources;
    return sources.map((source) => ({
      ...source,
      rawRange: (visible: VisibleRange) => {
        const range = source.rawRange(visible);
        if (!range) return null;
        const min = projection(range.min, visible);
        const max = projection(range.max, visible);
        if (min === null || max === null) return null;
        return { min: Math.min(min, max), max: Math.max(min, max) };
      },
      firstVisibleValue: (visible: VisibleRange) => {
        const value = source.firstVisibleValue(visible);
        return value === null ? null : projection(value, visible);
      },
    }));
  }

  private _studyOutputProjection(
    instance: StudyInstance,
    output: StudyOutput,
  ): ((value: number, visible: VisibleRange) => number | null) | null {
    if (instance.type !== "compare" || !this._compareModeOwners.has(instance.id)) return null;
    const primaryBars = this.preparedSeries.bars;
    const series = output.series.find((item) => item.family === "value");
    if (!series || series.family !== "value") return null;
    let cachedKey = "";
    let cachedPrimary: number | null = null;
    let cachedSecondary: number | null = null;
    return (value, visible) => {
      const key = `${visible.from}:${visible.to}`;
      if (key !== cachedKey) {
        cachedKey = key;
        cachedPrimary = this._resolveMainBase(primaryBars, visible);
        const from = primaryBars[visible.from]?.t ?? -Infinity;
        const to = primaryBars[visible.to]?.t ?? Infinity;
        cachedSecondary = null;
        for (const point of series.points) {
          if (point.time < from) continue;
          if (point.time > to) break;
          if (point.value !== null && Number.isFinite(point.value)) {
            cachedSecondary = point.value;
            break;
          }
        }
      }
      if (cachedPrimary === null || cachedSecondary === null || cachedSecondary === 0) return null;
      return (cachedPrimary * value) / cachedSecondary;
    };
  }

  private _syncPaneScales(): void {
    if (!this.layout) return;
    const visible = this._visibleBounds();
    const strict = this._strictVisibleRange();
    this.visible = visible;
    if (this.studyInstances.some((instance) => ["vpvr", "vpfr", "svp", "avwap", "compare"].includes(instance.type))) {
      this._evaluateStudies();
    }
    const evaluations = new Map(this.studyEvaluations.map((evaluation) => [evaluation.instance.id, evaluation]));
    const nextScales = new Map<string, PriceScale>();
    const goldenOption = chartTypeOption(this.chartType);
    const mainScaleState = this._mainScaleState();
    const mainSnapshotId = mainScaleState?.id ?? "scale-main-price";

    for (const pane of this.paneLayout.panes) {
      const paneRect = this.layout.panes?.find((item) => item.id === pane.id);
      const snapshots: { snapshot: PaneScaleState; overlay: boolean }[] = [
        ...pane.scales.map((snapshot) => ({ snapshot, overlay: false })),
        ...Object.values(pane.overlayScales ?? {}).map((snapshot) => ({ snapshot, overlay: true })),
      ];
      for (const entry of snapshots) {
        const { snapshot, overlay } = entry;
        if (!overlay && snapshot.axisVisible === false) continue;
        let scale = snapshot.id === mainSnapshotId
          ? this.priceScale
          : nextScales.get(snapshot.id) ?? this.paneScales.get(snapshot.id) ?? new PriceScale({ id: snapshot.id });
        const mainLeased = snapshot.id === mainSnapshotId && this._compareModeOwners.size > 0;
        scale.side = snapshot.side;
        if (!mainLeased) scale.mode = snapshot.mode;
        if (!mainLeased) scale.format = snapshot.format;
        scale.domain = snapshot.domain;
        scale.axisVisible = snapshot.axisVisible !== false;
        scale.mainSourceId = snapshot.mainSourceId;
        scale.alignLabels = snapshot.alignLabels;
        scale.autoScale = snapshot.autoScale;
        scale.lockScale = snapshot.lockScale;
        scale.scaleSeriesOnly = snapshot.scaleSeriesOnly;
        scale.invert = snapshot.invert;
        scale.margins = { ...snapshot.margins };
        scale.manualRange = snapshot.manualRange ? { ...snapshot.manualRange } : null;
        if (overlay && snapshot.overlay) {
          scale.setOverlay(snapshot.overlay);
        } else {
          scale.setOverlay(undefined);
          scale.axisVisible = snapshot.axisVisible !== false;
        }
        if (paneRect) {
          scale.setBounds(paneRect.top, paneRect.height);
        }

        for (const source of [...scale.sources]) scale.detach(source.id);
        if (snapshot.id === mainSnapshotId) {
          if (!mainLeased) {
            scale.mode = this.chartType === "drawdown"
              ? "normal"
              : this.scaleMode === "linear"
                ? "normal"
                : this.scaleMode;
            scale.format = goldenOption.axisFormat;
          }
          scale.margins = this._scaleMargins();
          scale.attach(this._mainSeriesSource());
          for (const evaluation of this.studyEvaluations) {
            if (evaluation.instance.visible === false || evaluation.error) continue;
            const current = this.studyInstances.find((item) => item.id === evaluation.instance.id) ?? evaluation.instance;
            if (evaluation.output) {
              const config = effectiveStudyConfig(current, evaluation.definition);
              if (config.band || config.scale === "volume") continue;
              for (const source of this._studyOutputScaleSourcesFor(current, evaluation.output)) {
                if (source.scaleId !== snapshot.id || source.domain !== snapshot.domain) continue;
                scale.attach(source);
              }
              continue;
            }
            continue;
          }
        } else {
          for (const studyId of pane.studyIds) {
            const evaluation = evaluations.get(studyId);
            if (!evaluation || evaluation.error || evaluation.instance.visible === false) continue;
            const current = this.studyInstances.find((item) => item.id === evaluation.instance.id) ?? evaluation.instance;
            if (current.scaleId !== snapshot.id) continue;
            if (evaluation.output) {
              for (const source of this._studyOutputScaleSourcesFor(current, evaluation.output)) {
                if (source.scaleId !== snapshot.id || source.domain !== snapshot.domain) continue;
                scale.attach(source);
              }
              continue;
            }
          }
        }

        scale.recalculate(snapshot.id === mainSnapshotId ? strict : visible);
        if (snapshot.domain === "bounded" && !snapshot.manualRange) {
          scale.setPriceRange(0, 100, 0.04);
        }
        nextScales.set(snapshot.id, scale);
      }
    }

    this.paneScales.clear();
    for (const [id, scale] of nextScales) this.paneScales.set(id, scale);
    if (!this.paneScales.has("scale-main-price")) this.paneScales.set("scale-main-price", this.priceScale);

    const mainPane = this.paneLayout.panes.find((pane) => pane.main);
    const volumeOverlay = Object.values(mainPane?.overlayScales ?? {})
      .find((scale) => scale.domain === "volume" && scale.axisVisible === false);
    const liveVolumeScale = volumeOverlay ? this.paneScales.get(volumeOverlay.id) : null;
    if (liveVolumeScale && this.layout) {
      this.layout.volumeHeight = Math.max(8, Math.min(liveVolumeScale.height, this.layout.main.height));
    }
  }

  private _frame(): void {
    if (!this.layout || !this._seriesLength()) return;
    const start = performance.now();
    try {
      const { grid, data } = this.dirty;
      if (grid || data) {
        this._syncPaneScales();
      }

      const mask = this._mask;
      const state = this._renderState();
      const plan = this.registry.beginFrame(mask, this._frameScope(state));
      this._recordPlan(plan);
      this.registry.paint(plan);
    } catch (error) {
      this.stats.paintErrors += 1;
      console.error("Atlas frame failed", error);
    } finally {
      this._mask = InvalidationMask.none();
      this.dirty = { grid: false, data: false, drawings: false, overlay: false };
    }
    this.stats.frames += 1;
    const elapsed = performance.now() - start;
    this.stats.frameMs = elapsed;
    this._updateLegend(this.hover?.index ?? null);
    this._emitCrosshairIfChanged();
    this._emitViewportIfChanged();
    this._emitStatus();
    if (!this._readySettled && !this._loading && this._seriesLength() > 0) {
      this._settleReady();
    }
  }

  private _recordPlan(plan: FramePlan): void {
    const seen = new Set<string>();
    for (const target of plan.targets) {
      const layer = target.layer;
      if (layer !== "grid" && layer !== "data" && layer !== "drawings" && layer !== "overlay") continue;
      if (seen.has(layer)) continue;
      seen.add(layer);
      this.stats.layerPaints[layer] += 1;
    }
  }

  private _frameScope(state: RenderState): FrameScope {
    const layout = this.layout;
    if (!layout) throw new Error("Cannot build a frame scope before layout exists");
    const panes = new Map<string, ChartLayout["main"]>();
    for (const pane of layout.panes ?? []) {
      panes.set(pane.id, { top: pane.top, bottom: pane.bottom, height: pane.height });
    }
    if (!panes.has(MAIN_PANE_ID)) {
      panes.set(MAIN_PANE_ID, { ...layout.main });
    }
    const viewport: RenderViewport = {
      firstBar: this.timeScale.firstBar,
      barSpacing: this.timeScale.barSpacing,
      visibleCount: this.timeScale.visibleCount,
      plotWidth: layout.plotWidth,
      plotHeight: layout.main.height,
      from: this.visible.from,
      to: this.visible.to,
    };
    const targets = new Map(this.renderTargets.map((target) => [target.id, target] as const));
    return {
      viewport,
      revisions: {
        data: this.store.revision,
        style: this._styleRevision,
        theme: this._themeRevision,
        chartType: this._chartTypeRevision,
      },
      scales: { price: this.priceScale.revision, time: this.timeScale.revision },
      timezone: symbolSession(this.symbol).timezone,
      layoutRevision: this._layoutRevision,
      panes,
      targets,
      layers: this.layers.snapshot(),
      chartState: state,
    };
  }

  private _screenForPoint(point: DrawingAnchor): ChartPoint {
    const index = this.getIndexForTime(point.t);
    return { x: this.timeScale.xForIndex(index), y: this.priceScale.toY(point.price) };
  }

  private _renderState(): RenderState {
    let pending: PendingPreview | null = null;
    if (this.pending) {
      const anchors = this.pending.points.map((point) => ({ t: point.t, price: point.price }));
      if (this.pointer) {
        const pointerPoint = this._dataPointAt(this.pointer);
        if (pointerPoint) anchors.push({ t: pointerPoint.t, price: pointerPoint.price });
      }
      pending = { type: this.pending.type, anchors };
    }
    if (!this.layout) {
      throw new Error("Cannot build render state before layout exists");
    }
    const lastDisplayBar = this.preparedSeries.bars[this.preparedSeries.bars.length - 1] ?? null;
    return {
      layout: this.layout,
      theme: this.theme,
      priceScale: this.priceScale,
      timeScale: this.timeScale,
      bars: this.preparedSeries.bars,
      series: this.preparedSeries,
      options: this.chartTypeOptions,
      chartType: this.chartType,
      visible: this.visible,
      studyEvaluations: this.studyEvaluations,
      studyModelBarColors: this._studyModelBarColorOverrides(),
      timeframe: this.timeframe,
      timezone: symbolSession(this.symbol).timezone,
      session: symbolSession(this.symbol),
      symbol: this.symbol,
      hover: this.hover,
      lastBar: lastDisplayBar,
      drawings: this.drawings,
      selectedId: this.selectedId,
      hoveredHandle: this.hoveredHandle,
      pending,
      alerts: this.getAlerts().filter((alert) => alert.display === "priceLine" && !alert.stale),
      alertMarkers: this._alertMarkers(),
      showCurrentPrice: true,
      paneScales: this.paneScales,
      timeAt: (index) => this.getTimeAt(index),
      screenFor: (drawing) =>
        screenPoints(drawing, this.timeScale, this.priceScale, (t) => this.getIndexForTime(t)),
    };
  }

  private _studyModelBarColorOverrides(): ReadonlyMap<number, StudyBarColorOverride> | undefined {
    if (this._studyModelSources.size === 0) return undefined;
    return resolveStudyModelBarColorOverrides(
      [...this._studyModelSources.values()],
      this.preparedSeries,
      this.visible,
    );
  }

  private _defaultLegendIndex(): number {
    const length = this._seriesLength();
    if (!length) return -1;
    return clamp(Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount) - 1, 0, length - 1);
  }

  private _updateLegend(index: number | null = null): void {
    if (!this._seriesLength()) return;
    const prepared = this.preparedSeries;
    const displayIndex = clamp(index ?? this._defaultLegendIndex(), 0, this._seriesLength() - 1);
    const displayBar = prepared.bars[displayIndex];
    if (!displayBar) return;
    const sourceIndex = prepared.sourceIndexAt(displayIndex);
    const sourceBar = this.store.at(sourceIndex);
    const displayLegend = prepared.studySource === "display";
    const bar = displayLegend || !sourceBar ? displayBar : sourceBar;
    const previous = displayLegend || !sourceBar
      ? (prepared.bars[displayIndex - 1] ?? bar)
      : (this.store.at(sourceIndex - 1) ?? bar);
    const legendIndex = displayLegend || !sourceBar ? displayIndex : sourceIndex;
    const total = displayLegend || !sourceBar ? prepared.bars.length : this.store.length;
    const change = bar.c - previous.c;
    const changePct = previous.c ? (change / previous.c) * 100 : 0;
    const option = chartTypeOption(this.chartType);
    const chartValue = displayBar.c;
    const chartValueLabel =
      chartValue != null && option.axisFormat === "percent"
        ? formatPercent(chartValue, 2)
        : null;
    const studyIndex = prepared.studyIndexAt(displayIndex);
    const genericStudies = studyLegendRows(this.studyEvaluations, this.theme, studyIndex, this.preparedSeries.bars.map((bar) => bar.t));
    const key = [
      prepared.revision,
      this.symbol,
      this.timeframe,
      this.chartType,
      legendIndex,
      displayIndex,
      sourceIndex,
      this.scaleMode,
      bar.t,
      bar.o,
      bar.h,
      bar.l,
      bar.c,
      bar.v,
      change,
      chartValue,
      genericStudies.map((study) => `${study.id}:${study.label}:${study.visible}:${study.paneId ?? ""}:${study.band}:${study.scale}:${study.inputsLabel ?? ""}:${study.warning ?? ""}:${study.color}:${study.plots.map((plot) => `${plot.id}=${plot.value}:${plot.visible}:${plot.color}`).join(",")}`).join(";"),
    ].join("|");
    if (key === this._legendKey) return;
    this._legendKey = key;
    const payload: LegendPayload = {
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      index: legendIndex,
      displayIndex,
      sourceIndex,
      total,
      bar,
      sourceBar: sourceBar ?? null,
      previousClose: previous.c,
      change,
      changePct,
      chartValue,
      ...(chartValueLabel ? { chartValueLabel } : {}),
      genericStudies,
    };
    this._legendPayload = payload;
    this.emit("legend", payload);
    const valueText =
      chartValueLabel ??
      `${bar.c.toFixed(2)} (${change >= 0 ? "+" : ""}${changePct.toFixed(2)}%)`;
    this._announce(
      `${this.symbol} ${this.timeframe} ${option.label}, ${valueText}. Open ${bar.o.toFixed(2)}, high ${bar.h.toFixed(2)}, low ${bar.l.toFixed(2)}, close ${bar.c.toFixed(2)}.`,
    );
  }

  private _currentViewportKey(): string {
    const viewport = this.getViewport();
    return [
      viewport.firstBar.toFixed(4),
      viewport.barSpacing.toFixed(4),
      viewport.rightOffset.toFixed(3),
    ].join("|");
  }

  private _emitViewportIfChanged(): void {
    if (!this.layout || !this._seriesLength()) return;
    const key = this._currentViewportKey();
    if (key === this._viewportKey) return;
    this._viewportKey = key;
    const fromIndex = clamp(
      Math.floor(this.timeScale.firstBar),
      -this.timeScale.limitLeft,
      this._seriesLength() - 1 + this.timeScale.limitRight,
    );
    const toIndex = clamp(
      Math.ceil(this.timeScale.firstBar + this.timeScale.visibleCount),
      -this.timeScale.limitLeft,
      this._seriesLength() - 1 + this.timeScale.limitRight,
    );
    this.emit("viewport", {
      ...this.getViewport(),
      symbol: this.symbol,
      timeframe: this.timeframe,
      fromTime: this.getTimeAt(fromIndex),
      toTime: this.getTimeAt(toIndex),
    });
  }

  private _emitCrosshairIfChanged(): void {
    let payload: CrosshairPayload | null = null;
    if (this.layout && this.hover) {
      const time = this.getTimeAt(this.hover.index);
      if (Number.isFinite(time)) {
        const mainHeight = Math.max(1, this.layout.main.height);
        payload = {
          index: this.hover.index,
          time,
          price: this.priceScale.fromY(this.hover.y),
          x: this.hover.x,
          y: this.hover.y,
          yRatio: clamp((this.hover.y - this.layout.main.top) / mainHeight, 0, 1),
        };
      }
    }
    const key = payload
      ? `${payload.index}|${payload.time}|${payload.y.toFixed(1)}|${payload.price.toFixed(4)}`
      : "";
    if (key === this._crosshairKey) return;
    this._crosshairKey = key;
    this.emit("crosshair", payload);
  }

  private _emitStatus(): void {
    const now = performance.now();
    if (now - this._lastStatusAt < 120) return;
    this._lastStatusAt = now;
    const payload: StatusPayload = {
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      bars: this.store.length,
      frameMs: this.stats.frameMs,
      scaleMode: this.scaleMode,
      loading: this._loading,
      replay: this.replay?.snapshot() ?? null,
    };
    this.emit("status", payload);
  }

  private _emitHistory(): void {
    this.emit("history", {
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
    });
  }

  private _updateCursor(): void {
    const phase = this._gesturePhase();
    const hoverAxis =
      phase === "idle" || phase === "pressed" ? this._axisUnderPointer(this.pointer) : null;
    const axis = this._axis.active ? this._axis.kind : hoverAxis;
    const input: CursorInput = {
      phase,
      surface: this._cursorSurface(axis),
      axis,
      overSelectableSource: this._hoveredDrawingId !== null,
      overHandle: this.hoveredHandle !== null,
      alertTrash: this.pointer !== null && this._alertTrashAt(this.pointer) !== null,
      toolIsCursor: this.tool === "cursor",
      tracking: false,
      overSplitter: this.pointer !== null && this._splitterAt(this.pointer) !== null,
    };
    const token: CursorToken = resolveCursor(input);
    this.layers.overlayCanvas.style.cursor = token;
  }

  private _gesturePhase(): GesturePhase {
    if (this._pinch) return "pinch";
    if (this._splitter.active) return "splitter";
    if (this._axis.active) return "axis";
    if (this.panning?.moved) return "panning";
    if (this._handleDrag) return "source";
    if (this._pointer.phase === "pressed") return "pressed";
    return "idle";
  }

  private _cursorSurface(axis: "price" | "time" | null): GestureSurface {
    if (axis === "price") return "priceAxis";
    if (axis === "time") return "timeAxis";
    return "plot";
  }

  private _axisUnderPointer(point: ChartPoint | null): "price" | "time" | null {
    if (!point) return null;
    if (this._scaleAt(point)) return "price";
    if (this._inTimeAxis(point)) return "time";
    return null;
  }

  /** Resolve selected-anchor-first hover state and refresh the cursor. */
  private _updateHover(point: ChartPoint | null): void {
    const nextHandle =
      point && this.tool === "cursor" ? this._selectedHandleAt(point) : null;
    const hoverChanged =
      this.hoveredHandle?.drawingId !== nextHandle?.drawing.id ||
      this.hoveredHandle?.index !== nextHandle?.index;
    this.hoveredHandle = nextHandle
      ? { drawingId: nextHandle.drawing.id, index: nextHandle.index }
      : null;
    if (hoverChanged) this.invalidateEvent({ type: "drawing", change: "selection" });

    let drawingId: string | null = null;
    if (!nextHandle && point && this.tool === "cursor" && this._insidePlot(point)) {
      drawingId = this._drawingAt(point)?.id ?? null;
    }
    const bodyChanged = drawingId !== this._hoveredDrawingId;
    this._hoveredDrawingId = drawingId;
    this._updateStudyTooltip(point);
    if (hoverChanged || bodyChanged) this._updateCursor();
  }

  private _updateStudyTooltip(point: ChartPoint | null): void {
    const tooltip = this._studyTooltip;
    if (!tooltip) return;
    const hasModelTooltip = [...this._studyOutputs.values()].some((output) =>
      output.drawings.some((drawing) =>
        drawing.family === "label"
          ? !!drawing.tooltip
          : drawing.family === "table" && drawing.cells.some((row) => row.some((cell) => !!cell?.tooltip)),
      ),
    );
    const hasTooltip = hasModelTooltip;
    if (!point || !hasTooltip || !this._insidePlot(point)) {
      tooltip.hidden = true;
      return;
    }
    const modelHit = this._studyOutputElementAt(point);
    let text: string | null = null;
    if (modelHit) {
      const element = modelHit.element;
      if ("family" in element && element.family === "label" && element.tooltip) {
        text = element.tooltip;
      } else if ("family" in element && element.family === "table") {
        const tooltips = element.cells.flatMap((row) => row.flatMap((cell) => cell?.tooltip ? [cell.tooltip as string] : []));
        text = tooltips.length ? tooltips.join("\n") : null;
      }
    }
    if (!text) {
      tooltip.hidden = true;
      return;
    }
    const rect = this.host.getBoundingClientRect();
    const approxWidth = Math.min(320, Math.max(80, text.length * 6.2));
    const left = point.x + 14 + approxWidth > rect.width
      ? rect.left + point.x - approxWidth - 12
      : rect.left + point.x + 14;
    tooltip.textContent = text;
    tooltip.style.background = this.theme.chip;
    tooltip.style.color = this.theme.chipText;
    tooltip.style.borderColor = this.theme.separator;
    tooltip.style.left = `${Math.max(4, left)}px`;
    tooltip.style.top = `${Math.max(4, rect.top + point.y + 14)}px`;
    tooltip.hidden = false;
  }

  private _clearDrawingHover(): void {
    const changed = this.hoveredHandle !== null || this._hoveredDrawingId !== null;
    this.hoveredHandle = null;
    this._hoveredDrawingId = null;
    if (!changed) return;
    this._updateCursor();
    this.invalidateEvent({ type: "drawing", change: "selection" });
  }

  private _point(event: { clientX: number; clientY: number }): ChartPoint {
    const rect = this._hostRect ?? this.host.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private _insidePlot(point: ChartPoint): boolean {
    if (!this.layout) return false;
    const plotLeft = this.layout.plotLeft ?? 0;
    if (point.x < plotLeft || point.x > this.layout.plotRight) return false;
    if (point.y < this.layout.top || point.y > this.layout.plotBottom) return false;
    return (this.layout.panes ?? []).some((pane) => pane.visible && point.y >= pane.top && point.y <= pane.bottom);
  }

  private _insideMain(point: ChartPoint): boolean {
    if (!this.layout || this.layout.main.height <= 0) return false;
    const plotLeft = this.layout.plotLeft ?? 0;
    return point.x >= plotLeft && point.x <= this.layout.plotRight && point.y >= this.layout.main.top && point.y <= this.layout.main.bottom;
  }

  private _paneAt(point: ChartPoint): PaneLayoutRect | null {
    if (!this.layout) return null;
    return (this.layout.panes ?? []).find(
      (pane) => pane.visible && point.y >= pane.top && point.y <= pane.bottom,
    ) ?? null;
  }

  private _scaleAt(point: ChartPoint): { paneId: string; scaleId: string; scale: PriceScale; side: PaneScaleSide } | null {
    if (!this.layout) return null;
    const plotLeft = this.layout.plotLeft ?? 0;
    const plotRight = this.layout.plotRight;
    const side: PaneScaleSide | null =
      point.x < plotLeft && plotLeft > 0 ? "left" : point.x > plotRight && point.x <= this.layout.width ? "right" : null;
    if (!side) return null;
    const pane = (this.layout.panes ?? []).find(
      (item) => item.visible && point.y >= item.top && point.y <= item.bottom,
    );
    if (!pane) return null;
    const scaleRect = pane.scales.find(
      (scale) =>
        scale.side === side &&
        scale.axisVisible !== false &&
        point.x >= scale.axisX &&
        point.x <= scale.axisX + scale.axisWidth,
    );
    if (!scaleRect) return null;
    const scale = this.paneScales.get(scaleRect.id) ?? (pane.main && side === "right" ? this.priceScale : null);
    if (!scale) return null;
    return { paneId: pane.id, scaleId: scaleRect.id, scale, side };
  }

  private _persistPaneScale(scale: PriceScale, paneId?: string, scaleId?: string): void {
    const raw = this._rawRange(scale);
    if (!raw) return;
    const mainPane = this.paneLayout.panes.find((pane) => pane.main);
    const mainScale = this._mainScaleState();
    const targetPaneId = paneId ?? mainPane?.id;
    const targetScaleId = scaleId ?? mainScale?.id;
    if (!targetPaneId || !targetScaleId) return;
    this.paneLayout = setPaneScaleRange(this.paneLayout, targetPaneId, targetScaleId, raw.min, raw.max);
    this._emitPaneLayoutPayload(false);
    this._persistStateSoon();
  }

  private _rawDataPointAt(point: ChartPoint): DataPoint | null {
    const length = this._seriesLength();
    if (!length) return null;
    const index = clamp(
      Math.round(this.timeScale.indexForX(point.x)),
      -this.timeScale.limitLeft,
      length - 1 + this.timeScale.limitRight,
    );
    const time = this.getTimeAt(index);
    if (!Number.isFinite(time)) return null;
    return { index, t: time, price: this.priceScale.fromY(point.y) };
  }

  private _dataPointAt(point: ChartPoint): DataPoint | null {
    const length = this._seriesLength();
    if (!length) return null;
    const index = clamp(
      Math.round(this.timeScale.indexForX(point.x)),
      -this.timeScale.limitLeft,
      length - 1 + this.timeScale.limitRight,
    );
    const time = this.getTimeAt(index);
    if (!Number.isFinite(time)) return null;
    let price = this.priceScale.fromY(point.y);
    // Light magnet only applies to real bars; projected margins have no OHLC.
    const bar = index >= 0 && index < length ? this.preparedSeries.bars[index] : null;
    if (bar) {
      const candidates = [bar.o, bar.h, bar.l, bar.c];
      let best: number | null = null;
      let bestDistance = 7;
      for (const value of candidates) {
        const distance = Math.abs(this.priceScale.toY(value) - point.y);
        if (distance < bestDistance) { bestDistance = distance; best = value; }
      }
      if (best != null) price = best;
    }
    return { index, t: time, price };
  }

  private _beginViewportTransaction(
    paneId?: string,
    scaleId?: string,
    options: HistoryRunOptions = {},
  ): boolean {
    return this._viewportTransactions.begin(
      "viewport",
      { time: true, ...(paneId && scaleId ? { paneId, scaleId } : {}) },
      options,
    );
  }

  private _commitViewportTransaction(): boolean {
    return this._viewportTransactions.commit();
  }

  private _abortViewportTransaction(): boolean {
    return this._viewportTransactions.abort();
  }

  private _captureScaleSnapshot(paneId: string, scaleId: string): PriceScaleSnapshot | null {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    const state = pane?.scales.find((item) => item.id === scaleId);
    if (!state) return null;
    const live = this._scaleById(scaleId);
    const autoScale = state.manualRange == null;
    const min = autoScale && live ? live.unproject(live.min) : (state.manualRange?.min ?? 0);
    const max = autoScale && live ? live.unproject(live.max) : (state.manualRange?.max ?? 0);
    return { paneId, scaleId, autoScale, min, max };
  }

  private _restoreScaleSnapshot(snapshot: PriceScaleSnapshot): void {
    this.paneLayout = setPaneScaleRange(
      this.paneLayout,
      snapshot.paneId,
      snapshot.scaleId,
      snapshot.autoScale ? null : snapshot.min,
      snapshot.autoScale ? null : snapshot.max,
    );
    const live = this._scaleById(snapshot.scaleId);
    if (live) {
      if (snapshot.autoScale) live.manual = false;
      else live.setManualRange(snapshot.min, snapshot.max);
    }
    this._emitPaneLayoutPayload(false);
  }

  private _scaleById(scaleId: string): PriceScale | null {
    const live = this.paneScales.get(scaleId);
    if (live) return live;
    return this._mainScaleState()?.id === scaleId ? this.priceScale : null;
  }

  /** Update the pane-layout range without scheduling storage persistence. */
  private _applyPaneScaleLive(scale: PriceScale, paneId: string, scaleId: string): void {
    const raw = this._rawRange(scale);
    if (!raw) return;
    this.paneLayout = setPaneScaleRange(this.paneLayout, paneId, scaleId, raw.min, raw.max);
    this._emitPaneLayoutPayload(false);
  }

  /** Zoom while holding the right edge fixed (reference platform plain wheel). */
  private _zoomAtRightEdge(factor: number): boolean {
    const length = this._seriesLength();
    if (!length || !Number.isFinite(factor) || factor <= 0) return false;
    const right = this.timeScale.firstBar + this.timeScale.visibleCount;
    const next = this.timeScale.clampBarSpacing(this.timeScale.barSpacing * factor);
    if (next === this.timeScale.barSpacing) return false;
    this.timeScale.barSpacing = next;
    this.timeScale.firstBar = right - this.timeScale.visibleCount;
    this.timeScale.clampToData(length);
    return true;
  }

  private _inTimeAxis(point: ChartPoint): boolean {
    if (!this.layout) return false;
    return (
      point.y > this.layout.plotBottom &&
      point.y <= this.layout.height &&
      point.x >= (this.layout.plotLeft ?? 0) &&
      point.x <= this.layout.plotRight
    );
  }

  private _splitterAt(point: ChartPoint): { boundaryIndex: number; y: number } | null {
    const panes = this.layout?.panes?.filter((pane) => pane.visible && !pane.collapsed) ?? [];
    if (panes.length < 2 || !this._insidePlot(point)) return null;
    for (let index = 1; index < panes.length; index += 1) {
      const previous = panes[index - 1];
      const current = panes[index];
      if (!previous || !current) continue;
      if (Math.abs(point.y - current.top) > 4) continue;
      const previousIndex = this.paneLayout.panes.findIndex((pane) => pane.id === previous.id);
      const currentIndex = this.paneLayout.panes.findIndex((pane) => pane.id === current.id);
      if (previousIndex >= 0 && currentIndex === previousIndex + 1) {
        return { boundaryIndex: previousIndex, y: current.top };
      }
    }
    return null;
  }

  private _commitSplitter(before: PaneLayoutState): void {
    const after = this.paneLayout;
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    this.history.run({
      label: "resize pane",
      do: () => {
        this.paneLayout = after;
        this._relayout();
        this._invalidate("full");
        this._persistStateSoon();
      },
      undo: () => {
        this.paneLayout = before;
        this._relayout();
        this._invalidate("full");
        this._persistStateSoon();
      },
    });
  }

  private _beginPinch(): void {
    const points = [...this._touchPointers.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second || this._pinch) return;
    this._pointer.cancel();
    this._axis.cancel();
    this.panning = null;
    this._handleDrag = null;
    this._splitter.cancel();
    this._splitterBefore = null;
    this._clearDrawingHover();
    if (this._viewportTransactions.isActive) this._abortViewportTransaction();
    if (!this._beginViewportTransaction()) return;
    const distance = Math.hypot(second.x - first.x, second.y - first.y);
    this._pinch = { startDistance: Math.max(1, distance), lastScale: 1 };
    this._updateCursor();
  }

  private _updatePinch(): void {
    if (!this._pinch || !this.layout) return;
    const points = [...this._touchPointers.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second) return;
    const distance = Math.hypot(second.x - first.x, second.y - first.y);
    const scale = pinchScale(distance, this._pinch.startDistance);
    if (!Number.isFinite(scale) || scale <= 0) return;
    const factor = scale / this._pinch.lastScale;
    if (factor > 0 && factor !== 1) {
      const midpoint = pinchMidpoint(first, second);
      this.timeScale.zoomAt(factor, clamp(midpoint.x, 0, this.layout.plotRight), this._seriesLength());
      this.timeScale.clampToData(this._seriesLength());
    }
    this._pinch.lastScale = scale;
    this.invalidateEvent({ type: "viewport" });
  }

  private _endPinch(continuePinch: boolean): void {
    if (!this._pinch) return;
    this._pinch = null;
    if (continuePinch) return;
    this._touchPointers.clear();
    if (this._commitViewportTransaction()) this._persistStateSoon();
    this.panning = null;
    this._updateCursor();
    this.invalidateEvent({ type: "viewport" });
  }

  private _handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !this.layout || !this._seriesLength()) return;
    this._hostRect = this.host.getBoundingClientRect();
    const point = this._point(event);
    if (event.pointerType === "touch") {
      this._touchPointers.set(event.pointerId, point);
      if (this._touchPointers.size >= 2) {
        this.layers.overlayCanvas.setPointerCapture?.(event.pointerId);
        this._beginPinch();
        return;
      }
    }
    const inPlot = this._insidePlot(point);
    const scaleHit = this._scaleAt(point);
    const inTimeAxis = this._inTimeAxis(point);
    if (!inPlot && !scaleHit && !inTimeAxis) return;

    this.host.focus({ preventScroll: true });
    const trashAlertId = this._alertTrashAt(point);
    if (trashAlertId) {
      event.preventDefault();
      void this.deleteAlert(trashAlertId);
      return;
    }
    if (this._drawingEdit) this.commitDrawingEdit();
    this.layers.overlayCanvas.setPointerCapture(event.pointerId);
    this.pointer = point;
    if (scaleHit || inTimeAxis) {
      this._pointer.cancel();
      this.panning = null;
      this._clearDrawingHover();
      if (scaleHit) {
        const percent =
          scaleHit.scale.mode === "percent" || scaleHit.scale.labelMode === "percent";
        const started = this._axis.begin({
          kind: "price",
          paneId: scaleHit.paneId,
          scaleId: scaleHit.scaleId,
          startY: point.y,
          min: scaleHit.scale.min,
          max: scaleHit.scale.max,
          height: scaleHit.scale.height,
          percent,
        });
        if (started) {
          this._beginViewportTransaction(scaleHit.paneId, scaleHit.scaleId);
        }
      } else {
        const started = this._axis.begin({
          kind: "time",
          startX: point.x,
          width: this.layout.plotWidth,
          startSpacing: this.timeScale.barSpacing,
          startFirstBar: this.timeScale.firstBar,
          minSpacing: this.timeScale.minBarSpacing(),
          maxSpacing: this.timeScale.maxBarSpacing(),
        });
        if (started) this._beginViewportTransaction();
      }
      this._updateCursor();
      return;
    }

    if (!inPlot) return;
    const splitter = this._splitterAt(point);
    if (splitter) {
      this._pointer.cancel();
      this.panning = null;
      this._clearDrawingHover();
      if (this._splitter.begin(splitter.boundaryIndex, point.y)) {
        this._splitterBefore = { layout: this.paneLayout, boundaryIndex: splitter.boundaryIndex };
        this.pointer = point;
        this._updateCursor();
      }
      return;
    }
    if (this.tool !== "cursor") {
      this._pointer.cancel();
      this._clearDrawingHover();
      this._continueDrawing(event, point);
      return;
    }

    const handle = this._selectedHandleAt(point);
    if (handle) {
      this._pointer.cancel();
      const raw = this._rawDataPointAt(point);
      this._handleDrag = {
        drawingId: handle.drawing.id,
        pointIndex: handle.index,
        kind: "handle",
        before: copyDrawing(handle.drawing),
        moved: false,
        startPoint: point,
        startPrice: this.priceScale.fromY(point.y),
        startTime: raw?.t ?? 0,
      };
      this.selectedId = handle.drawing.id;
      this.invalidateEvent({ type: "drawing", change: "selection" });
      return;
    }

    const hit = this._drawingAt(point);
    if (hit) {
      this._pointer.cancel();
      if (this.selectedId !== hit.id) {
        this.selectedId = hit.id;
        this.emit("selection", { hasSelection: true });
      }
      this.invalidateEvent({ type: "drawing", change: "selection" });
      if (hit.locked) return;
      const raw = this._rawDataPointAt(point);
      this._handleDrag = {
        drawingId: hit.id,
        pointIndex: -1,
        kind: "body",
        before: copyDrawing(hit),
        moved: false,
        startPoint: point,
        startPrice: this.priceScale.fromY(point.y),
        startTime: raw?.t ?? 0,
      };
      return;
    }

    // Empty plot: press-selection is a pointerdown path, but Atlas clears the
    // drawing selection on the release-click (D1) at the down point (D2).
    this._pointer.press(point);
    this.hover = null;
    this._clearDrawingHover();
    this._updateCursor();
    this.invalidateEvent({ type: "cursor" });
  }

  private _handlePointerMove(event: PointerEvent): void {
    if (!this.layout || !this._seriesLength()) return;
    const point = this._point(event);
    this.pointer = point;
    if (event.pointerType === "touch" && this._touchPointers.has(event.pointerId)) {
      this._touchPointers.set(event.pointerId, point);
    }
    if (this._pinch) {
      this._updatePinch();
      return;
    }

    if (this._splitter.active) {
      const before = this._splitterBefore;
      if (!before) {
        this._splitter.cancel();
        return;
      }
      const delta = this._splitter.move(point.y);
      if (delta !== 0) {
        this.paneLayout = resizePaneBoundary(this.paneLayout, before.boundaryIndex, delta);
        this._relayout();
        this._invalidate("full");
      }
      this._updateCursor();
      return;
    }

    if (this._axis.active) {
      const update = this._axis.move(point);
      if (update) {
        if (update.kind === "price") this._applyPriceAxisUpdate(update);
        else this._applyTimeAxisUpdate(update);
      }
      this._updateCursor();
      return;
    }

    if (this._handleDrag) {
      const drag = this._handleDrag;
      const drawing = this.drawings.find((item) => item.id === drag.drawingId);
      if (drawing && !drawing.locked) {
        if (drag.kind === "body") {
          const raw = this._rawDataPointAt(point);
          if (raw) {
            const timeDelta = raw.t - drag.startTime;
            const priceDelta = this.priceScale.fromY(point.y) - drag.startPrice;
            drawing.points = drag.before.points.map((anchor) => ({
              ...anchor,
              t: anchor.t + timeDelta,
              price: anchor.price + priceDelta,
            }));
            drag.moved = true;
            this.invalidateEvent({ type: "drawing", change: "geometry" });
          }
        } else {
          const dataPoint = this._dataPointAt(point);
          if (dataPoint) {
            drawing.points = drawing.points.map((current, index) =>
              index === drag.pointIndex
                ? { t: dataPoint.t, price: dataPoint.price }
                : current,
            );
            drag.moved = true;
            this.invalidateEvent({ type: "drawing", change: "geometry" });
          }
        }
      }
      return;
    }

    const pan = this._pointer.move(point);
    if (pan.started) {
      const anchor = pan.anchor ?? point;
      this.panning = { x: anchor.x, y: anchor.y, moved: true };
      const mainPane = this.paneLayout.panes.find((pane) => pane.main);
      const mainScale = this._mainScaleState();
      this._beginViewportTransaction(mainPane?.id, mainScale?.id);
      this.pointer = point;
      this._updateCursor();
      this.invalidateEvent({ type: "viewport" });
      return;
    }

    if (pan.panning) {
      if (pan.deltaX !== 0) {
        this.timeScale.panByPixels(pan.deltaX);
        this.timeScale.clampToData(this._seriesLength());
      }
      if (pan.deltaY !== 0) this._panPriceByPixels(pan.deltaY);
      const state = this.panning;
      if (state) {
        state.x = point.x;
        state.y = point.y;
      }
      this._updateCursor();
      this.invalidateEvent({ type: "viewport" });
      return;
    }

    if (this._pointer.active) {
      // Pressed but below the threshold: keep the crosshair live, never pan.
      this._updateHover(point);
      this._updateCursor();
      this.invalidateEvent({ type: "cursor" });
      return;
    }

    if (!this._insidePlot(point)) {
      if (this.hover) {
        this.hover = null;
        this.invalidateEvent({ type: "cursor" });
      }
      this._updateHover(null);
      this._updateCursor();
      return;
    }

    const index = clamp(
      Math.round(this.timeScale.indexForX(point.x)),
      -this.timeScale.limitLeft,
      this._seriesLength() - 1 + this.timeScale.limitRight,
    );
    this.hover = { x: point.x, y: point.y, index };
    this._updateHover(point);
    this._updateCursor();
    this.invalidateEvent({ type: "cursor" });
    if (this.pending) this.invalidateEvent({ type: "drawing", change: "geometry" });
  }

  private _handlePointerUp(event: PointerEvent): void {
    if (!this.layout) return;
    if (this.layers.overlayCanvas.hasPointerCapture?.(event.pointerId)) {
      this.layers.overlayCanvas.releasePointerCapture(event.pointerId);
    }
    const point = this._point(event);
    if (event.pointerType === "touch") {
      this._touchPointers.delete(event.pointerId);
      if (this._pinch) {
        this._endPinch(this._touchPointers.size >= 2);
        return;
      }
    }

    if (this._splitter.active) {
      const release = this._splitter.end();
      const before = this._splitterBefore;
      this._splitterBefore = null;
      if (release?.moved && before) {
        this._commitSplitter(before.layout);
      } else if (before) {
        this.paneLayout = before.layout;
        this._relayout();
        this._invalidate("full");
      }
      this._updateHover(point);
      this._updateCursor();
      return;
    }

    if (this._axis.active) {
      this._axis.cancel();
      if (this._commitViewportTransaction()) this._persistStateSoon();
      this._updateHover(point);
      this._updateCursor();
      return;
    }

    if (this._handleDrag) {
      const drag = this._handleDrag;
      this._handleDrag = null;
      this._finishHandleDrag(drag);
      this._updateHover(point);
      this._updateCursor();
      return;
    }

    const result = this._pointer.release();
    if (result.pan) {
      this.panning = null;
      if (this._commitViewportTransaction()) this._persistStateSoon();
      this._updateHover(point);
      this._updateCursor();
      this.invalidateEvent({ type: "viewport" });
      return;
    }

    if (result.click) {
      this.panning = null;
      const clickPoint = result.point ?? point;
      this._selectAt(clickPoint);
      this._updateHover(clickPoint);
      this._updateCursor();
    }
  }

  private _handlePointerCancel(event: PointerEvent): void {
    if (this.layers.overlayCanvas.hasPointerCapture?.(event.pointerId)) {
      this.layers.overlayCanvas.releasePointerCapture(event.pointerId);
    }
    if (event.pointerType === "touch") {
      this._touchPointers.delete(event.pointerId);
      if (this._pinch) {
        this._endPinch(false);
        return;
      }
    }
    this._cancelInteraction();
  }

  private _handleLostCapture(event: PointerEvent): void {
    // Cancel even an armed (pre-threshold) press; the old code returned early
    // for `panning && !moved`, which could leave a ghost gesture.
    if (
      this._axis.active ||
      this._handleDrag ||
      this._pointer.active ||
      this.panning
    ) {
      this._cancelInteraction();
    }
  }

  private _handleWindowBlur(): void {
    this._keyboard.cancelRepeat();
    this._cancelInteraction();
  }

  private _handleVisibilityChange(): void {
    if (document.visibilityState === "hidden") this._cancelInteraction();
  }


  private _cancelInteraction(): void {
    if (this._pinch) {
      this._pinch = null;
      this._touchPointers.clear();
      this._abortViewportTransaction();
    }
    if (this._splitter.active) {
      this._splitter.cancel();
      if (this._splitterBefore) {
        this.paneLayout = this._splitterBefore.layout;
        this._splitterBefore = null;
        this._relayout();
        this._invalidate("full");
      }
    }
    let drawingsChanged = false;
    if (this._handleDrag?.moved) {
      const before = this._handleDrag.before;
      const index = this.drawings.findIndex((item) => item.id === before.id);
      if (index >= 0) {
        this.drawings[index] = before;
        drawingsChanged = true;
      }
    }
    const viewportChanged = this._abortViewportTransaction();
    this._pointer.cancel();
    this._axis.cancel();
    this.panning = null;
    this._handleDrag = null;
    this.pointer = null;
    this.pending = null;
    this._clearDrawingHover();
    this._updateCursor();
    if (viewportChanged) this.invalidateEvent({ type: "layout" });
    if (drawingsChanged) this.invalidateEvent({ type: "drawing", change: "geometry" });
  }

  private _handlePointerLeave(): void {
    if (this.panning || this._axis.active || this._handleDrag) return;
    this.pointer = null;
    this.hover = null;
    this._clearDrawingHover();
    this._invalidate("overlay");
  }

  private _handleWheel(event: WheelEvent): void {
    if (!this.layout || !this._seriesLength()) return;
    this._hostRect = this.host.getBoundingClientRect();
    const point = this._point(event);
    const scaleHit = this._scaleAt(point);
    const inPlot = this._insidePlot(point);
    if (!scaleHit && !inPlot) return;
    if (!scaleHit && this._inTimeAxis(point)) return;

    const plan = this._wheel.process({
      surface: scaleHit ? "priceAxis" : "plot",
      point,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      timeStamp: event.timeStamp,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      platform: this._platform,
      axis: scaleHit
        ? {
            paneId: scaleHit.paneId,
            scaleId: scaleHit.scaleId,
            min: scaleHit.scale.min,
            max: scaleHit.scale.max,
            height: scaleHit.scale.height,
            percent:
              scaleHit.scale.mode === "percent" || scaleHit.scale.labelMode === "percent",
          }
        : null,
    });

    if (
      this.settings.interaction.wheelMode === "pan" &&
      plan.kind === "plot" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      const notches = normalizeWheelNotches(event.deltaY, event.deltaMode);
      plan.panPx += notches * WHEEL_PAN_PX_PER_NOTCH;
      plan.zoomFactor = 1;
    }

    if (plan.kind === "none") return;
    event.preventDefault();

    if (plan.kind === "price") {
      const scale = scaleHit?.scale;
      if (!scale) return;
      if (!this._beginViewportTransaction(plan.paneId, plan.scaleId, {
        mergeKey: `wheel:price:${plan.paneId}:${plan.scaleId}`,
        mergeWindow: 1000,
      })) return;
      scale.min = plan.min;
      scale.max = plan.max;
      scale.manual = true;
      this._applyPaneScaleLive(scale, plan.paneId, plan.scaleId);
      if (this._commitViewportTransaction()) this._persistStateSoon();
      this.invalidateEvent({ type: "axis", paneId: plan.paneId, scaleId: plan.scaleId });
      return;
    }

    if (!this._beginViewportTransaction(undefined, undefined, {
      mergeKey: "wheel:time",
      mergeWindow: 1000,
    })) return;
    if (plan.panPx !== 0) {
      // panPx is a right-offset increase; panByPixels takes a content delta.
      this.timeScale.panByPixels(-plan.panPx);
      this.timeScale.clampToData(this._seriesLength());
    }
    if (plan.zoomFactor !== 1) {
      if (plan.anchor.kind === "cursor") {
        this.timeScale.zoomAt(
          plan.zoomFactor,
          clamp(plan.anchor.x, 0, this.layout.plotRight),
          this._seriesLength(),
        );
      } else {
        this._zoomAtRightEdge(plan.zoomFactor);
      }
    }
    if (this._commitViewportTransaction()) this._persistStateSoon();
    this.invalidateEvent({ type: "viewport" });
  }

  private _handleDoubleClick(event: MouseEvent): void {
    const point = this._point(event);
    const insidePlot = this._insidePlot(point);
    const inTimeAxis = this._inTimeAxis(point);
    const studyHit = this.hitTestStudy(point);
    const scaleHit = this._scaleAt(point);
    if (!insidePlot && !studyHit && !scaleHit && !inTimeAxis) return;
    if (inTimeAxis && !insidePlot && !studyHit && !scaleHit) {
      this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
      this._persistStateSoon();
      this.invalidateEvent({ type: "viewport" });
      return;
    }
    if (insidePlot) {
      const drawing = this._drawingAt(point);
      if (drawing) {
        if (this.selectedId !== drawing.id) {
          this.selectedId = drawing.id;
          this._invalidate("drawings");
          this.emit("selection", { hasSelection: true });
        }
        this._updateHover(point);
        this.emit("drawingSettings", { id: drawing.id, type: drawing.type });
        return;
      }
    }
    if (this.pending?.type === "polyline") {
      this._finishPending();
      return;
    }
    if (studyHit) {
      this.emit("studySettings", {
        id: studyHit.studyId,
        type: studyHit.type,
        plotId: studyHit.plotId,
        plotType: studyHit.plotType,
        kind: studyHit.kind,
      });
      return;
    }
    if (scaleHit) {
      this.paneLayout = resetPaneScaleRange(this.paneLayout, scaleHit.paneId, scaleHit.scaleId);
      scaleHit.scale.manual = false;
      this._relayout();
      this._invalidate("full");
      this._persistStateSoon();
      return;
    }
    const pane = this._paneAt(point);
    if (pane) {
      if (event.metaKey || event.ctrlKey) this.togglePaneCollapsed(pane.id);
      else this.toggleMaximizePane(pane.id);
      return;
    }
    if (!insidePlot) return;
    this.resetView();
  }

  /** Public hit-test seam for hosts and verification harnesses. */
  private _studyOutputElementAt(point: ChartPoint): {
    output: StudyOutput;
    instance: StudyInstance;
    elementId: string;
    element: StudyOutput["series"][number]
      | StudyOutput["markers"][number]
      | StudyOutput["overlays"][number]
      | StudyOutput["drawings"][number]
      | StudyOutput["barColors"][number]
      | StudyOutput["trades"][number]
      | StudyOutput["profiles"][number];
  } | null {
    if (!this.layout) return null;
    const chartState = {
      layout: this.layout,
      theme: this.theme,
      timeScale: this.timeScale,
      visible: this.visible,
      bars: this.preparedSeries.bars,
      priceScale: this.priceScale,
      paneScales: this.paneScales,
    };
    const scope = { target: { id: "pane:main:base" }, chartState } as never;
    for (const [instanceId, entry] of [...this._studyOutputSources.entries()].reverse()) {
      const hit = entry.source.hitTest(point, scope);
      if (!hit) continue;
      const output = this._studyOutputs.get(instanceId);
      const instance = this.studyInstances.find((item) => item.id === instanceId);
      if (!output || !instance) continue;
      const element = [
        ...output.series,
        ...output.markers,
        ...output.overlays,
        ...output.drawings,
        ...output.barColors,
        ...output.trades,
        ...output.profiles,
      ].find((item) => item.id === hit.itemId);
      if (element) return { output, instance, elementId: hit.itemId ?? element.id, element };
    }
    return null;
  }

  private _studyPriceLabelAt(point: ChartPoint): StudyPriceLabel | null {
    if (!this.layout) return null;
    if (point.x < this.layout.plotRight || point.x > this.layout.width) return null;
    return this.getStudyPriceLabels().find((label) => Math.abs(point.y - label.y) <= 9) ?? null;
  }

  private _hitTestStudyOutput(point: ChartPoint): StudyPlotHit | null {
    const label = this._studyPriceLabelAt(point);
    if (label) {
      const instance = this.studyInstances.find((item) => item.id === label.studyId);
      return {
        studyId: label.studyId,
        type: instance?.type ?? "",
        plotId: label.plotId,
        plotType: "price-label",
        kind: "price-label",
      };
    }
    const hit = this._studyOutputElementAt(point);
    if (!hit) return null;
    const element = hit.element;
    const family = "family" in element ? element.family : "value";
    const render = "render" in element && typeof element.render === "string" ? element.render : family;
    return {
      studyId: hit.instance.id,
      type: hit.instance.type,
      plotId: "key" in element && element.key ? element.key : element.id,
      plotType: family === "value" ? render : family,
      kind: "plot",
    };
  }

  hitTestStudy(point: ChartPoint): StudyPlotHit | null {
    if (!this.layout) return null;
    return this._hitTestStudyOutput(point);
  }

  private _continueDrawing(event: PointerEvent, point: ChartPoint): void {
    if (this.tool === "cursor" || !this._insideMain(point)) return;
    const dataPoint = this._dataPointAt(point);
    if (!dataPoint) return;
    this._placeDrawingAnchor(dataPoint, event.detail > 1);
  }

  private _placeDrawingAnchor(dataPoint: DataPoint, doubleClick = false): void {
    if (this.tool === "cursor") return;
    const type = this.tool;
    const definition = drawingTool(type);
    if (!this.pending || this.pending.type !== type) {
      if (definition.anchors === 1) {
        this._commitDrawing(type, [dataPoint]);
      } else {
        this.pending = { type, points: [dataPoint] };
        this._invalidate("drawings");
      }
      return;
    }

    const last = this.pending.points[this.pending.points.length - 1];
    if (last && sameAnchor(last, dataPoint)) {
      // A double-click arrives as a second pointerdown; do not duplicate the anchor.
      if (definition.variable && doubleClick) this._finishPending();
      return;
    }

    const points = [...this.pending.points, dataPoint];
    if (definition.variable) {
      this.pending = { type, points };
      this._invalidate("drawings");
      return;
    }
    if (points.length >= definition.anchors) {
      this._commitDrawing(type, points);
    } else {
      this.pending = { type, points };
      this._invalidate("drawings");
    }
  }

  private _keyboardDataPoint(): DataPoint | null {
    if (!this.layout) return null;
    const index = clamp(this.hover?.index ?? this._defaultLegendIndex(), 0, this._seriesLength() - 1);
    const y = this.hover?.y ?? (this.layout.main.top + this.layout.main.bottom) / 2;
    const point = { x: this.timeScale.xForIndex(index), y };
    const dataPoint = this._dataPointAt(point);
    if (dataPoint) this.hover = { ...point, index: dataPoint.index };
    return dataPoint;
  }

  private _finishPending(): void {
    if (!this.pending) return;
    const definition = drawingTool(this.pending.type);
    if (this.pending.points.length >= definition.anchors) {
      this._commitDrawing(this.pending.type, this.pending.points);
    } else if (!definition.variable) {
      this._announce(`Add ${definition.anchors - this.pending.points.length} more anchor${definition.anchors - this.pending.points.length === 1 ? "" : "s"}, or press Escape to cancel.`);
    } else {
      this.pending = null;
      this._invalidate("drawings");
    }
  }

  private _drawingProjection(): Parameters<typeof buildDrawingGeometry>[1] | null {
    const layout = this.layout;
    if (!layout) return null;
    return {
      paneId: "main",
      pane: {
        left: layout.plotLeft ?? 0,
        top: layout.main.top,
        right: layout.plotRight,
        bottom: layout.main.bottom,
      },
      timeScale: this.timeScale,
      priceScale: this.priceScale,
      indexForTime: (time) => this.getIndexForTime(time),
      measureText: (text, style) => {
        const ctx = this.layers.layers.overlay.ctx;
        ctx.save();
        ctx.font = `${style.italic ? "italic " : ""}${style.bold ? "600 " : ""}${style.textSize}px ${FONT_STACK}`;
        const width = Math.max(44, ctx.measureText(text).width + 16);
        ctx.restore();
        return { width, height: style.textSize + 8 };
      },
    };
  }

  private _selectedHandleAt(point: ChartPoint): { drawing: Drawing; index: number } | null {
    if (!this.selectedId) return null;
    const drawing = this.drawings.find((item) => item.id === this.selectedId);
    if (!drawing || drawing.locked || drawing.hidden || !isDrawingVisibleForTimeframe(drawing, this.timeframe)) return null;
    const projection = this._drawingProjection();
    if (!projection) return null;
    const geometry = buildDrawingGeometry(drawing, projection);
    let best: { index: number; distance: number } | null = null;
    for (const handle of geometry.handles) {
      if (handle.index < 0 || handle.index >= drawing.points.length) continue;
      const distance = Math.hypot(point.x - handle.point.x, point.y - handle.point.y);
      if (distance <= handle.hitRadius + 4 && (!best || distance < best.distance)) {
        best = { index: handle.index, distance };
      }
    }
    return best ? { drawing, index: best.index } : null;
  }

  private _finishHandleDrag(drag: HandleDrag): void {
    if (!drag.moved) return;
    const drawing = this.drawings.find((item) => item.id === drag.drawingId);
    if (!drawing) return;
    const after = copyDrawing(drawing);
    const before = drag.before;
    this.history.run({
      do: () => {
        const index = this.drawings.findIndex((item) => item.id === after.id);
        if (index >= 0) this.drawings[index] = after;
        this._invalidate("drawings");
      },
      undo: () => {
        const index = this.drawings.findIndex((item) => item.id === before.id);
        if (index >= 0) this.drawings[index] = before;
        this._invalidate("drawings");
      },
    });
  }

  private _applyPriceAxisUpdate(update: {
    kind: "price";
    paneId: string;
    scaleId: string;
    min: number;
    max: number;
  }): void {
    const scale = this._scaleById(update.scaleId) ?? this.priceScale;
    scale.min = update.min;
    scale.max = update.max;
    scale.manual = true;
    this._applyPaneScaleLive(scale, update.paneId, update.scaleId);
    this.invalidateEvent({ type: "axis", paneId: update.paneId, scaleId: update.scaleId });
  }

  private _applyTimeAxisUpdate(update: {
    kind: "time";
    barSpacing: number;
    firstBar: number;
  }): void {
    this.timeScale.barSpacing = this.timeScale.clampBarSpacing(update.barSpacing);
    this.timeScale.firstBar = update.firstBar;
    this.timeScale.clampToData(this._seriesLength());
    this.invalidateEvent({ type: "viewport" });
  }

  private _panPriceByPixels(dy: number): void {
    if (!this.layout || !this._seriesLength()) return;
    const range = this.priceScale.max - this.priceScale.min;
    if (!Number.isFinite(range) || range <= 0) return;
    const delta = (dy / Math.max(1, this.layout.main.height)) * range;
    this.priceScale.min += delta;
    this.priceScale.max += delta;
    this.priceScale.manual = true;
    const mainPane = this.paneLayout.panes.find((pane) => pane.main);
    const mainScale = this._mainScaleState();
    if (mainPane && mainScale) {
      this._applyPaneScaleLive(this.priceScale, mainPane.id, mainScale.id);
    }
  }

  private _keyboardHost(): KeyboardHost {
    return {
      usable: () => !this.destroyed && Boolean(this.layout) && this._seriesLength() > 0,
      activeElementAllowed: () => this._activeElementAllowed(),
      panBars: (bars) => this.panByBars(bars),
      zoom: (direction) => this.zoom(direction > 0 ? 1.18 : 1 / 1.18),
      moveCrosshair: (dx, dy) => this._moveKeyboardCrosshair(dx, dy),
      cancel: () => this._keyboardCancel(),
      activateTool: (toolId) => this._activateKeyboardTool(toolId),
      undo: () => this.undo(),
      redo: () => this.redo(),
      deleteSelection: () => {
        if (this.selectedId) this.deleteSelected();
      },
      placeAnchor: () => this._keyboardPlaceAnchor(),
      announce: () => this._keyboardAnnounce(),
      resetView: () => this.resetView(),
      fitContent: () => this.fitContent(),
    };
  }

  /**
   * Keep the chart host focusable, but do not steal shortcuts from inputs or
   * other host controls. A missing activeElement (embedded/headless hosts)
   * behaves like the document body.
   */
  private _activeElementAllowed(): boolean {
    if (typeof document === "undefined") return true;
    const active = document.activeElement;
    if (!active || active === document.body) return true;
    if (typeof this.host.contains !== "function") return true;
    return this.host.contains(active);
  }

  private _handleKeyDown(event: KeyboardEvent): void {
    if (this._keyboard.handleKeyDown(event as unknown as KeyboardInput)) return;
    // The controller suppresses OS key-repeat and owns the repeat cadence.
    // Prevent the browser's default scroll for the keys it repeats.
    if (
      event.repeat &&
      ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "_"].includes(event.key)
    ) {
      event.preventDefault();
    }
  }

  private _handleKeyUp(event: KeyboardEvent): void {
    this._keyboard.handleKeyUp(event as unknown as KeyboardInput);
  }

  private _moveKeyboardCrosshair(dx: number, dy: number): void {
    if (!this.layout) return;
    const current = this.hover;
    const fallbackIndex = this._defaultLegendIndex();
    let index = current?.index ?? fallbackIndex;
    let y = current?.y ?? (this.layout.main.top + this.layout.main.bottom) / 2;
    index += dx;
    y += dy;
    index = clamp(index, 0, this._seriesLength() - 1);
    y = clamp(y, this.layout.main.top, this.layout.main.bottom);
    this.hover = { x: this.timeScale.xForIndex(index), y, index };
    this._updateLegend(index);
    this._invalidate("overlay");
  }

  private _keyboardCancel(): void {
    if (this.pending) {
      this.pending = null;
      this._invalidate("drawings");
    } else if (this.tool !== "cursor") {
      this.setTool("cursor");
    } else if (this.selectedId) {
      this.selectedId = null;
      this._invalidate("drawings");
      this.emit("selection", { hasSelection: false });
    } else if (this.maximizedPaneId) {
      this.maximizedPaneId = null;
      this._relayout();
      this._invalidate("full");
    }
  }

  private _activateKeyboardTool(toolId: string): void {
    if (toolId === "cursor" || TOOLS.has(toolId as ChartTool)) this.setTool(toolId as ChartTool);
  }

  private _keyboardPlaceAnchor(): void {
    if (this.tool === "cursor") return;
    const anchor = this._keyboardDataPoint();
    if (anchor) this._placeDrawingAnchor(anchor);
  }

  private _keyboardAnnounce(): void {
    if (this.pending) {
      this._finishPending();
      return;
    }
    if (this.hover) {
      this._legendKey = "";
      this._updateLegend(this.hover.index);
    }
  }

  private _measureDrawingText(drawing: Drawing): number | undefined {
    if (drawing.type !== "text" && drawing.type !== "callout") return undefined;
    const style = effectiveDrawingStyle(drawing);
    const ctx = this.layers.layers.overlay.ctx;
    ctx.save();
    ctx.font = `${style.italic ? "italic " : ""}${style.bold ? "700" : "500"} ${style.textSize}px ${FONT_STACK}`;
    const width = Math.max(44, ctx.measureText(drawing.text ?? "Text").width + 16);
    ctx.restore();
    return width;
  }

  private _drawingAt(point: ChartPoint, _tolerance = 6): Drawing | null {
    const projection = this._drawingProjection();
    if (!projection) return null;
    const sources = createDrawingSources(this.drawings);
    for (let index = sources.length - 1; index >= 0; index -= 1) {
      const source = sources[index];
      if (!source) continue;
      const drawing = source.drawing;
      if (drawing.hidden || !isDrawingVisibleForTimeframe(drawing, this.timeframe)) continue;
      if (
        source.hitTest(projection, point, {
          lineWidth: effectiveDrawingStyle(drawing).width,
        })
      ) {
        return drawing;
      }
    }
    return null;
  }

  private _selectAt(point: ChartPoint): void {
    if (!this.layout) return;
    const hit = this._drawingAt(point);
    if (hit) {
      this.selectedId = hit.id;
      this.invalidateEvent({ type: "drawing", change: "selection" });
      this.emit("selection", { hasSelection: true });
      return;
    }
    if (this.selectedId) {
      this.selectedId = null;
      this._clearDrawingHover();
      this.invalidateEvent({ type: "drawing", change: "selection" });
    }
    this.emit("selection", { hasSelection: false });
  }

  private _commitDrawing(type: DrawingType, points: readonly DrawingAnchor[]): void {
    const definition = drawingTool(type);
    let text: string | undefined;
    if (definition.requiresText) {
      const requested = this.options.onTextRequest?.(type);
      const value = requested === undefined ? (type === "text" ? "Text" : "Note") : requested;
      if (value === null || !value.trim()) {
        this.pending = null;
        this._invalidate("drawings");
        this.setTool("cursor");
        return;
      }
      text = value.trim();
    }
    const drawing = createDrawing(type, points, text ? { text } : {});
    this.pending = null;
    this.history.run({
      do: () => {
        this.drawings.push(drawing);
        this.selectedId = drawing.id;
        this._invalidate("drawings");
      },
      undo: () => {
        this.drawings = this.drawings.filter((item) => item.id !== drawing.id);
        if (this.selectedId === drawing.id) this.selectedId = null;
        this._invalidate("drawings");
      },
    });
    this.setTool("cursor");
    this.emit("selection", { hasSelection: true });
  }

  /** Read-only snapshot of the loaded source bars. */
  getBars(): readonly Bar[] {
    return this.store.bars.map((bar) => ({ ...bar }));
  }

  /** Read-only snapshot of the current symbol/timeframe drawings. */
  getDrawings(): readonly Drawing[] {
    return this.drawings.map((drawing) => copyDrawing(drawing));
  }

  /** Read-only snapshot of study instances. */
  getStudies(): readonly StudyInstance[] {
    return this.studyInstances.map((instance) => ({
      ...instance,
      inputs: { ...instance.inputs },
      ...(instance.plots
        ? { plots: Object.fromEntries(Object.entries(instance.plots).map(([id, plot]) => [id, { ...plot }])) }
        : {}),
    }));
  }

  getPaneLayout(): PaneLayoutState {
    return {
      version: 2,
      panes: this.paneLayout.panes.map((pane) => ({
        ...pane,
        studyIds: [...pane.studyIds],
        scales: pane.scales.map((scale) => ({
          ...scale,
          margins: { ...scale.margins },
          manualRange: scale.manualRange ? { ...scale.manualRange } : null,
        })),
        overlayScales: Object.fromEntries(
          Object.entries(pane.overlayScales ?? {}).map(([key, scale]) => [key, {
            ...scale,
            margins: { ...scale.margins },
            manualRange: scale.manualRange ? { ...scale.manualRange } : null,
          }]),
        ),
      })),
    };
  }

  setPaneLayout(layout: PaneLayoutState): void {
    this.paneLayout = layout;
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
  }

  moveStudyToPane(studyId: string, paneId: string): boolean {
    const study = this.studyInstances.find((instance) => instance.id === studyId);
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    if (!study || !pane) return false;
    study.paneId = paneId;
    study.pane = pane.main ? "main" : "separate";
    this.paneLayout = moveStudyToPane(this.paneLayout, studyId, paneId);
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  moveStudyToNewPane(studyId: string, position: "above" | "below", referencePaneId?: string): boolean {
    const study = this.studyInstances.find((instance) => instance.id === studyId);
    if (!study) return false;
    const reference = referencePaneId ?? study.paneId ?? MAIN_PANE_ID;
    const moved = moveStudyRelative(this.paneLayout, studyId, reference, position);
    study.paneId = moved.paneId;
    study.pane = "separate";
    this.paneLayout = moved.layout;
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  moveStudyToAdjacentPane(studyId: string, direction: "above" | "below"): boolean {
    const study = this.studyInstances.find((instance) => instance.id === studyId);
    if (!study?.paneId) return false;
    const index = this.paneLayout.panes.findIndex((pane) => pane.id === study.paneId);
    if (index < 0) return false;
    const target = this.paneLayout.panes[direction === "above" ? index - 1 : index + 1];
    if (!target) return false;
    return this.moveStudyToPane(studyId, target.id);
  }

  pinStudyScale(studyId: string, scaleId: string | null): boolean {
    const study = this.studyInstances.find((instance) => instance.id === studyId);
    if (!study?.paneId) return false;
    if (scaleId === null) {
      study.scaleId = null;
      study.noScale = true;
      this._syncPaneLayout();
      this._syncCompareLease();
      this._evaluateStudies(true);
      this._relayout();
      this._invalidate("full");
      this._persistStateSoon();
      return true;
    }
    const pane = this.paneLayout.panes.find((item) => item.id === study.paneId);
    const scale = pane?.scales.find((item) => item.id === scaleId);
    if (!pane || !scale) return false;
    const requestedMode = study.scale ?? "price";
    if (!scaleModeCompatible(scale, requestedMode)) return false;
    study.scaleId = scaleId;
    study.scale = requestedMode;
    study.noScale = false;
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  /** Create a pane scale that can host compare or other external sources. */
  createPaneScale(
    paneId: string,
    side: PaneScaleSide,
    mode: "price" | "percent" | "bounded" | "volume",
  ): string | null {
    if (!this.paneLayout.panes.some((pane) => pane.id === paneId)) return null;
    const created = addPaneScale(this.paneLayout, paneId, side, mode);
    if (!created.scaleId) return null;
    this.paneLayout = created.layout;
    this._syncPaneLayout();
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return created.scaleId;
  }

  createStudyScale(studyId: string, side: PaneScaleSide, mode: "price" | "percent" | "bounded" | "volume"): boolean {
    const study = this.studyInstances.find((instance) => instance.id === studyId);
    if (!study?.paneId) return false;
    const created = addPaneScale(this.paneLayout, study.paneId, side, mode);
    if (!created.scaleId) return false;
    this.paneLayout = created.layout;
    study.scaleId = created.scaleId;
    study.scale = mode;
    study.noScale = false;
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  reorderPane(paneId: string, direction: "up" | "down"): boolean {
    const next = reorderPane(this.paneLayout, paneId, direction);
    if (next === this.paneLayout) return false;
    this.paneLayout = next;
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  togglePaneCollapsed(paneId: string): boolean {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    if (!pane) return false;
    this.paneLayout = setPaneCollapsed(this.paneLayout, paneId, !pane.collapsed);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  toggleMaximizePane(paneId: string): boolean {
    const pane = this.paneLayout.panes.find((item) => item.id === paneId);
    if (!pane) return false;
    this.maximizedPaneId = this.maximizedPaneId === paneId ? null : paneId;
    this._relayout();
    this._invalidate("full");
    return true;
  }

  deletePane(paneId: string): boolean {
    const removed = deletePane(this.paneLayout, paneId);
    if (!removed.removedStudyIds.length && removed.layout === this.paneLayout) return false;
    const removedIds = new Set(removed.removedStudyIds);
    this.paneLayout = removed.layout;
    for (const id of removedIds) {
      this._indicatorRegistry.remove(id);
    }
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  resizePaneBoundary(boundaryIndex: number, delta: number): boolean {
    const next = resizePaneBoundary(this.paneLayout, boundaryIndex, delta);
    if (next === this.paneLayout) return false;
    this.paneLayout = next;
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return true;
  }

  setPaneScroll(offset: number): void {
    if (!this.layout) return;
    const extent = this.layout.scrollExtent ?? 0;
    this.paneScrollTop = clamp(offset, 0, extent);
    this._relayout();
    this._invalidate("full");
  }

  getViewport(): ViewportSnapshot {
    const visible = this._visibleBounds();
    return {
      from: visible.from,
      to: visible.to,
      barSpacing: this.timeScale.barSpacing,
      firstBar: this.timeScale.firstBar,
      // Positive means empty bars after the last data bar; negative means the
      // viewport has been panned into older history.
      rightOffset: this.timeScale.firstBar + this.timeScale.visibleCount - this._seriesLength(),
    };
  }

  /** Calendar-aware time ticks currently used by the grid and axis. */
  getTimeTicks(): TimeTick[] {
    if (!this.layout) return [];
    return timeTicks(this.timeScale, this._timelineVisibleBounds(), 96, {
      bars: this.preparedSeries.bars,
      timeframe: this.timeframe,
      session: symbolSession(this.symbol),
      timeAt: (index) => this.getTimeAt(index),
    });
  }

  setViewport(patch: Partial<ViewportSnapshot>, silent = false): void {
    if (!this.layout || !this._seriesLength()) return;
    if (patch.barSpacing != null && Number.isFinite(patch.barSpacing)) {
      this.timeScale.barSpacing = this.timeScale.clampBarSpacing(patch.barSpacing);
    }
    if (patch.firstBar != null && Number.isFinite(patch.firstBar)) {
      this.timeScale.firstBar = patch.firstBar;
    } else if (patch.rightOffset != null && Number.isFinite(patch.rightOffset)) {
      this.timeScale.firstBar = this._seriesLength() - this.timeScale.visibleCount + patch.rightOffset;
    }
    this.timeScale.clampToData(this._seriesLength());
    this._invalidate("full");
    if (silent) this._viewportKey = this._currentViewportKey();
  }

  /**
   * Position the crosshair programmatically. Used by workspace crosshair sync;
   * it never emits `crosshair`, so a synced target cannot feed back.
   */
  setCrosshairAt(index: number, y?: number): void {
    if (!this.layout || !this._seriesLength()) return;
    const length = this._seriesLength();
    const displayIndex = clamp(
      Math.trunc(index),
      -this.timeScale.limitLeft,
      length - 1 + this.timeScale.limitRight,
    );
    const pixelX = clamp(this.timeScale.xForIndex(displayIndex), 0, this.layout.plotRight);
    const pixelY = clamp(
      y ?? (this.layout.main.top + this.layout.main.bottom) / 2,
      this.layout.main.top,
      this.layout.main.bottom,
    );
    this.hover = { x: pixelX, y: pixelY, index: displayIndex };
    this._legendKey = "";
    this._updateLegend(displayIndex);
    this._invalidate("overlay");
  }

  clearCrosshair(): void {
    if (!this.hover) return;
    this.hover = null;
    this._invalidate("overlay");
  }

  /**
   * Force a legend payload for a newly mounted shell legend. A synchronous
   * resize paint can emit the first legend before the shell DOM exists.
   */
  refreshLegend(): void {
    if (!this._seriesLength()) return;
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
  }

  scrollToRealtime(): void {
    this.resetView();
  }

  zoomIn(): void {
    this.zoom(1.18);
  }

  zoomOut(): void {
    this.zoom(1 / 1.18);
  }

  appendBar(bar: Bar): void {
    this.pushBar(bar);
  }

  updateBar(bar: Bar): void {
    this.pushBar(bar);
  }

  selectDrawing(id: string | null): void {
    const next = id && this.drawings.some((drawing) => drawing.id === id) ? id : null;
    if (next === this.selectedId) return;
    if (this._drawingEdit) this.commitDrawingEdit();
    this.selectedId = next;
    this._clearDrawingHover();
    this._invalidate("drawings");
    this.emit("selection", { hasSelection: next !== null });
  }

  addDrawing(drawing: Drawing): string {
    const existing = this.drawings.find((item) => item.id === drawing.id);
    if (existing) {
      this.selectDrawing(existing.id);
      return existing.id;
    }
    const copy = copyDrawing(drawing);
    this.history.run({
      do: () => {
        this.drawings.push(copy);
        this.selectedId = copy.id;
        this._invalidate("drawings");
      },
      undo: () => {
        this.drawings = this.drawings.filter((item) => item.id !== copy.id);
        if (this.selectedId === copy.id) this.selectedId = null;
        this._invalidate("drawings");
      },
    });
    this.emit("selection", { hasSelection: true });
    return copy.id;
  }

  /** Start a coalesced edit session; repeated previews commit as one command. */
  beginDrawingEdit(id: string): boolean {
    const drawing = this.drawings.find((item) => item.id === id);
    if (!drawing || drawing.locked) return false;
    if (this._drawingEdit?.id === id) return true;
    if (this._drawingEdit) this.commitDrawingEdit();
    this._drawingEdit = { id, session: new DrawingEditSession(drawing) };
    return true;
  }

  /** Apply a live preview without adding a history entry. */
  previewDrawing(id: string, patch: DrawingPatch): boolean {
    const drawing = this.drawings.find((item) => item.id === id);
    if (!drawing || drawing.locked) return false;
    if (!this._drawingEdit || this._drawingEdit.id !== id) {
      if (!this.beginDrawingEdit(id)) return false;
    }
    const next = this._drawingEdit?.session.apply(patch);
    if (!next) return false;
    const index = this.drawings.findIndex((item) => item.id === id);
    if (index >= 0) this.drawings[index] = next;
    this._invalidate("drawings");
    return true;
  }

  /** Commit the active preview as exactly one undoable command. */
  commitDrawingEdit(): boolean {
    const edit = this._drawingEdit;
    this._drawingEdit = null;
    if (!edit) return false;
    const change = edit.session.commit();
    if (!change) return false;
    const { before, after } = change;
    this.history.run({
      do: () => {
        const index = this.drawings.findIndex((item) => item.id === after.id);
        if (index >= 0) this.drawings[index] = copyDrawing(after);
        this._invalidate("drawings");
      },
      undo: () => {
        const index = this.drawings.findIndex((item) => item.id === before.id);
        if (index >= 0) this.drawings[index] = copyDrawing(before);
        this._invalidate("drawings");
      },
    });
    return true;
  }

  /** Discard an active preview and restore the drawing. */
  cancelDrawingEdit(): boolean {
    const edit = this._drawingEdit;
    this._drawingEdit = null;
    if (!edit) return false;
    const restored = edit.session.cancel();
    const index = this.drawings.findIndex((item) => item.id === restored.id);
    if (index >= 0) this.drawings[index] = restored;
    this._invalidate("drawings");
    return true;
  }

  /** Screen-space bounds of the selected drawing anchors, in chart coordinates. */
  getSelectionBounds(): { left: number; right: number; top: number; bottom: number } | null {
    const drawing = this.drawings.find((item) => item.id === this.selectedId);
    if (!drawing || !isDrawingVisibleForTimeframe(drawing, this.timeframe)) return null;
    const points = screenPoints(drawing, this.timeScale, this.priceScale, (t) =>
      this.getIndexForTime(t),
    );
    return drawingBounds(points);
  }

  moveDrawingOrder(id: string, delta: -1 | 1): boolean {
    if (this._drawingEdit) this.commitDrawingEdit();
    const drawing = this.drawings.find((item) => item.id === id);
    if (!drawing || drawing.locked) return false;
    const before = [...this.drawings];
    const after = reorderDrawing(this.drawings, id, delta);
    if (before.every((item, index) => item.id === after[index]?.id)) return false;
    this.history.run({
      do: () => {
        this.drawings = [...after];
        this._invalidate("drawings");
      },
      undo: () => {
        this.drawings = [...before];
        this._invalidate("drawings");
      },
    });
    return true;
  }

  bringDrawingForward(id: string): boolean {
    return this.moveDrawingOrder(id, 1);
  }

  sendDrawingBackward(id: string): boolean {
    return this.moveDrawingOrder(id, -1);
  }

  updateDrawing(id: string, patch: DrawingPatch): void {
    if (this._drawingEdit?.id === id) this.commitDrawingEdit();
    const drawing = this.drawings.find((item) => item.id === id);
    if (!drawing) return;
    const stateOnly = Object.keys(patch).every((key) => key === "locked" || key === "hidden" || key === "timeframes");
    if (drawing.locked && !stateOnly) return;
    const before = copyDrawing(drawing);
    const after = mergeDrawingPatch(drawing, patch);
    this.history.run({
      do: () => {
        const index = this.drawings.findIndex((item) => item.id === id);
        if (index >= 0) this.drawings[index] = after;
        this._invalidate("drawings");
      },
      undo: () => {
        const index = this.drawings.findIndex((item) => item.id === id);
        if (index >= 0) this.drawings[index] = before;
        this._invalidate("drawings");
      },
    });
  }

  removeDrawing(id: string): void {
    const drawing = this.drawings.find((item) => item.id === id);
    if (!drawing || drawing.locked) return;
    if (this._drawingEdit?.id === id) this.cancelDrawingEdit();
    const index = this.drawings.indexOf(drawing);
    this.history.run({
      do: () => {
        this.drawings = this.drawings.filter((item) => item.id !== id);
        if (this.selectedId === id) this.selectedId = null;
        this._invalidate("drawings");
      },
      undo: () => {
        if (!this.drawings.some((item) => item.id === id)) this.drawings.splice(index, 0, drawing);
        this.selectedId = id;
        this._invalidate("drawings");
      },
    });
    if (this.selectedId === null) this._clearDrawingHover();
    this.emit("selection", { hasSelection: this.selectedId !== null });
  }

  deleteSelected(): void {
    const drawing = this.drawings.find((item) => item.id === this.selectedId);
    if (!drawing || drawing.locked) return;
    if (this._drawingEdit) this.cancelDrawingEdit();
    const index = this.drawings.indexOf(drawing);
    this.history.run({
      do: () => {
        this.drawings = this.drawings.filter((item) => item.id !== drawing.id);
        this.selectedId = null;
        this._invalidate("drawings");
      },
      undo: () => {
        if (!this.drawings.some((item) => item.id === drawing.id)) this.drawings.splice(index, 0, drawing);
        this.selectedId = drawing.id;
        this._invalidate("drawings");
      },
    });
    this._clearDrawingHover();
    this.emit("selection", { hasSelection: false });
    this.setTool("cursor");
  }

  /** Clear any manual price range and return to visibility-based autoscaling. */
  autoScale(): void {
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this._persistStateSoon();
    this._invalidate("full");
  }

  /** Hit-test a client-space point against visible drawings. */
  drawingAtClientPoint(clientX: number, clientY: number): Drawing | null {
    if (!this.layout || !this._seriesLength()) return null;
    const rect = this.host.getBoundingClientRect();
    const point = { x: clientX - rect.left, y: clientY - rect.top };
    if (!this._insidePlot(point)) return null;
    return this._drawingAt(point);
  }

  /** Screen-space anchor for a drawing, used to anchor keyboard-opened menus. */
  drawingScreenPoint(id: string): ChartPoint | null {
    const drawing = this.drawings.find((item) => item.id === id);
    const anchor = drawing?.points[0];
    if (!anchor || !this.layout) return null;
    return this._screenForPoint(anchor);
  }

  /** Restore visibility on every hidden drawing as one undoable command. */
  showAllDrawings(): void {
    if (!this.drawings.some((drawing) => drawing.hidden)) return;
    const before = this.drawings.slice();
    const after = this.drawings.map((drawing) =>
      drawing.hidden ? { ...drawing, hidden: false } : drawing,
    );
    this.history.run({
      do: () => {
        this.drawings = after.slice();
        this._invalidate("drawings");
      },
      undo: () => {
        this.drawings = before.slice();
        this._invalidate("drawings");
      },
    });
  }

  /** Remove every drawing for the current key as one undoable command. */
  removeAllDrawings(): void {
    if (!this.drawings.length) return;
    const before = this.drawings.slice();
    const selected = this.selectedId;
    this.history.run({
      do: () => {
        this.drawings = [];
        this.selectedId = null;
        this._invalidate("drawings");
        this.emit("selection", { hasSelection: false });
      },
      undo: () => {
        this.drawings = before.slice();
        this.selectedId = selected;
        this._invalidate("drawings");
        this.emit("selection", { hasSelection: selected !== null });
      },
    });
  }

  undo(): void {
    if (this.history.undo()) {
      this.selectedId = null;
      this._clearDrawingHover();
      this.invalidateEvent({ type: "layout" });
      this.emit("selection", { hasSelection: false });
    }
  }

  redo(): void {
    if (this.history.redo()) {
      this.selectedId = null;
      this._clearDrawingHover();
      this.invalidateEvent({ type: "layout" });
      this.emit("selection", { hasSelection: false });
    }
  }

  setTool(tool: ChartTool): void {
    if (!TOOLS.has(tool)) return;
    if (this._drawingEdit) this.commitDrawingEdit();
    this.tool = tool;
    this.pending = null;
    this._clearDrawingHover();
    this._updateHover(this.pointer);
    this._updateCursor();
    this._invalidate("drawings");
    this.emit("tool", tool);
  }

  setStudies(instances: readonly StudyInstance[]): void {
    this._clearScriptStudies();
    this._clearStudyOutputs();
    this._clearStudyData();
    this._restoreScriptInstances(this._scriptStudyInstances(instances));
    this._replaceStudyInstances(this._nativeStudyInstances(instances).map((instance) => ({
      ...instance,
      inputs: { ...instance.inputs },
      ...(instance.plots ? { plots: { ...instance.plots } } : {}),
    })));
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
  }

  /** Register a scripting engine for this chart. Last registration wins. */
  registerScriptEngine(engine: ScriptingEngine): this {
    this._scriptEngines.register(engine);
    return this;
  }

  /** Remove an engine; existing script records keep their prepared artifacts. */
  unregisterScriptEngine(language: string): boolean {
    return this._scriptEngines.unregister(language);
  }

  /** Read-only, structured-cloneable engine context for one script indicator. */
  async getScriptContext(
    id: string,
    select?: ContextSelect,
  ): Promise<EngineContextSnapshot | null> {
    const runtime = this._scriptSessions.get(id);
    if (!runtime?.session.getContext) return null;
    return runtime.session.getContext(select);
  }

  /**
   * Register a script-backed indicator from a stable reference. Source is
   * resolved by the engine; tokens stay in memory. Rendering uses the same
   * study evaluation path as native indicators.
   */
  async addScriptStudy(options: AddScriptStudyOptions): Promise<string> {
    const reference = options.reference;
    const instanceId = options.id ?? this._indicatorRegistry.nextId("script");
    if (this._indicatorRegistry.get(instanceId)) throw new Error(`Indicator ${instanceId} already exists.`);
    const prepared = await this._scriptHost.prepare(reference.engine, reference, instanceId);
    if (this.destroyed) throw new Error("Chart destroyed while preparing script indicator.");
    const type = `script:${reference.engine}:${reference.scriptId}`;
    const definition: StudySchema = { ...prepared.study, id: type };
    this._scriptDefinitions.set(type, definition);
    const inputs = mergeScriptInputs(prepared.inputs, options.inputs);
    // Persist only explicit declaration-prop overrides. Engine defaults are
    // reconstructed by prepare/execute and must not bloat workspace state.
    const props = options.props && Object.keys(options.props).length ? options.props : undefined;
    const candidate: StudyInstance = {
      id: instanceId,
      type,
      script: reference,
      inputs,
      ...(props ? { props } : {}),
      ...(options.config ?? {}),
    };
    const normalized = normalizeStudyConfig(candidate, definition);
    const record = this._indicatorRegistry.addScript(normalized.instance, reference, prepared);
    const noop: ExecutionSession = {
      stop: () => undefined,
      update: () => undefined,
      setVisibleRange: () => undefined,
      notifyBars: () => undefined,
      getContext: async () => null,
    };
    const runtime: ScriptStudyRuntime = {
      prepared,
      definition,
      reference,
      instance: record.instance,
      session: noop,
      dataRunId: `script:${instanceId}:0`,
      dataRunSeq: 0,
    };
    this._scriptSessions.set(instanceId, runtime);
    this._evaluations.setScript(instanceId, this._scriptEvaluation(normalized.instance, definition));
    this._startScriptSession(runtime);
    this._syncPaneLayout();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this.telemetry.record("study.add", { detail: type });
    this._persistStateSoon();
    return instanceId;
  }

  /**
   * Add a Compare source with one of the three canonical placements.
   * Hydration is asynchronous; the study remains visible with empty values
   * until the secondary feed responds.
   */
  addCompare(
    symbol: string,
    placement: "same-percent" | "new-scale" | "new-pane" = "same-percent",
  ): string | null {
    const clean = symbol.trim();
    if (!clean) return null;
    let id: string;
    if (placement === "new-pane") {
      id = this.addStudy("compare", { symbol: clean }, { pane: "separate", scale: "price" });
    } else if (placement === "new-scale") {
      id = this.addStudy("compare", { symbol: clean }, { pane: "main", scale: "price", scaleId: null });
      if (!this.createStudyScale(id, "right", "price")) {
        this.pinStudyScale(id, null);
      }
    } else {
      id = this.addStudy("compare", { symbol: clean }, {
        pane: "main",
        scale: "price",
        scaleId: this._mainScaleId(),
      });
    }
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this.telemetry.record("study.add", { detail: `compare:${placement}` });
    this._persistStateSoon();
    return id;
  }

  addStudy(
    type: string,
    inputs: Record<string, string | number | boolean | null> = {},
    config: Partial<Pick<StudyInstance, "visible" | "pane" | "scale" | "paneId" | "scaleId" | "noScale" | "plots" | "precision" | "labelsOnPriceScale" | "valuesInStatusLine" | "inputsInStatusLine">> = {},
  ): string {
    const definition = this.studyEngine.registry.get(type);
    if (!definition) throw new Error(`Unknown study ${type}`);
    const plots = this._autoStudyPlots(definition);
    for (const [plotId, style] of Object.entries(config.plots ?? {})) {
      plots[plotId] = { ...(plots[plotId] ?? {}), ...style };
    }
    const candidate: StudyInstance = {
      ...this.studyEngine.registry.create(type, inputs),
      ...config,
      ...(Object.keys(plots).length ? { plots } : {}),
    };
    const normalized = normalizeStudyConfig(candidate, definition);
    for (const warning of normalized.warnings) {
      this.telemetry.record("study.warning", { detail: warning.message });
    }
    this._indicatorRegistry.addNative(normalized.instance, definition);
    this._syncPaneLayout();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this.telemetry.record("study.add", { detail: type });
    this._persistStateSoon();
    return normalized.instance.id;
  }

  private _usedStudyColors(): Set<string> {
    const used = new Set<string>();
    for (const instance of this.studyInstances) {
      const definition = this._studyDefinition(instance.type);
      if (!definition) continue;
      const config = effectiveStudyConfig(instance, definition);
      for (const plot of Object.values(config.plots)) {
        used.add(resolveStudyColor(this.theme, plot.color));
      }
    }
    return used;
  }

  private _nextStudyColor(used: Set<string>): string {
    const palette = STUDY_COLOR_PALETTE.filter((token, index, all) =>
      all.findIndex((candidate) => resolveStudyColor(this.theme, candidate) === resolveStudyColor(this.theme, token)) === index
    );
    for (let offset = 0; offset < palette.length; offset += 1) {
      const index = (this._studyPaletteCursor + offset) % palette.length;
      const token = palette[index]!;
      if (!used.has(resolveStudyColor(this.theme, token))) {
        this._studyPaletteCursor = (index + 1) % palette.length;
        return token;
      }
    }
    const token = palette[this._studyPaletteCursor % palette.length]!;
    this._studyPaletteCursor = (this._studyPaletteCursor + 1) % palette.length;
    return token;
  }

  private _autoStudyPlots(definition: StudySchema): NonNullable<StudyInstance["plots"]> {
    if (!definition.plots.length) return {};
    const used = this._usedStudyColors();
    const plots: NonNullable<StudyInstance["plots"]> = {};
    const assignedByDefault = new Map<string, string | null>();
    for (const plot of definition.plots) {
      if (assignedByDefault.has(plot.color)) {
        const assigned = assignedByDefault.get(plot.color);
        if (assigned) plots[plot.id] = { color: assigned };
        continue;
      }
      const resolved = resolveStudyColor(this.theme, plot.color);
      if (!used.has(resolved)) {
        used.add(resolved);
        assignedByDefault.set(plot.color, null);
        continue;
      }
      const color = this._nextStudyColor(used);
      used.add(resolveStudyColor(this.theme, color));
      assignedByDefault.set(plot.color, color);
      plots[plot.id] = { color };
    }
    return plots;
  }

  updateStudy(id: string, inputs: Record<string, string | number | boolean | null>): void {
    const instance = this.studyInstances.find((item) => item.id === id);
    if (!instance) return;
    instance.inputs = { ...instance.inputs, ...inputs };
    const runtime = this._scriptSessions.get(id);
    if (runtime) {
      runtime.instance = instance;
      this._bumpScriptDataRun(runtime);
      runtime.session.update(this._scriptInputs(instance.inputs));
    }
    this._scriptDataBroker.resetBudget(`study:${id}`);
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
  }

  /** Update declaration-property overrides for a script-backed indicator. */
  updateStudyProps(id: string, props: Record<string, string | number | boolean | null>): void {
    const instance = this.studyInstances.find((item) => item.id === id);
    if (!instance?.script) return;
    instance.props = { ...(instance.props ?? {}), ...props };
    const runtime = this._scriptSessions.get(id);
    if (runtime) {
      runtime.instance = instance;
      this._bumpScriptDataRun(runtime);
      runtime.session.update(
        this._scriptInputs(instance.inputs),
        this._scriptInputs(instance.props),
      );
    }
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
  }

  /** Returns non-fatal configuration warnings (for example pane/scale conflicts). */
  updateStudyConfig(
    id: string,
    patch: Partial<Pick<StudyInstance, "visible" | "pane" | "scale" | "paneId" | "scaleId" | "noScale" | "plots" | "precision" | "labelsOnPriceScale" | "valuesInStatusLine" | "inputsInStatusLine">>,
  ): string[] {
    const instance = this.studyInstances.find((item) => item.id === id);
    if (!instance) return [];
    const candidate: StudyInstance = { ...instance, ...patch };
    if (patch.plots !== undefined) candidate.plots = { ...instance.plots, ...patch.plots };
    const definition = this._studyDefinition(instance.type);
    const normalized = definition ? normalizeStudyConfig(candidate, definition) : { instance: candidate, warnings: [] };
    if (patch.visible !== undefined) instance.visible = normalized.instance.visible;
    if (patch.pane !== undefined || (patch.scale !== undefined && normalized.instance.pane !== instance.pane)) {
      instance.pane = normalized.instance.pane;
    }
    if (patch.paneId !== undefined) instance.paneId = normalized.instance.paneId;
    if (patch.scaleId !== undefined) instance.scaleId = normalized.instance.scaleId;
    if (patch.noScale !== undefined) instance.noScale = normalized.instance.noScale;
    if (patch.scale !== undefined || normalized.instance.scale !== instance.scale) {
      instance.scale = normalized.instance.scale;
    }
    if (patch.plots !== undefined) instance.plots = normalized.instance.plots;
    if (patch.precision !== undefined) instance.precision = normalized.instance.precision;
    if (patch.labelsOnPriceScale !== undefined) instance.labelsOnPriceScale = normalized.instance.labelsOnPriceScale;
    if (patch.valuesInStatusLine !== undefined) instance.valuesInStatusLine = normalized.instance.valuesInStatusLine;
    if (patch.inputsInStatusLine !== undefined) instance.inputsInStatusLine = normalized.instance.inputsInStatusLine;
    for (const warning of normalized.warnings) {
      this.telemetry.record("study.warning", { detail: warning.message });
    }
    this._syncPaneLayout();
    this._syncCompareLease();
    if (patch.visible !== undefined) this._setScriptVisibility(id);
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
    return normalized.warnings.map((warning) => warning.message);
  }

  removeStudy(id: string): void {
    this._removeStudyOutput(id);
    const record = this._indicatorRegistry.get(id);
    if (record?.kind === "script") {
      const runtime = this._scriptSessions.get(id);
      runtime?.session.stop();
      this._scriptSessions.delete(id);
      this._evaluations.removeScript(id);
      if (![...this._scriptSessions.values()].some((item) => item.instance.type === record.instance.type)) {
        this._scriptDefinitions.delete(record.instance.type);
      }
    }
    this._indicatorRegistry.remove(id);
    this._syncPaneLayout();
    this._syncCompareLease();
    this._evaluateStudies(true);
    this._relayout();
    this._invalidate("full");
    this._persistStateSoon();
  }

  /** Duplicate an indicator into the same authoritative pane/scale. */
  duplicateStudy(id: string): string | null {
    const source = this.studyInstances.find((instance) => instance.id === id);
    if (!source) return null;
    if (source.type === "compare") {
      const symbol = typeof source.inputs.symbol === "string" ? source.inputs.symbol : "";
      const placement = source.pane === "separate"
        ? "new-pane"
        : source.scaleId === this._mainScaleId()
          ? "same-percent"
          : "new-scale";
      return this.addCompare(symbol, placement);
    }
    return this.addStudy(source.type, { ...source.inputs }, {
      visible: source.visible,
      pane: source.pane,
      scale: source.scale,
      paneId: source.paneId,
      scaleId: source.scaleId,
      noScale: source.noScale,
      plots: source.plots
        ? Object.fromEntries(Object.entries(source.plots).map(([key, value]) => [key, { ...value }]))
        : undefined,
      precision: source.precision,
      labelsOnPriceScale: source.labelsOnPriceScale,
      valuesInStatusLine: source.valuesInStatusLine,
      inputsInStatusLine: source.inputsInStatusLine,
    });
  }

  /** Unified workspace records for native and script indicators. */
  getIndicatorRecords(): readonly IndicatorRecord[] {
    return this._indicatorRegistry.all();
  }

  getIndicatorRecord(id: string): IndicatorRecord | undefined {
    return this._indicatorRegistry.get(id);
  }

  getStudyEvaluations(): readonly StudyEvaluation[] {
    return this.studyEvaluations;
  }

  /** Host-stamped neutral output for one study instance, when available. */
  getStudyOutput(instanceId: string): StudyOutput | null {
    return this._studyOutputs.get(instanceId) ?? null;
  }

  getStudyOutputs(): readonly StudyOutput[] {
    return [...this._studyOutputs.values()];
  }

  /** Indicator-level price-axis labels currently eligible for painting. */
  getStudyPriceLabels(): StudyPriceLabel[] {
    if (!this.layout) return [];
    return resolvedStudyPriceLabels(this._renderState());
  }

  getStudyWarnings(id: string): string[] {
    const evaluation = this.studyEvaluations.find((item) => item.instance.id === id);
    if (!evaluation) return [];
    const warnings = effectiveStudyConfig(evaluation.instance, evaluation.definition).warnings;
    if (evaluation.warning && !warnings.some((warning) => warning.message === evaluation.warning?.message)) {
      warnings.push(evaluation.warning);
    }
    return warnings.map((warning) => warning.message);
  }

  setChartType(chartType: ChartType): void {
    if (!isChartType(chartType) || chartType === this.chartType) return;
    const previousLength = this._seriesLength();
    const wasAtRight = previousLength ? this.timeScale.isAtLatest(previousLength) : true;
    this.chartType = chartType;
    this._chartTypeRevision += 1;
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this._prepareSeries();
    this._evaluateStudies(true);
    const length = this._seriesLength();
    if (this.hover) {
      this.hover = length
        ? { ...this.hover, index: clamp(this.hover.index, 0, length - 1) }
        : null;
    }
    if (this.layout && length && length !== previousLength) {
      if (wasAtRight) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
      this.timeScale.clampToData(length);
    }
    this._invalidate("full");
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
    this.emit("chartType", this.chartType);
    this.telemetry.record("chart.type", { symbol: this.symbol, timeframe: formatTimeframe(this.timeframe), detail: this.chartType });
    this._persistStateSoon();
  }

  setChartTypeOptions(patch: Partial<ChartTypeOptions>): void {
    const previousLength = this._seriesLength();
    const wasAtRight = previousLength ? this.timeScale.isAtLatest(previousLength) : true;
    this.chartTypeOptions = copyChartTypeOptions({ ...this.chartTypeOptions, ...patch });
    this._styleRevision += 1;
    this.settings.symbol.chartTypeOptions = { ...this.chartTypeOptions };
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this._prepareSeries();
    this._evaluateStudies(true);
    const length = this._seriesLength();
    if (this.hover) {
      this.hover = length
        ? { ...this.hover, index: clamp(this.hover.index, 0, length - 1) }
        : null;
    }
    if (this.layout && length !== previousLength) {
      if (wasAtRight) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
      this.timeScale.clampToData(length);
    }
    this._invalidate("full");
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
    this.emit("settings", this.getSettings());
    this._persistStateSoon();
  }

  private _relayout(): void {
    if (!this.layout) return;
    const length = this._seriesLength();
    const wasAtRight = length ? this.timeScale.isAtLatest(length) : true;
    this._applyLayout(this._computeLayout(this.layout.width, this.layout.height));
    if (length) {
      if (wasAtRight) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
      this.timeScale.clampToData(this._seriesLength());
    }
  }

  setScaleMode(mode: PriceScaleMode): void {
    if (!["linear", "log", "percent"].includes(mode)) return;
    // A deliberate user mode change supersedes Same % Compare leases. The
    // Compare instances remain bound; they simply stop forcing percent.
    const compareLeaseCleared = this._compareModeOwners.size > 0;
    if (compareLeaseCleared) {
      this._compareModeOwners.clear();
      this._compareModeRestore = null;
    }
    this._applyModeRangePolicy(this.scaleMode, mode);
    this.scaleMode = mode;
    this.settings.scales.mode = mode;
    const strict = this._strictVisibleRange();
    const base = this._resolveMainBase(this.preparedSeries.bars, strict);
    const effectiveMode = mode === "percent" && base == null ? "linear" : mode;
    this.priceScale.setMode(effectiveMode, base);
    const raw = this._mainManualRange();
    if (raw) this.priceScale.setManualRange(raw.min, raw.max);
    else this.priceScale.clearManualRange();
    if (compareLeaseCleared) this._evaluateStudies(true);
    this._emitPaneLayoutPayload(false);
    this._invalidate("full");
    this.emit("scale", mode);
    this.emit("settings", this.getSettings());
    this._persistStateSoon();
  }

  setTheme(theme: ThemeName): void {
    if (!THEMES[theme]) return;
    this.themeName = theme;
    this._themeRevision += 1;
    this.theme = resolveChartTheme(THEMES[theme], this.settings);
    this._invalidate("full");
    this.telemetry.record("chart.theme", { detail: theme });
    this.emit("settings", this.getSettings());
    this._persistStateSoon();
  }

  /** Resolves after the first usable frame, or rejects on fatal initial load/destroy. */
  whenReady(): Promise<void> {
    return this._readyPromise;
  }

  /**
   * Subscribe to a chart event. The constructor `on<Event>` options remain as a
   * compatibility surface; `on()` is the v0 subscription path and returns an
   * idempotent disposer.
   */
  on<K extends AtlasChartEventName>(
    event: K,
    handler: (payload: AtlasChartEventMap[K]) => void,
  ): Unsubscribe {
    if (this.destroyed || typeof handler !== "function") return () => {};
    let listeners = this._listeners.get(event);
    if (!listeners) {
      listeners = new Set();
      this._listeners.set(event, listeners);
    }
    const entry = handler as (payload: unknown) => void;
    listeners.add(entry);
    return () => {
      const current = this._listeners.get(event);
      if (!current) return;
      current.delete(entry);
      if (current.size === 0) this._listeners.delete(event);
    };
  }

  /** Synchronous, race-free snapshot for host-owned chrome. */
  getState(): AtlasChartState {
    const status: StatusPayload = {
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      bars: this.store.length,
      frameMs: this.stats.frameMs,
      scaleMode: this.scaleMode,
      loading: this._loading,
      replay: this.replay?.snapshot() ?? null,
    };
    return {
      version: ATLAS_CHART_API_VERSION,
      ready: this._readyState === "ready",
      readyState: this._readyState,
      loading: this._loading,
      symbol: this.symbol,
      timeframe: this.timeframe,
      chartType: this.chartType,
      theme: this.themeName,
      viewport: this.getViewport(),
      panes: {
        layout: this.getPaneLayout(),
        scaleControls: this.getPaneScaleControls(),
        maximizedPaneId: this.maximizedPaneId,
      },
      legend: this._legendPayload ? cloneLegendPayload(this._legendPayload) : null,
      status,
      capabilities: this.getCapabilities(),
      persistence: { enabled: this._storage !== null, key: this._storage ? this.storageKey : null },
    };
  }

  getCapabilities(): ChartCapabilities {
    return {
      chartTypes: CHART_TYPE_OPTIONS.map((option) => option.id),
      studies: this._allStudyDefinitions().map((definition) => definition.id),
      drawingTools: DRAWING_TOOLS.map((tool) => tool.type),
      timeframes: [...this._feedTimeframeConfig.supportedTimeframes],
      panes: true,
      replay: true,
      alerts: this.alertProvider !== null,
      customStudies: this._scriptDefinitions.size > 0,
      scriptEngines: this._scriptEngines.list().map((engine) => engine.language),
    };
  }

  /** Metadata only; never exposes `calculate` or renderer functions. */
  getStudyCatalog(): readonly StudyCatalogEntry[] {
    const nativeEntries = this.studyEngine.registry.list().map((definition) => this._catalogEntry(definition, "native", "native"));
    const scriptEntries = [...this._scriptDefinitions.values()].map((definition) => {
      const runtime = [...this._scriptSessions.values()].find((item) => item.instance.type === definition.id);
      const engine = runtime ? this._scriptEngines.get(runtime.reference.engine) : null;
      return this._catalogEntry(definition, "script", runtime?.reference.engine ?? "unknown", engine?.capabilities);
    });
    return [...nativeEntries, ...scriptEntries];
  }

  private _catalogEntry(
    definition: StudySchema,
    kind: "native" | "script",
    engine: string,
    capabilities?: EngineCapabilities,
  ): StudyCatalogEntry {
    return {
      id: definition.id,
      kind,
      engine,
      name: definition.name,
      shortName: definition.shortName,
      category: definition.category,
      inputs: definition.inputs.map((input) => ({
        ...input,
        ...(input.options ? { options: [...input.options] } : {}),
      })),
      plots: definition.plots.map((plot) => ({
        ...plot,
        ...(plot.switchable ? { switchable: [...plot.switchable] } : {}),
      })),
      fills: (definition.fills ?? []).map((fill) => ({ ...fill })),
      pane: definition.pane,
      scale: definition.scale,
      band: definition.band ?? false,
      warmup: definition.warmup,
      requires: [...(definition.requires ?? [])],
      ...(capabilities ? { capabilities } : {}),
    };
  }

  getDrawingTools(): readonly DrawingToolInfo[] {
    return DRAWING_TOOLS.map((tool) => ({
      ...tool,
      capabilities: drawingCapabilities(tool.type),
      settingsTabs: drawingSettingsTabs(tool.type),
    }));
  }

  getChartTypes(): readonly ChartTypeOption[] {
    return CHART_TYPE_OPTIONS.map((option) => ({ ...option }));
  }

  getShortcuts(): readonly ShortcutDefinition[] {
    return SHORTCUTS.map((shortcut) => ({ ...shortcut, keys: [...shortcut.keys] }));
  }

  version(): string {
    return ATLAS_CHART_API_VERSION;
  }

  getSettings(): ChartSettings {
    return cloneChartSettings(this.settings);
  }

  setSettings(patch: ChartSettingsPatch): void {
    const nextOptions = patch.symbol?.chartTypeOptions;
    const optionsChanged =
      nextOptions !== undefined &&
      JSON.stringify(copyChartTypeOptions(nextOptions)) !== JSON.stringify(this.chartTypeOptions);
    const requestedMode = patch.scales?.mode;
    const modeChanged = requestedMode !== undefined && requestedMode !== this.scaleMode;
    const previousMode = this.scaleMode;
    if (modeChanged && this._compareModeOwners.size) {
      this._compareModeOwners.clear();
      this._compareModeRestore = null;
    }
    const previousLength = this._seriesLength();
    const wasAtLatest = previousLength ? this.timeScale.isAtLatest(previousLength) : true;

    this.settings = mergeChartSettings(this.settings, patch);
    this._styleRevision += 1;
    this._themeRevision += 1;
    if (nextOptions !== undefined) {
      this.chartTypeOptions = copyChartTypeOptions(nextOptions);
      this.settings.symbol.chartTypeOptions = { ...this.chartTypeOptions };
    }
    if (modeChanged) this._applyModeRangePolicy(previousMode, this.settings.scales.mode);
    if (requestedMode !== undefined) this.scaleMode = this.settings.scales.mode;
    this._applyViewportSettings();
    this.theme = resolveChartTheme(THEMES[this.themeName] ?? THEMES.dark, this.settings);

    if (optionsChanged) {
      this.priceScale.clearManualRange();
      this._clearMainManualRange();
      this._prepareSeries();
      this._evaluateStudies(true);
      const length = this._seriesLength();
      if (this.hover) {
        this.hover = length
          ? { ...this.hover, index: clamp(this.hover.index, 0, length - 1) }
          : null;
      }
      if (this.layout && length !== previousLength) {
        if (wasAtLatest) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
        this.timeScale.clampToData(length);
      }
      this._legendKey = "";
      this._updateLegend(this.hover?.index ?? null);
    }
    if (modeChanged) {
      this._emitPaneLayoutPayload(false);
      this.emit("scale", this.scaleMode);
    }
    if (this.layout && this._seriesLength()) {
      const length = this._seriesLength();
      if (wasAtLatest) {
        this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
      }
      this.timeScale.clampToData(length);
    }

    this._invalidate("full");
    this.emit("settings", this.getSettings());
    this._persistStateSoon();
  }

  resetSettings(): void {
    if (this._compareModeOwners.size) {
      this._compareModeOwners.clear();
      this._compareModeRestore = null;
    }
    const previousLength = this._seriesLength();
    const wasAtRight = previousLength ? this.timeScale.isAtLatest(previousLength) : true;
    this.settings = cloneChartSettings(DEFAULT_CHART_SETTINGS);
    this._styleRevision += 1;
    this._themeRevision += 1;
    this.chartTypeOptions = {};
    this.settings.symbol.chartTypeOptions = {};
    this._applyViewportSettings();
    const modeChanged = this.scaleMode !== this.settings.scales.mode;
    this.scaleMode = this.settings.scales.mode;
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this._prepareSeries();
    this._evaluateStudies(true);
    const length = this._seriesLength();
    if (this.hover) {
      this.hover = length ? { ...this.hover, index: clamp(this.hover.index, 0, length - 1) } : null;
    }
    if (this.layout && length) {
      if (wasAtRight) this.timeScale.firstBar = length - this.timeScale.visibleCount + this.timeScale.marginRight;
      this.timeScale.clampToData(length);
    }
    this.theme = resolveChartTheme(THEMES[this.themeName] ?? THEMES.dark, this.settings);
    this._invalidate("full");
    this.emit("settings", this.getSettings());
    if (modeChanged) {
      this._emitPaneLayoutPayload(false);
      this.emit("scale", this.scaleMode);
    }
    this._persistStateSoon();
  }

  setSymbol(symbol: string): void {
    if (!symbol || symbol === this.symbol) return;
    if (this._drawingEdit) this.commitDrawingEdit();
    this._persistDrawings();
    const resetViewport = this.settings.viewport.resetOnSymbolChange;
    const viewport = !resetViewport && this._seriesLength() ? this.getViewport() : null;
    this.replay = null;
    this.symbol = symbol;
    this._clearStudyData();
    this._refreshFeedTimeframeConfig(true);
    this._syncAlertCache();
    this.drawings = this.drawingsByKey.get(this.key()) ?? [];
    this.selectedId = null;
    this._clearMainManualRange();
    this.emit("selection", { hasSelection: false });
    this.telemetry.record("chart.symbol", { symbol, timeframe: formatTimeframe(this.timeframe) });
    void this.loadData({ resetViewport, viewport });
  }

  setTimeframe(timeframe: Timeframe): void {
    if (!timeframe) return;
    const validation = validateTimeframeRequest(this._feedTimeframeConfig, timeframe);
    if (!validation.ok || !validation.timeframe) {
      throw new Error(validation.reason ?? "Timeframe is not available for this feed.");
    }
    if (timeframeEquals(validation.timeframe, this.timeframe)) return;
    if (this._drawingEdit) this.commitDrawingEdit();
    this._persistDrawings();
    this.replay = null;
    this.timeframe = validation.timeframe;
    this._clearStudyData();
    this._syncAlertCache();
    this.drawings = this.drawingsByKey.get(this.key()) ?? [];
    this.selectedId = null;
    this._clearMainManualRange();
    this.emit("selection", { hasSelection: false });
    this.telemetry.record("chart.timeframe", { symbol: this.symbol, timeframe: formatTimeframe(this.timeframe) });
    // The reset-on-symbol-change toggle applies to symbol switches only.
    // Timeframe switches keep the normal latest-view load behavior.
    void this.loadData();
  }

  /** Replace or append the most recent bar for streaming feeds. */
  pushBar(bar: Bar): void {
    if (this.destroyed) return;
    const wasAtLatest = this.timeScale.isAtLatest(this._seriesLength());
    const result = this.store.mergeBar(bar);
    if (result === "invalid" || result === "rejected-older") return;
    this._studyMutation = result === "appended" ? "append" : "replace";
    try {
      this._prepareSeries();
      this._evaluateStudies();
      this._notifyScriptSessions();
    } finally {
      this._studyMutation = "none";
    }
    this._syncPaneScales();
    if (result === "appended" && this.layout && wasAtLatest) {
      this.timeScale.firstBar = this._seriesLength() - this.timeScale.visibleCount + this.timeScale.marginRight;
    }
    this.timeScale.clampToData(this._seriesLength());
    this._invalidate("full");
    this._legendKey = "";
    this._updateLegend(this.hover?.index ?? null);
  }

  private _attachSubscription(): void {
    if (!this.feed.subscribeBars || this.destroyed) return;
    const key = `${this.symbol}|${formatTimeframe(this.timeframe)}`;
    if (this._unsubscribeBars && this._subscriptionKey === key) return;
    this._detachSubscription();
    try {
      this._unsubscribeBars = this.feed.subscribeBars({
        symbol: this.symbol,
        timeframe: this.timeframe,
        onBar: (bar) => this.pushBar(bar),
        onResetCacheNeeded: () => {
          if (this.destroyed) return;
          this._clearStudyData();
                void this.loadData({ quiet: true }).catch(() => undefined);
        },
      });
      this._subscriptionKey = key;
    } catch (error) {
      this._unsubscribeBars = null;
      this._subscriptionKey = "";
      console.error(error);
    }
  }

  private _maybeBackfill(): void {
    if (
      !this.feed.loadBars ||
      this._backfillPending ||
      this._backfillExhausted ||
      this.replay ||
      this.destroyed ||
      !this.layout ||
      this.timeScale.firstBar > 1.5
    ) {
      return;
    }
    const first = this.store.first();
    if (!first) return;
    const requestId = ++this._feedRequestId;
    this._backfillRequestId = requestId;
    const controller = new AbortController();
    this._backfillAbort?.abort();
    this._backfillAbort = controller;
    this._backfillPending = true;
    const countBack = Math.max(100, Math.ceil(this.timeScale.visibleCount * 2));
    void this.feed
      .loadBars({
        symbol: this.symbol,
        timeframe: this.timeframe,
        to: first.t - 1,
        countBack,
        firstDataRequest: false,
        requestId,
        signal: controller.signal,
      })
      .then((page) => {
        if (this.destroyed || controller.signal.aborted || this._backfillAbort !== controller) return;
        this._backfillAbort = null;
        this._backfillPending = false;
        const added = this.store.prepend(page.bars);
        if (page.metadata?.noData || added === 0) {
          this._backfillExhausted = true;
          this._notifyScriptSessions("complete");
          return;
        }
        this.timeScale.firstBar += added;
        this._prepareSeries();
        this._evaluateStudies(true);
        this._notifyScriptSessions("backfill");
            this.timeScale.clampToData(this._seriesLength());
        this._invalidate("full");
        this._legendKey = "";
        this._updateLegend(this.hover?.index ?? null);
      })
      .catch((error: unknown) => {
        if (this.destroyed || controller.signal.aborted || this._backfillAbort !== controller) return;
        this._backfillAbort = null;
        this._backfillPending = false;
        console.error(error);
      });
  }

  private _detachSubscription(): void {
    const unsubscribe = this._unsubscribeBars;
    this._unsubscribeBars = null;
    this._subscriptionKey = "";
    if (!unsubscribe) return;
    try {
      unsubscribe();
    } catch (error) {
      console.error(error);
    }
  }

  resetView(): void {
    if (!this._seriesLength()) return;
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this.timeScale.scrollToLatest(this._seriesLength(), this._defaultVisibleBars());
    this._invalidate("full");
  }

  /** Fit every bar into the plot, including the configured empty margins. */
  fitContent(): void {
    if (!this.layout || !this._seriesLength()) return;
    const length = this._seriesLength();
    const span = length + this.timeScale.marginLeft + this.timeScale.marginRight;
    this.timeScale.barSpacing = this.timeScale.clampBarSpacing(this.layout.plotWidth / Math.max(1, span));
    this.timeScale.firstBar = -this.timeScale.marginLeft;
    this.timeScale.clampToData(length);
    this.priceScale.clearManualRange();
    this._clearMainManualRange();
    this._invalidate("full");
  }

  zoom(factor: number): void {
    if (!this.layout || !this._seriesLength()) return;
    if (this.timeScale.zoomAt(factor, this.layout.plotWidth / 2, this._seriesLength())) {
      this._invalidate("data");
    }
  }

  /** Pan the visible window by a number of bars; positive moves toward newer bars. */
  panByBars(bars: number): void {
    if (!this.layout || !this._seriesLength() || !Number.isFinite(bars) || bars === 0) return;
    this.timeScale.firstBar += bars;
    this.timeScale.clampToData(this._seriesLength());
    this._invalidate("data");
  }

  /** Pan by screen pixels; positive content delta moves toward older bars. */
  panByPixels(pixels: number): void {
    if (!this.layout || !this._seriesLength() || !Number.isFinite(pixels) || pixels === 0) return;
    this.timeScale.panByPixels(pixels);
    this.timeScale.clampToData(this._seriesLength());
    this._invalidate("data");
  }

  destroy(): void {
    if (this.destroyed) return;
    if (this._drawingEdit) this.commitDrawingEdit();
    this._persistDrawings();
    if (this._persistTimer) clearTimeout(this._persistTimer);
    this._persistTimer = null;
    this._persistStateNow();
    this.telemetry.record("chart.destroy", { symbol: this.symbol, timeframe: formatTimeframe(this.timeframe) });
    this.destroyed = true;
    this.loadToken += 1;
    this._studyWorkerToken += 1;
    this._studyWorker?.dispose();
    for (const cleanup of [...this._studyModelSourceCleanups.values()]) cleanup();
    this._studyModelSources.clear();
    this._studyModelSourceCleanups.clear();
    this._clearScriptStudies();
    this._clearStudyData();
    this._feedAbort?.abort();
    this._feedAbort = null;
    if (this._backfillAbort) this.feed.cancelBars?.(this._backfillRequestId);
    this._backfillAbort?.abort();
    this._backfillAbort = null;
    this._detachSubscription();
    if (this._ownsFeed) this._providerFeed?.destroy();
    this._readyState = "destroyed";
    if (!this._readySettled) {
      this._readySettled = true;
      this._rejectReady(new AtlasChartError("destroy", "Chart destroyed before it became ready."));
    }
    this._listeners.clear();
    for (const unsubscribe of this._alertUnsubs) unsubscribe();
    this._alertUnsubs.length = 0;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this._resizeFrame);
    this.raf = 0;
    this._resizeFrame = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    const canvas = this.layers.overlayCanvas;
    canvas.removeEventListener("pointerdown", this._onPointerDown);
    canvas.removeEventListener("pointermove", this._onPointerMove);
    canvas.removeEventListener("pointerup", this._onPointerUp);
    canvas.removeEventListener("pointercancel", this._onPointerCancel);
    canvas.removeEventListener("lostpointercapture", this._onLostCapture);
    canvas.removeEventListener("pointerleave", this._onPointerLeave);
    canvas.removeEventListener("wheel", this._onWheel);
    canvas.removeEventListener("dblclick", this._onDoubleClick);
    this.host.removeEventListener("keydown", this._onKeyDown);
    this.host.removeEventListener("keyup", this._onKeyUp);
    this._keyboard.dispose();
    window.removeEventListener("blur", this._onWindowBlur);
    window.removeEventListener("beforeunload", this._onBeforeUnload);
    document.removeEventListener?.("visibilitychange", this._onVisibilityChange);
    this.layers.destroy();
    this._a11y?.remove();
    this._a11y = null;
    this._studyTooltip?.remove();
    this._studyTooltip = null;
    this._storage = null;
    if (this._hostRole === null) this.host.removeAttribute("role");
    else this.host.setAttribute("role", this._hostRole);
    if (this._hostAriaLabel === null) this.host.removeAttribute("aria-label");
    else this.host.setAttribute("aria-label", this._hostAriaLabel);
    if (this._hostTabIndex === null) this.host.removeAttribute("tabindex");
    else this.host.setAttribute("tabindex", this._hostTabIndex);
  }
}


function sliceScriptBars(
  bars: readonly Bar[],
  range: { from?: number; to?: number; limit?: number },
): readonly Bar[] {
  let selected = bars;
  if (range.from !== undefined) selected = selected.filter((bar) => bar.t >= range.from!);
  if (range.to !== undefined) selected = selected.filter((bar) => bar.t < range.to!);
  if (range.limit !== undefined) {
    if (!Number.isInteger(range.limit) || range.limit < 0) {
      throw new StudyDataError("invalid", "Data range limit must be a non-negative integer");
    }
    if (range.limit === 0) return [];
    if (selected.length > range.limit) selected = selected.slice(-range.limit);
  }
  return selected;
}

const VALUE_PLOT_TYPES: Record<string, StudyPlotSchema["type"]> = {
  line: "line",
  step: "stepline",
  area: "area",
  histogram: "histogram",
  columns: "columns",
  circles: "circles",
  cross: "cross",
  lineBreaks: "line-breaks",
  areaBreaks: "area-breaks",
  stepBreaks: "step-breaks",
  stepDiamonds: "step-diamonds",
};

function valuePlotType(render: string): StudyPlotSchema["type"] {
  return VALUE_PLOT_TYPES[render] ?? "line";
}

function markerShape(shape: string | undefined): StudyPlotSchema["markerShape"] {
  switch (shape) {
    case "arrowUp": return "arrow_up";
    case "arrowDown": return "arrow_down";
    case "triangleUp": return "triangle_up";
    case "triangleDown": return "triangle_down";
    case "labelUp": return "label_up";
    case "labelDown": return "label_down";
    case "circle":
    case "square":
    case "diamond":
    case "cross":
    case "xcross":
    case "flag":
      return shape;
    default:
      return undefined;
  }
}

function markerLocation(position: string | undefined): StudyPlotSchema["markerLocation"] {
  switch (position) {
    case "aboveBar": return "above_bar";
    case "belowBar": return "below_bar";
    case "absolute": return "absolute";
    default: return undefined;
  }
}

