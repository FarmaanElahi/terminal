/** Versioned chart document/template persistence. Pure validation and migration. */

import type { ChartType, Drawing, Timeframe } from "./types.js";
import { migrateLegacyDrawingPoints } from "./drawings.js";
import { isChartType } from "./chart-types.js";
import { formatTimeframe, parseTimeframe } from "./timeframe.js";
import type { ChartSettings } from "./chart-settings.js";
import { DEFAULT_CHART_SETTINGS, mergeChartSettings, normalizeChartSettings } from "./chart-settings.js";
import type { StudyInputValue, StudyInstance, StudyPlotStyleOverride } from "./study-types.js";
import type { PaneLayoutState } from "./pane-layout.js";
import { parsePaneLayout } from "./pane-layout.js";
import { studyRegistry } from "./study-definitions.js";

export interface CompareDocument {
  id: string;
  symbol: string;
  normalization: "percent" | "price" | "difference";
  color: string;
  renderType?: "line" | "columns" | "ohlc" | "candle";
  paneId?: string;
  scaleId?: string;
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
  paneLayout: PaneLayoutState | null;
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
  paneLayout?: PaneLayoutState | null;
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
    timeframe: formatTimeframe(input.timeframe),
    chartType: input.chartType,
    theme: input.theme,
    studies: (input.studies ?? []).map((instance) => ({
      ...instance,
      inputs: { ...instance.inputs },
      ...(instance.plots ? { plots: { ...instance.plots } } : {}),
    })),
    drawings,
    compare: (input.compare ?? []).map((item) => ({
      ...item,
      ...(item.paneId ? { paneId: item.paneId } : {}),
      ...(item.scaleId ? { scaleId: item.scaleId } : {}),
    })),
    settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, input.settings ?? {}),
    paneLayout: input.paneLayout
      ? {
          version: 1,
          panes: input.paneLayout.panes.map((pane) => ({
            ...pane,
            studyIds: [...pane.studyIds],
            scales: pane.scales.map((scale) => ({ ...scale })),
          })),
        }
      : null,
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
    ...(typeof value.paneId === "string" && value.paneId.length <= 80 ? { paneId: value.paneId } : {}),
    ...(value.scaleId === null || (typeof value.scaleId === "string" && value.scaleId.length <= 80)
      ? { scaleId: value.scaleId as string | null }
      : {}),
    ...(typeof value.noScale === "boolean" ? { noScale: value.noScale } : {}),
    ...(value.precision === null || (typeof value.precision === "number" && Number.isFinite(value.precision))
      ? { precision: value.precision }
      : {}),
    ...(typeof value.labelsOnPriceScale === "boolean" ? { labelsOnPriceScale: value.labelsOnPriceScale } : {}),
    ...(typeof value.valuesInStatusLine === "boolean" ? { valuesInStatusLine: value.valuesInStatusLine } : {}),
    ...(typeof value.inputsInStatusLine === "boolean" ? { inputsInStatusLine: value.inputsInStatusLine } : {}),
    ...(isRecord(value.plots) ? { plots: value.plots as Record<string, StudyPlotStyleOverride> } : {}),
  };
}

function parseDrawingBucket(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isDrawing).map((drawing) => ({
    ...drawing,
    points: migrateLegacyDrawingPoints(drawing.type, drawing.points, 1),
  }));
}

function parseSettings(value: unknown): ChartSettings {
  return normalizeChartSettings(value);
}

/** Parse v1 and migrate a small v0 shape used by early drawing-only exports. */
export function parseChartDocument(raw: string | null): ChartDocumentV1 | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.version === 1) {
      if (typeof parsed.symbol !== "string" || typeof parsed.chartType !== "string") {
        return null;
      }
      const timeframe = parseTimeframe(parsed.timeframe);
      if (!timeframe) return null;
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
            const renderType: CompareDocument["renderType"] =
              item.renderType === "line" ||
              item.renderType === "columns" ||
              item.renderType === "ohlc" ||
              item.renderType === "candle"
                ? item.renderType
                : undefined;
            return {
              id: item.id,
              symbol: item.symbol,
              normalization,
              color: typeof item.color === "string" ? item.color : "#7DA9D8",
              ...(renderType ? { renderType } : {}),
              ...(typeof item.paneId === "string" ? { paneId: item.paneId } : {}),
              ...(typeof item.scaleId === "string" ? { scaleId: item.scaleId } : {}),
            };
          })
        : [];
      return {
        version: 1,
        symbol: parsed.symbol,
        timeframe,
        chartType: parsed.chartType as ChartType,
        theme: typeof parsed.theme === "string" ? parsed.theme : "dark",
        studies,
        drawings,
        compare,
        settings: parseSettings(parsed.settings),
        paneLayout: isRecord(parsed.paneLayout)
          ? parsePaneLayout(parsed.paneLayout, studies, (type) => studyRegistry.get(type))
          : null,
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
        timeframe: parseTimeframe(parsed.timeframe) ?? "1D",
        chartType: typeof parsed.chartType === "string" ? (parsed.chartType as ChartType) : "candle",
        theme: typeof parsed.theme === "string" ? parsed.theme : "dark",
        studies: [],
        drawings,
        compare: [],
        settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, {}),
        paneLayout: null,
        createdAt: Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}
