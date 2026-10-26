/** Versioned chart document/template persistence. Pure validation and migration. */

import type { ChartType, Drawing, Timeframe } from "./types.js";
import { migrateLegacyDrawingPoints } from "./drawings.js";
import { isChartType } from "./chart-types.js";
import { formatTimeframe, parseTimeframe } from "./timeframe.js";
import type { ChartSettings } from "./chart-settings.js";
import { DEFAULT_CHART_SETTINGS, mergeChartSettings, normalizeChartSettings } from "./chart-settings.js";
import type { StudyInstance } from "./study-types.js";
import type { ScriptReference } from "./script-engine.js";
import type { PaneLayoutState } from "./pane-layout.js";
import { parsePaneLayout } from "./pane-layout.js";
import { studyRegistry } from "./study-definitions.js";
import {
  instanceToPersistedStudy,
  parsePersistedStudyInstance,
  persistedStudyToInstance,
} from "./study-model/persistence.js";
import type { PersistedStudyInstance } from "./study-model/persistence.js";

export interface ChartDocumentV1 {
  version: 1;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: string;
  studies: PersistedStudyInstance[];
  drawings: Record<string, Drawing[]>;
  settings: ChartSettings;
  paneLayout: PaneLayoutState | null;
  createdAt: number;
}

export interface ChartDocumentInput {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: string;
  studies?: readonly (StudyInstance | PersistedStudyInstance)[];
  drawings?: Record<string, readonly Drawing[]>;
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
    studies: (input.studies ?? []).map((study) =>
      "definitionId" in study ? study : instanceToPersistedStudy(study)
    ),
    drawings,
    settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, input.settings ?? {}),
    paneLayout: input.paneLayout
      ? {
          version: 2,
          panes: input.paneLayout.panes.map((pane) => ({
            ...pane,
            studyIds: [...pane.studyIds],
            scales: pane.scales.map((scale) => ({
              ...scale,
              margins: { ...scale.margins },
              manualRange: scale.manualRange ? { ...scale.manualRange } : null,
            })),
            ...(pane.overlayScales
              ? {
                  overlayScales: Object.fromEntries(
                    Object.entries(pane.overlayScales).map(([key, scale]) => [key, {
                      ...scale,
                      margins: { ...scale.margins },
                      manualRange: scale.manualRange ? { ...scale.manualRange } : null,
                    }]),
                  ),
                }
              : {}),
          })),
        }
      : null,
    createdAt: input.createdAt ?? Date.now(),
  };
}

export function serializeChartDocument(document: ChartDocumentV1): string {
  return JSON.stringify(document);
}

function parseStudy(value: unknown): PersistedStudyInstance | null {
  try {
    return parsePersistedStudyInstance(value);
  } catch {
    return null;
  }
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

/** Parse the current chart document schema. Old schemas are rejected. */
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
        ? parsed.studies.map(parseStudy).filter((study): study is PersistedStudyInstance => study !== null)
        : [];
      const runtimeStudies = studies.map(persistedStudyToInstance);
      const drawings: Record<string, Drawing[]> = {};
      if (isRecord(parsed.drawings)) {
        for (const [key, value] of Object.entries(parsed.drawings)) {
          const bucket = parseDrawingBucket(value);
          if (bucket.length) drawings[key] = bucket;
        }
      }
      return {
        version: 1,
        symbol: parsed.symbol,
        timeframe,
        chartType: parsed.chartType as ChartType,
        theme: typeof parsed.theme === "string" ? parsed.theme : "dark",
        studies,
        drawings,
        settings: parseSettings(parsed.settings),
        paneLayout: isRecord(parsed.paneLayout)
          ? parsePaneLayout(parsed.paneLayout, runtimeStudies, (type) => studyRegistry.get(type))
          : null,
        createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}
