/** Versioned chart document/template persistence. Pure validation and migration. */

import type { ChartType, Drawing, Timeframe } from "./types.js";
import { isChartType } from "./chart-types.js";
import type { ChartSettings } from "./chart-settings.js";
import { DEFAULT_CHART_SETTINGS, mergeChartSettings } from "./chart-settings.js";
import type { StudyInputValue, StudyInstance, StudyPlotStyleOverride } from "./study-types.js";

export interface CompareDocument {
  id: string;
  symbol: string;
  normalization: "percent" | "price" | "difference";
  color: string;
}

export interface ChartDocumentV1 {
  version: 1;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: string;
  studies: StudyInstance[];
  drawings: Record<string, Drawing[]>;
  compare: CompareDocument[];
  settings: ChartSettings;
  createdAt: number;
}

export interface ChartDocumentInput {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: string;
  studies?: readonly StudyInstance[];
  drawings?: Record<string, readonly Drawing[]>;
  compare?: readonly CompareDocument[];
  settings?: ChartSettings;
  createdAt?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDrawing(value: unknown): value is Drawing {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && typeof value.type === "string" && Array.isArray(value.points);
}

export function createChartDocument(input: ChartDocumentInput): ChartDocumentV1 {
  const drawings: Record<string, Drawing[]> = {};
  for (const [key, values] of Object.entries(input.drawings ?? {})) {
    drawings[key] = values.map((drawing) => ({
      ...drawing,
      points: drawing.points.map((point) => ({ ...point })),
    }));
  }
  return {
    version: 1,
    symbol: input.symbol,
    timeframe: input.timeframe,
    chartType: input.chartType,
    theme: input.theme,
    studies: (input.studies ?? []).map((instance) => ({
      ...instance,
      inputs: { ...instance.inputs },
      ...(instance.plots ? { plots: { ...instance.plots } } : {}),
    })),
    drawings,
    compare: (input.compare ?? []).map((item) => ({ ...item })),
    settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, input.settings ?? {}),
    createdAt: input.createdAt ?? Date.now(),
  };
}

export function serializeChartDocument(document: ChartDocumentV1): string {
  return JSON.stringify(document);
}

function parseStudy(value: unknown): StudyInstance | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.type !== "string") return null;
  if (!isRecord(value.inputs)) return null;
  const inputs: Record<string, StudyInputValue> = {};
  for (const [key, input] of Object.entries(value.inputs)) {
    if (input == null || typeof input === "number" || typeof input === "string" || typeof input === "boolean") {
      inputs[key] = input ?? null;
    }
  }
  return {
    id: value.id,
    type: value.type,
    inputs,
    ...(typeof value.visible === "boolean" ? { visible: value.visible } : {}),
    ...(value.pane === "main" || value.pane === "separate" || value.pane === "auto" ? { pane: value.pane } : {}),
    ...(value.scale === "price" || value.scale === "percent" || value.scale === "bounded" || value.scale === "volume"
      ? { scale: value.scale }
      : {}),
    ...(isRecord(value.plots) ? { plots: value.plots as Record<string, StudyPlotStyleOverride> } : {}),
  };
}

function parseDrawingBucket(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isDrawing).map((drawing) => ({
    ...drawing,
    points: drawing.points.map((point) => ({ ...point })),
  }));
}

function parseSettings(value: unknown): ChartSettings {
  if (!isRecord(value)) return mergeChartSettings(DEFAULT_CHART_SETTINGS, {});
  const appearance = isRecord(value.appearance) ? value.appearance : {};
  const interaction = isRecord(value.interaction) ? value.interaction : {};
  const stringOrNull = (input: unknown): string | null => (typeof input === "string" ? input : null);
  const booleanOr = (input: unknown, fallback: boolean): boolean => (typeof input === "boolean" ? input : fallback);
  const numberOr = (input: unknown, fallback: number): number =>
    typeof input === "number" && Number.isFinite(input) ? input : fallback;
  const styleOr = (input: unknown, fallback: "solid" | "dashed" | "dotted"): "solid" | "dashed" | "dotted" =>
    input === "solid" || input === "dashed" || input === "dotted" ? input : fallback;
  return {
    appearance: {
      background: stringOrNull(appearance.background),
      paneBackground: stringOrNull(appearance.paneBackground),
      axisBackground: stringOrNull(appearance.axisBackground),
      gridColor: stringOrNull(appearance.gridColor),
      gridVisible: booleanOr(appearance.gridVisible, true),
      gridStyle: styleOr(appearance.gridStyle, "solid"),
      axisTextColor: stringOrNull(appearance.axisTextColor),
      axisLineColor: stringOrNull(appearance.axisLineColor),
      candleUp: stringOrNull(appearance.candleUp),
      candleDown: stringOrNull(appearance.candleDown),
      wickUp: stringOrNull(appearance.wickUp),
      wickDown: stringOrNull(appearance.wickDown),
      volumeUp: stringOrNull(appearance.volumeUp),
      volumeDown: stringOrNull(appearance.volumeDown),
      volumeOpacity: numberOr(appearance.volumeOpacity, 1),
      crosshairColor: stringOrNull(appearance.crosshairColor),
      crosshairStyle: styleOr(appearance.crosshairStyle, "dashed"),
      lastPriceVisible: booleanOr(appearance.lastPriceVisible, true),
      lastPriceColor: stringOrNull(appearance.lastPriceColor),
      watermarkVisible: booleanOr(appearance.watermarkVisible, true),
    },
    interaction: {
      wheelMode: interaction.wheelMode === "pan" ? "pan" : "zoom",
      momentum: booleanOr(interaction.momentum, true),
    },
  };
}

/** Parse v1 and migrate a small v0 shape used by early drawing-only exports. */
export function parseChartDocument(raw: string | null): ChartDocumentV1 | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.version === 1) {
      if (typeof parsed.symbol !== "string" || typeof parsed.timeframe !== "string" || typeof parsed.chartType !== "string") {
        return null;
      }
      if (parsed.timeframe !== "1D" && parsed.timeframe !== "1W" && parsed.timeframe !== "1M") return null;
      if (!isChartType(parsed.chartType)) return null;
      const studies = Array.isArray(parsed.studies)
        ? parsed.studies.map(parseStudy).filter((study): study is StudyInstance => study !== null)
        : [];
      const drawings: Record<string, Drawing[]> = {};
      if (isRecord(parsed.drawings)) {
        for (const [key, value] of Object.entries(parsed.drawings)) {
          const bucket = parseDrawingBucket(value);
          if (bucket.length) drawings[key] = bucket;
        }
      }
      const compare = Array.isArray(parsed.compare)
        ? parsed.compare.filter((item): item is CompareDocument => {
            if (!isRecord(item)) return false;
            return typeof item.id === "string" && typeof item.symbol === "string";
          }).map((item) => {
            const normalization: CompareDocument["normalization"] =
              item.normalization === "price" || item.normalization === "difference"
                ? item.normalization
                : "percent";
            return {
              id: item.id,
              symbol: item.symbol,
              normalization,
              color: typeof item.color === "string" ? item.color : "#7DA9D8",
            };
          })
        : [];
      return {
        version: 1,
        symbol: parsed.symbol,
        timeframe: parsed.timeframe as Timeframe,
        chartType: parsed.chartType as ChartType,
        theme: typeof parsed.theme === "string" ? parsed.theme : "dark",
        studies,
        drawings,
        compare,
        settings: parseSettings(parsed.settings),
        createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      };
    }
    // v0: drawing-only document { version: 0|undefined, byKey: {...} }
    if (isRecord(parsed.byKey)) {
      const drawings: Record<string, Drawing[]> = {};
      for (const [key, value] of Object.entries(parsed.byKey)) {
        const bucket = parseDrawingBucket(value);
        if (bucket.length) drawings[key] = bucket;
      }
      return {
        version: 1,
        symbol: typeof parsed.symbol === "string" ? parsed.symbol : "NVDA",
        timeframe: parsed.timeframe === "1W" || parsed.timeframe === "1M" ? parsed.timeframe : "1D",
        chartType: typeof parsed.chartType === "string" ? (parsed.chartType as ChartType) : "candle",
        theme: typeof parsed.theme === "string" ? parsed.theme : "dark",
        studies: [],
        drawings,
        compare: [],
        settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, {}),
        createdAt: Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}
