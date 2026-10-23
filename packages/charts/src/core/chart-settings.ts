/** User-facing chart settings and resolved theme overrides. Pure; no DOM. */

import type { ChartTypeOptions } from "./chart-types.js";
import type { ChartTheme, ChartType, PriceScaleMode } from "./types.js";

export type GridStyle = "solid" | "dashed" | "dotted";
export type BarWidthStyle = "thin" | "normal" | "thick";

/** Groups the symbol pane controls by the painter family they affect. */
export type ChartSymbolFamily = "candle" | "bar" | "line" | "area" | "columns" | "baseline" | "point";

export interface ChartSymbolSettings {
  /** Last applied preset id, or "default" when the user has not chosen one. */
  preset: string;
  /** Body / bar / marker rising color. Null falls back to the theme up color. */
  up: string | null;
  down: string | null;
  borderUp: string | null;
  borderDown: string | null;
  wickUp: string | null;
  wickDown: string | null;
  bodyVisible: boolean;
  borderVisible: boolean;
  wickVisible: boolean;
  borderWidth: number;
  hollowUp: boolean;
  hollowDown: boolean;
  priceLineVisible: boolean;
  lastPriceLabelVisible: boolean;
  /** Close-line / kagi / point & figure stroke color. */
  lineColor: string | null;
  lineWidth: number;
  lineStyle: GridStyle;
  fillVisible: boolean;
  fillOpacity: number;
  barWidth: BarWidthStyle;
  barOpacity: number;
  barBorderVisible: boolean;
  barBorderWidth: number;
  /** Per-chart-type inputs shared with the renderer registry. */
  chartTypeOptions: ChartTypeOptions;
}

export type ChartStatusTitleMode = "symbol" | "description";

export interface ChartStatusLineSettings {
  visible: boolean;
  logo: boolean;
  title: boolean;
  /** Selects the primary title text when `title` is on. */
  titleMode: ChartStatusTitleMode;
  /** Legacy document field; the description is used via `titleMode`. */
  description: boolean;
  marketStatus: boolean;
  chartValues: boolean;
  barChange: boolean;
  volume: boolean;
  /** Legacy document field; the inline status line no longer renders a day row. */
  lastDayChange: boolean;
  /** Disabled in the reference shell: the engine has no quote book. */
  buySell: boolean;
  indicatorTitles: boolean;
  indicatorInputs: boolean;
  indicatorValues: boolean;
  indicatorBackground: boolean;
}

export interface ChartScalesSettings {
  mode: PriceScaleMode;
  gridHorizontal: boolean;
  gridVertical: boolean;
  /** Disabled: the engine does not paint a bar countdown. */
  countdown: boolean;
  /** Disabled: the engine has no session-calendar separator painter. */
  sessionBreaks: boolean;
  /** Disabled: price/bar ratio locking is not implemented. */
  lockPriceToBarRatio: boolean;
}

/** Bar-space and price-space breathing room around the data. */
export interface ChartMarginsSettings {
  /** Extra percentage of the price range above the visible high. */
  topPercent: number;
  /** Extra percentage of the price range below the visible low. */
  bottomPercent: number;
  /** Resting empty bars between the left plot edge and the first data bar. */
  leftBars: number;
  /** Resting empty bars between the last data bar and the right plot edge. */
  rightBars: number;
  /** Maximum empty bars the viewport can pan into before the first data bar. */
  pastBars: number;
  /** Maximum empty bars the viewport can pan into after the last data bar. */
  futureBars: number;
}

export interface ChartViewportSettings {
  /** Reset to the default latest view when the symbol changes. */
  resetOnSymbolChange: boolean;
}

export interface ChartAppearanceSettings {
  background: string | null;
  paneBackground: string | null;
  axisBackground: string | null;
  gridColor: string | null;
  gridVisible: boolean;
  gridStyle: GridStyle;
  axisTextColor: string | null;
  axisLineColor: string | null;
  candleUp: string | null;
  candleDown: string | null;
  wickUp: string | null;
  wickDown: string | null;
  crosshairColor: string | null;
  crosshairStyle: GridStyle;
  crosshairVisible: boolean;
  crosshairLabelBackground: string | null;
  lastPriceVisible: boolean;
  lastPriceColor: string | null;
  watermarkVisible: boolean;
  watermarkColor: string | null;
  watermarkOpacity: number;
}

export interface ChartInteractionSettings {
  wheelMode: "zoom" | "pan";
  momentum: boolean;
}

/** Trading chrome switches. The engine has no order/position model, so these
 * can be persisted but are surfaced as disabled controls in the shell. */
export interface ChartTradingSettings {
  showPositions: boolean;
  showOrders: boolean;
  showExecutions: boolean;
  showAveragePriceLine: boolean;
}

export interface ChartAlertsSettings {
  showAlertLines: boolean;
  showAlertLabels: boolean;
  alertLineColor: string | null;
  alertLineStyle: GridStyle;
}

/** Corporate-event switches. The reference feed has no event source, so these
 * can be persisted but are surfaced as disabled controls in the shell. */
export interface ChartEventsSettings {
  showEarnings: boolean;
  showDividends: boolean;
  showSplits: boolean;
}

export interface ChartSettingsPatch {
  appearance?: Partial<ChartAppearanceSettings>;
  interaction?: Partial<ChartInteractionSettings>;
  symbol?: Partial<ChartSymbolSettings>;
  statusLine?: Partial<ChartStatusLineSettings>;
  scales?: Partial<ChartScalesSettings>;
  margins?: Partial<ChartMarginsSettings>;
  viewport?: Partial<ChartViewportSettings>;
  trading?: Partial<ChartTradingSettings>;
  alerts?: Partial<ChartAlertsSettings>;
  events?: Partial<ChartEventsSettings>;
}

export interface ChartSettings {
  appearance: ChartAppearanceSettings;
  interaction: ChartInteractionSettings;
  symbol: ChartSymbolSettings;
  statusLine: ChartStatusLineSettings;
  scales: ChartScalesSettings;
  margins: ChartMarginsSettings;
  viewport: ChartViewportSettings;
  trading: ChartTradingSettings;
  alerts: ChartAlertsSettings;
  events: ChartEventsSettings;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  appearance: {
    background: null,
    paneBackground: null,
    axisBackground: null,
    gridColor: null,
    gridVisible: true,
    gridStyle: "solid",
    axisTextColor: null,
    axisLineColor: null,
    candleUp: null,
    candleDown: null,
    wickUp: null,
    wickDown: null,
    crosshairColor: null,
    crosshairStyle: "dashed",
    crosshairVisible: true,
    crosshairLabelBackground: null,
    lastPriceVisible: true,
    lastPriceColor: null,
    watermarkVisible: true,
    watermarkColor: null,
    watermarkOpacity: 0.04,
  },
  interaction: {
    wheelMode: "zoom",
    momentum: true,
  },
  symbol: {
    preset: "default",
    up: null,
    down: null,
    borderUp: null,
    borderDown: null,
    wickUp: null,
    wickDown: null,
    bodyVisible: true,
    borderVisible: false,
    wickVisible: true,
    borderWidth: 1,
    hollowUp: false,
    hollowDown: false,
    priceLineVisible: true,
    lastPriceLabelVisible: true,
    lineColor: null,
    lineWidth: 1.7,
    lineStyle: "solid",
    fillVisible: true,
    fillOpacity: 1,
    barWidth: "normal",
    barOpacity: 1,
    barBorderVisible: false,
    barBorderWidth: 1,
    chartTypeOptions: {},
  },
  statusLine: {
    visible: true,
    logo: true,
    title: true,
    titleMode: "symbol",
    description: true,
    marketStatus: true,
    chartValues: true,
    barChange: true,
    volume: true,
    lastDayChange: true,
    buySell: false,
    indicatorTitles: true,
    indicatorInputs: false,
    indicatorValues: true,
    indicatorBackground: false,
  },
  scales: {
    mode: "linear",
    gridHorizontal: true,
    gridVertical: true,
    countdown: false,
    sessionBreaks: false,
    lockPriceToBarRatio: false,
  },
  margins: {
    topPercent: 20,
    bottomPercent: 20,
    leftBars: 5,
    rightBars: 5,
    pastBars: 500,
    futureBars: 500,
  },
  viewport: {
    resetOnSymbolChange: true,
  },
  trading: {
    showPositions: false,
    showOrders: false,
    showExecutions: false,
    showAveragePriceLine: false,
  },
  alerts: {
    showAlertLines: true,
    showAlertLabels: true,
    alertLineColor: null,
    alertLineStyle: "dashed",
  },
  events: {
    showEarnings: false,
    showDividends: false,
    showSplits: false,
  },
};

/** Copy every settings group so callers never share mutable defaults. */
export function cloneChartSettings(settings: ChartSettings): ChartSettings {
  return {
    appearance: { ...settings.appearance },
    interaction: { ...settings.interaction },
    symbol: {
      ...settings.symbol,
      chartTypeOptions: { ...settings.symbol.chartTypeOptions },
    },
    statusLine: { ...settings.statusLine },
    scales: { ...settings.scales },
    margins: { ...settings.margins },
    viewport: { ...settings.viewport },
    trading: { ...settings.trading },
    alerts: { ...settings.alerts },
    events: { ...settings.events },
  };
}

export function mergeChartSettings(base: ChartSettings, patch: ChartSettingsPatch): ChartSettings {
  const symbolPatch = patch.symbol ?? {};
  return {
    appearance: { ...base.appearance, ...(patch.appearance ?? {}) },
    interaction: { ...base.interaction, ...(patch.interaction ?? {}) },
    symbol: {
      ...base.symbol,
      ...symbolPatch,
      chartTypeOptions: {
        ...base.symbol.chartTypeOptions,
        ...(symbolPatch.chartTypeOptions ?? {}),
      },
    },
    statusLine: { ...base.statusLine, ...(patch.statusLine ?? {}) },
    scales: { ...base.scales, ...(patch.scales ?? {}) },
    margins: { ...base.margins, ...(patch.margins ?? {}) },
    viewport: { ...base.viewport, ...(patch.viewport ?? {}) },
    trading: { ...base.trading, ...(patch.trading ?? {}) },
    alerts: { ...base.alerts, ...(patch.alerts ?? {}) },
    events: { ...base.events, ...(patch.events ?? {}) },
  };
}

function colorOr<T extends string>(override: string | null, fallback: T): string {
  return override && override.length ? override : fallback;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveChartTheme(base: ChartTheme, settings: ChartSettings): ChartTheme {
  const appearance = settings.appearance;
  const symbol = settings.symbol;
  const bodyUp = colorOr(symbol.up, colorOr(appearance.candleUp, base.up));
  const bodyDown = colorOr(symbol.down, colorOr(appearance.candleDown, base.down));
  const wickUp = colorOr(symbol.wickUp, colorOr(appearance.wickUp, bodyUp));
  const wickDown = colorOr(symbol.wickDown, colorOr(appearance.wickDown, bodyDown));
  const priceLineVisible = appearance.lastPriceVisible && symbol.priceLineVisible;
  const lastPriceLabelVisible = appearance.lastPriceVisible && symbol.lastPriceLabelVisible;
  return {
    ...base,
    bg: colorOr(appearance.background, base.bg),
    pane: colorOr(appearance.paneBackground, base.pane),
    axis: colorOr(appearance.axisBackground, base.axis),
    grid: appearance.gridVisible ? colorOr(appearance.gridColor, base.grid) : "rgba(0,0,0,0)",
    separator: colorOr(appearance.axisLineColor, base.separator),
    muted: colorOr(appearance.axisTextColor, base.muted),
    candleUp: bodyUp,
    candleDown: bodyDown,
    wickUp,
    wickDown,
    crosshair: colorOr(appearance.crosshairColor, base.crosshair),
    lastPriceVisible: appearance.lastPriceVisible,
    lastPriceColor: appearance.lastPriceColor ?? undefined,
    watermarkVisible: appearance.watermarkVisible,
    gridVisible: appearance.gridVisible,
    gridStyle: appearance.gridStyle,
    crosshairStyle: appearance.crosshairStyle,
    // Symbol/chart-type appearance.
    symbolUp: bodyUp,
    symbolDown: bodyDown,
    borderUp: colorOr(symbol.borderUp, bodyUp),
    borderDown: colorOr(symbol.borderDown, bodyDown),
    candleBodyVisible: symbol.bodyVisible,
    candleBorderVisible: symbol.borderVisible,
    candleWickVisible: symbol.wickVisible,
    candleBorderWidth: Math.max(0.5, symbol.borderWidth),
    candleHollowUp: symbol.hollowUp,
    candleHollowDown: symbol.hollowDown,
    priceLineVisible,
    lastPriceLabelVisible,
    lineColor: colorOr(symbol.lineColor, base.series),
    seriesLineWidth: Math.max(0.5, symbol.lineWidth),
    seriesLineStyle: symbol.lineStyle,
    seriesFillVisible: symbol.fillVisible,
    seriesFillOpacity: clamp01(symbol.fillOpacity),
    barWidth: symbol.barWidth,
    barOpacity: clamp01(symbol.barOpacity),
    barBorderVisible: symbol.barBorderVisible,
    barBorderWidth: Math.max(0.5, symbol.barBorderWidth),
    // Canvas / scales / alerts.
    crosshairVisible: appearance.crosshairVisible,
    crosshairLabelBackground: colorOr(appearance.crosshairLabelBackground, base.crosshairBg),
    gridHorizontalVisible: settings.scales.gridHorizontal,
    gridVerticalVisible: settings.scales.gridVertical,
    watermarkColor: colorOr(appearance.watermarkColor, base.text),
    watermarkOpacity: clamp01(appearance.watermarkOpacity),
    alertLinesVisible: settings.alerts.showAlertLines,
    alertLabelsVisible: settings.alerts.showAlertLabels,
    alertLineColor: colorOr(settings.alerts.alertLineColor, base.accent),
    alertLineStyle: settings.alerts.alertLineStyle,
  };
}

export function chartSymbolFamily(chartType: ChartType): ChartSymbolFamily {
  switch (chartType) {
    case "candle":
    case "candle-volume":
    case "hollow":
    case "renko":
    case "heikin-ashi":
      return "candle";
    case "ohlc":
    case "hlc":
    case "classic-hlc":
    case "high-low":
      return "bar";
    case "columns":
    case "line-break":
      return "columns";
    case "area":
    case "hlc-area":
    case "drawdown":
      return "area";
    case "baseline":
      return "baseline";
    case "point-figure":
      return "point";
    default:
      return "line";
  }
}

export interface ChartSymbolPresetDefinition {
  id: string;
  label: string;
  family: ChartSymbolFamily;
  patch: Partial<ChartSymbolSettings>;
}

const CANDLE_PRESETS: ChartSymbolPresetDefinition[] = [
  {
    id: "classic",
    label: "Classic",
    family: "candle",
    patch: {
      borderVisible: false,
      bodyVisible: true,
      wickVisible: true,
      borderWidth: 1,
      hollowUp: false,
      hollowDown: false,
    },
  },
  {
    id: "hollow-rise",
    label: "Hollow rise",
    family: "candle",
    patch: { borderVisible: true, borderWidth: 1, hollowUp: true, hollowDown: false },
  },
  {
    id: "outlined",
    label: "Outlined",
    family: "candle",
    patch: { borderVisible: true, borderWidth: 1, hollowUp: false, hollowDown: false },
  },
  {
    id: "compact",
    label: "Compact",
    family: "candle",
    patch: { borderVisible: false, bodyVisible: true, wickVisible: false },
  },
];

const BAR_PRESETS: ChartSymbolPresetDefinition[] = [
  {
    id: "classic",
    label: "Classic",
    family: "bar",
    patch: { barWidth: "normal", barOpacity: 1 },
  },
  { id: "thin", label: "Thin", family: "bar", patch: { barWidth: "thin", barOpacity: 0.85 } },
  { id: "thick", label: "Thick", family: "bar", patch: { barWidth: "thick", barOpacity: 1 } },
];

const LINE_PRESETS: ChartSymbolPresetDefinition[] = [
  { id: "classic", label: "Classic", family: "line", patch: { lineWidth: 1.7, lineStyle: "solid" } },
  { id: "bold", label: "Bold", family: "line", patch: { lineWidth: 3, lineStyle: "solid" } },
  { id: "dashed", label: "Dashed", family: "line", patch: { lineWidth: 1.7, lineStyle: "dashed" } },
];

const AREA_PRESETS: ChartSymbolPresetDefinition[] = [
  {
    id: "classic",
    label: "Classic",
    family: "area",
    patch: { lineWidth: 1.7, lineStyle: "solid", fillVisible: true, fillOpacity: 1 },
  },
  {
    id: "soft",
    label: "Soft fill",
    family: "area",
    patch: { lineWidth: 1.7, fillVisible: true, fillOpacity: 0.45 },
  },
  { id: "no-fill", label: "No fill", family: "area", patch: { fillVisible: false } },
  { id: "bold", label: "Bold", family: "area", patch: { lineWidth: 3, fillVisible: true, fillOpacity: 1 } },
];

const COLUMN_PRESETS: ChartSymbolPresetDefinition[] = [
  {
    id: "classic",
    label: "Classic",
    family: "columns",
    patch: { barWidth: "normal", barOpacity: 1, barBorderVisible: false, barBorderWidth: 1 },
  },
  {
    id: "thin",
    label: "Thin",
    family: "columns",
    patch: { barWidth: "thin", barOpacity: 0.9, barBorderVisible: false },
  },
  {
    id: "outlined",
    label: "Outlined",
    family: "columns",
    patch: { barWidth: "normal", barOpacity: 1, barBorderVisible: true, barBorderWidth: 1 },
  },
];

const BASELINE_PRESETS: ChartSymbolPresetDefinition[] = [
  { id: "classic", label: "Classic", family: "baseline", patch: { lineWidth: 1.7, fillVisible: true, fillOpacity: 1 } },
  { id: "no-fill", label: "Line only", family: "baseline", patch: { fillVisible: false } },
  { id: "bold", label: "Bold", family: "baseline", patch: { lineWidth: 3 } },
];

const POINT_PRESETS: ChartSymbolPresetDefinition[] = [
  { id: "classic", label: "Classic", family: "point", patch: { barWidth: "normal", barOpacity: 1 } },
  { id: "compact", label: "Compact", family: "point", patch: { barWidth: "thin", barOpacity: 0.85 } },
];

export const CHART_SYMBOL_PRESETS: readonly ChartSymbolPresetDefinition[] = [
  ...CANDLE_PRESETS,
  ...BAR_PRESETS,
  ...LINE_PRESETS,
  ...AREA_PRESETS,
  ...COLUMN_PRESETS,
  ...BASELINE_PRESETS,
  ...POINT_PRESETS,
];

export function symbolPresetsForChartType(chartType: ChartType): readonly ChartSymbolPresetDefinition[] {
  const family = chartSymbolFamily(chartType);
  const familyPresets = CHART_SYMBOL_PRESETS.filter((preset) => preset.family === family);
  return familyPresets.length ? familyPresets : LINE_PRESETS;
}

export function applyChartSymbolPreset(
  settings: ChartSymbolSettings,
  chartType: ChartType,
  presetId: string,
): ChartSymbolSettings {
  const preset = symbolPresetsForChartType(chartType).find((item) => item.id === presetId);
  if (!preset) return { ...settings, preset: "default" };
  return {
    ...settings,
    ...preset.patch,
    chartTypeOptions: { ...settings.chartTypeOptions },
    preset: preset.id,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length ? value : null;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length ? value : fallback;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function styleOr(value: unknown, fallback: GridStyle): GridStyle {
  return value === "solid" || value === "dashed" || value === "dotted" ? value : fallback;
}

function barWidthOr(value: unknown, fallback: BarWidthStyle): BarWidthStyle {
  return value === "thin" || value === "normal" || value === "thick" ? value : fallback;
}

function modeOr(value: unknown, fallback: PriceScaleMode): PriceScaleMode {
  return value === "linear" || value === "log" || value === "percent" ? value : fallback;
}

function positiveOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function finiteOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseChartTypeOptions(value: unknown): ChartTypeOptions {
  if (!isRecord(value)) return {};
  const options: ChartTypeOptions = {};
  const brick = positiveOrUndefined(value.renkoBrickSize);
  const baseline = finiteOrUndefined(value.baselinePrice);
  const lines = positiveOrUndefined(value.lineBreakLines);
  const reversal = positiveOrUndefined(value.kagiReversal);
  const box = positiveOrUndefined(value.pointFigureBoxSize);
  const pointReversal = positiveOrUndefined(value.pointFigureReversal);
  if (brick != null) options.renkoBrickSize = brick;
  if (baseline != null) options.baselinePrice = baseline;
  if (lines != null) options.lineBreakLines = Math.max(1, Math.round(lines));
  if (reversal != null) options.kagiReversal = reversal;
  if (box != null) options.pointFigureBoxSize = box;
  if (pointReversal != null) options.pointFigureReversal = Math.max(1, Math.round(pointReversal));
  return options;
}

/**
 * Parse an untrusted settings value (a chart document or a host payload) into a
 * complete settings object. Unknown fields are dropped and invalid values fall
 * back to defaults. This is the single normalization path used by documents.
 */
export function normalizeChartSettings(value: unknown): ChartSettings {
  const root = isRecord(value) ? value : {};
  const appearance = isRecord(root.appearance) ? root.appearance : {};
  const interaction = isRecord(root.interaction) ? root.interaction : {};
  const symbol = isRecord(root.symbol) ? root.symbol : {};
  const statusLine = isRecord(root.statusLine) ? root.statusLine : {};
  const scales = isRecord(root.scales) ? root.scales : {};
  const margins = isRecord(root.margins) ? root.margins : {};
  const viewport = isRecord(root.viewport) ? root.viewport : {};
  const trading = isRecord(root.trading) ? root.trading : {};
  const alerts = isRecord(root.alerts) ? root.alerts : {};
  const events = isRecord(root.events) ? root.events : {};
  const defaults = DEFAULT_CHART_SETTINGS;

  return {
    appearance: {
      background: stringOrNull(appearance.background),
      paneBackground: stringOrNull(appearance.paneBackground),
      axisBackground: stringOrNull(appearance.axisBackground),
      gridColor: stringOrNull(appearance.gridColor),
      gridVisible: booleanOr(appearance.gridVisible, defaults.appearance.gridVisible),
      gridStyle: styleOr(appearance.gridStyle, defaults.appearance.gridStyle),
      axisTextColor: stringOrNull(appearance.axisTextColor),
      axisLineColor: stringOrNull(appearance.axisLineColor),
      candleUp: stringOrNull(appearance.candleUp),
      candleDown: stringOrNull(appearance.candleDown),
      wickUp: stringOrNull(appearance.wickUp),
      wickDown: stringOrNull(appearance.wickDown),
      crosshairColor: stringOrNull(appearance.crosshairColor),
      crosshairStyle: styleOr(appearance.crosshairStyle, defaults.appearance.crosshairStyle),
      crosshairVisible: booleanOr(appearance.crosshairVisible, defaults.appearance.crosshairVisible),
      crosshairLabelBackground: stringOrNull(appearance.crosshairLabelBackground),
      lastPriceVisible: booleanOr(appearance.lastPriceVisible, defaults.appearance.lastPriceVisible),
      lastPriceColor: stringOrNull(appearance.lastPriceColor),
      watermarkVisible: booleanOr(appearance.watermarkVisible, defaults.appearance.watermarkVisible),
      watermarkColor: stringOrNull(appearance.watermarkColor),
      watermarkOpacity: clamp01(numberOr(appearance.watermarkOpacity, defaults.appearance.watermarkOpacity)),
    },
    interaction: {
      wheelMode: interaction.wheelMode === "pan" ? "pan" : "zoom",
      momentum: booleanOr(interaction.momentum, defaults.interaction.momentum),
    },
    symbol: {
      preset: stringOr(symbol.preset, defaults.symbol.preset),
      up: stringOrNull(symbol.up),
      down: stringOrNull(symbol.down),
      borderUp: stringOrNull(symbol.borderUp),
      borderDown: stringOrNull(symbol.borderDown),
      wickUp: stringOrNull(symbol.wickUp),
      wickDown: stringOrNull(symbol.wickDown),
      bodyVisible: booleanOr(symbol.bodyVisible, defaults.symbol.bodyVisible),
      borderVisible: booleanOr(symbol.borderVisible, defaults.symbol.borderVisible),
      wickVisible: booleanOr(symbol.wickVisible, defaults.symbol.wickVisible),
      borderWidth: Math.max(0.5, numberOr(symbol.borderWidth, defaults.symbol.borderWidth)),
      hollowUp: booleanOr(symbol.hollowUp, defaults.symbol.hollowUp),
      hollowDown: booleanOr(symbol.hollowDown, defaults.symbol.hollowDown),
      priceLineVisible: booleanOr(symbol.priceLineVisible, defaults.symbol.priceLineVisible),
      lastPriceLabelVisible: booleanOr(symbol.lastPriceLabelVisible, defaults.symbol.lastPriceLabelVisible),
      lineColor: stringOrNull(symbol.lineColor),
      lineWidth: Math.max(0.5, numberOr(symbol.lineWidth, defaults.symbol.lineWidth)),
      lineStyle: styleOr(symbol.lineStyle, defaults.symbol.lineStyle),
      fillVisible: booleanOr(symbol.fillVisible, defaults.symbol.fillVisible),
      fillOpacity: clamp01(numberOr(symbol.fillOpacity, defaults.symbol.fillOpacity)),
      barWidth: barWidthOr(symbol.barWidth, defaults.symbol.barWidth),
      barOpacity: clamp01(numberOr(symbol.barOpacity, defaults.symbol.barOpacity)),
      barBorderVisible: booleanOr(symbol.barBorderVisible, defaults.symbol.barBorderVisible),
      barBorderWidth: Math.max(0.5, numberOr(symbol.barBorderWidth, defaults.symbol.barBorderWidth)),
      chartTypeOptions: parseChartTypeOptions(symbol.chartTypeOptions),
    },
    statusLine: {
      visible: booleanOr(statusLine.visible, defaults.statusLine.visible),
      logo: booleanOr(statusLine.logo, defaults.statusLine.logo),
      title: booleanOr(statusLine.title, defaults.statusLine.title),
      titleMode: statusLine.titleMode === "description" ? "description" : "symbol",
      description: booleanOr(statusLine.description, defaults.statusLine.description),
      marketStatus: booleanOr(statusLine.marketStatus, defaults.statusLine.marketStatus),
      chartValues: booleanOr(statusLine.chartValues, defaults.statusLine.chartValues),
      barChange: booleanOr(statusLine.barChange, defaults.statusLine.barChange),
      volume: booleanOr(statusLine.volume, defaults.statusLine.volume),
      lastDayChange: booleanOr(statusLine.lastDayChange, defaults.statusLine.lastDayChange),
      buySell: booleanOr(statusLine.buySell, defaults.statusLine.buySell),
      indicatorTitles: booleanOr(statusLine.indicatorTitles, defaults.statusLine.indicatorTitles),
      indicatorInputs: booleanOr(statusLine.indicatorInputs, defaults.statusLine.indicatorInputs),
      indicatorValues: booleanOr(statusLine.indicatorValues, defaults.statusLine.indicatorValues),
      indicatorBackground: booleanOr(statusLine.indicatorBackground, defaults.statusLine.indicatorBackground),
    },
    scales: {
      mode: modeOr(scales.mode, defaults.scales.mode),
      gridHorizontal: booleanOr(scales.gridHorizontal, defaults.scales.gridHorizontal),
      gridVertical: booleanOr(scales.gridVertical, defaults.scales.gridVertical),
      countdown: booleanOr(scales.countdown, defaults.scales.countdown),
      sessionBreaks: booleanOr(scales.sessionBreaks, defaults.scales.sessionBreaks),
      lockPriceToBarRatio: booleanOr(scales.lockPriceToBarRatio, defaults.scales.lockPriceToBarRatio),
    },
    margins: {
      topPercent: clamp(
        numberOr(margins.topPercent, defaults.margins.topPercent),
        0,
        100,
      ),
      bottomPercent: clamp(
        numberOr(margins.bottomPercent, defaults.margins.bottomPercent),
        0,
        100,
      ),
      leftBars: Math.max(0, Math.round(numberOr(margins.leftBars, defaults.margins.leftBars))),
      rightBars: Math.max(0, Math.round(numberOr(margins.rightBars, defaults.margins.rightBars))),
      pastBars: clamp(
        Math.round(numberOr(margins.pastBars, defaults.margins.pastBars)),
        0,
        5000,
      ),
      futureBars: clamp(
        Math.round(numberOr(margins.futureBars, defaults.margins.futureBars)),
        0,
        5000,
      ),
    },
    viewport: {
      resetOnSymbolChange: booleanOr(
        viewport.resetOnSymbolChange,
        defaults.viewport.resetOnSymbolChange,
      ),
    },
    trading: {
      showPositions: booleanOr(trading.showPositions, defaults.trading.showPositions),
      showOrders: booleanOr(trading.showOrders, defaults.trading.showOrders),
      showExecutions: booleanOr(trading.showExecutions, defaults.trading.showExecutions),
      showAveragePriceLine: booleanOr(
        trading.showAveragePriceLine,
        defaults.trading.showAveragePriceLine,
      ),
    },
    alerts: {
      showAlertLines: booleanOr(alerts.showAlertLines, defaults.alerts.showAlertLines),
      showAlertLabels: booleanOr(alerts.showAlertLabels, defaults.alerts.showAlertLabels),
      alertLineColor: stringOrNull(alerts.alertLineColor),
      alertLineStyle: styleOr(alerts.alertLineStyle, defaults.alerts.alertLineStyle),
    },
    events: {
      showEarnings: booleanOr(events.showEarnings, defaults.events.showEarnings),
      showDividends: booleanOr(events.showDividends, defaults.events.showDividends),
      showSplits: booleanOr(events.showSplits, defaults.events.showSplits),
    },
  };
}
