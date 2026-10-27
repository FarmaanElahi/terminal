/**
 * Workspace state document schema, defaults, and defensive validation.
 *
 * Theme and replay are intentionally absent. The document is the only
 * persistence authority while a workspace is mounted, and every restore path
 * treats it as untrusted input.
 */

import { DEFAULT_CHART_SETTINGS, cloneChartSettings, normalizeChartSettings } from "../core/chart-settings.js";
import { isChartType } from "../core/chart-types.js";
import type { ChartTypeOptions } from "../core/chart-types.js";
import { DRAWING_DOCUMENT_VERSION, parseDrawingDocument } from "../core/drawings.js";
import type { DrawingDocument } from "../core/drawings.js";
import type { PaneLayoutState } from "../core/pane-layout.js";
import type { ChartType, Timeframe } from "../core/types.js";
import { formatTimeframe, parseTimeframe } from "../core/timeframe.js";
import type { ViewportSnapshot } from "../chart.js";
import type { DockPlacementState } from "./dock.js";
import type { StoredIndicator, StoredStudy } from "./indicator.js";

export const WORKSPACE_STATE_VERSION = 1 as const;

export interface WorkspaceLayout {
  /** 1..4. */
  rows: number;
  /** 1..4. */
  cols: number;
}

export interface WorkspaceSync {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  style: boolean;
  time: boolean;
}

/** Viewport state captured from a cell's chart. */
export type WorkspaceViewport = ViewportSnapshot;

/** Versioned drawing document owned by one cell. */
export type PersistedDrawingDocument = DrawingDocument;

export interface WorkspaceCellState {
  /** Durable identity, e.g. cell-1. */
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  settings: ReturnType<typeof cloneChartSettings>;
  chartTypeOptions: ChartTypeOptions;
  studies: StoredStudy[];
  drawings: PersistedDrawingDocument;
  paneLayout: PaneLayoutState | null;
  viewport: WorkspaceViewport | null;
  legendCollapsed?: boolean;
  ext?: Record<string, unknown>;
}

export interface WorkspaceState {
  version: typeof WORKSPACE_STATE_VERSION;
  layout: WorkspaceLayout;
  activeCellId: string;
  /** Live and dormant cell states. */
  cells: WorkspaceCellState[];
  sync: WorkspaceSync;
  chrome: {
    header: boolean;
  };
  docks: {
    left: DockPlacementState | null;
    right: DockPlacementState | null;
    bottom: DockPlacementState | null;
  };
  keymap: {
    overrides: Record<string, readonly string[]>;
  };
  favorites: {
    timeframes: Record<string, readonly string[]>;
  };
  ext?: Record<string, unknown>;
}

export interface WorkspaceStateDefaults {
  layout: WorkspaceLayout;
  header: boolean;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
}

export const DEFAULT_WORKSPACE_DEFAULTS: WorkspaceStateDefaults = {
  layout: { rows: 1, cols: 1 },
  header: true,
  symbol: "NVDA",
  timeframe: "1D",
  chartType: "candle",
};

export const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayout = { rows: 1, cols: 1 };

export const DEFAULT_WORKSPACE_SYNC: WorkspaceSync = {
  symbol: false,
  interval: false,
  crosshair: false,
  style: false,
  time: false,
};

export interface ParsedWorkspaceState {
  state: WorkspaceState;
  warnings: string[];
}

export function createDefaultCellState(
  id: string,
  defaults: WorkspaceStateDefaults = DEFAULT_WORKSPACE_DEFAULTS,
): WorkspaceCellState {
  return {
    id,
    symbol: defaults.symbol,
    timeframe: defaults.timeframe,
    chartType: defaults.chartType,
    settings: cloneChartSettings(DEFAULT_CHART_SETTINGS),
    chartTypeOptions: {},
    studies: [],
    drawings: { version: DRAWING_DOCUMENT_VERSION, byKey: {} },
    paneLayout: null,
    viewport: null,
  };
}

export function createDefaultWorkspaceState(
  defaults: WorkspaceStateDefaults = DEFAULT_WORKSPACE_DEFAULTS,
): WorkspaceState {
  const rows = clampGridSize(defaults.layout.rows);
  const cols = clampGridSize(defaults.layout.cols);
  const cells: WorkspaceCellState[] = [];
  for (let index = 0; index < rows * cols; index += 1) {
    cells.push(createDefaultCellState(`cell-${index + 1}`, defaults));
  }
  return {
    version: WORKSPACE_STATE_VERSION,
    layout: { rows, cols },
    activeCellId: cells[0]?.id ?? "cell-1",
    cells,
    sync: { ...DEFAULT_WORKSPACE_SYNC },
    chrome: { header: defaults.header },
    docks: { left: null, right: null, bottom: null },
    keymap: { overrides: {} },
    favorites: { timeframes: {} },
  };
}

export function cloneWorkspaceState(state: WorkspaceState): WorkspaceState {
  return JSON.parse(JSON.stringify(state)) as WorkspaceState;
}

export function serializeWorkspaceState(state: WorkspaceState): string {
  return JSON.stringify(state);
}

/** Parse a stored document. Returns null only when the document is unusable. */
export function parseWorkspaceState(raw: string | null | undefined): ParsedWorkspaceState | null {
  if (raw == null || raw.trim() === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  return normalizeWorkspaceState(value);
}

/** Normalize untrusted structural data, dropping invalid pieces with warnings. */
export function normalizeWorkspaceState(value: unknown): ParsedWorkspaceState | null {
  if (!isRecord(value) || value.version !== WORKSPACE_STATE_VERSION) return null;
  const warnings: string[] = [];

  const layout = normalizeLayout(value.layout, warnings);
  const cells = normalizeCells(value.cells, warnings);
  if (cells.length === 0) {
    warnings.push("No valid cells were found; the default workspace layout was created.");
    const fallback = createDefaultWorkspaceState({
      ...DEFAULT_WORKSPACE_DEFAULTS,
      layout: DEFAULT_WORKSPACE_LAYOUT,
    });
    return { state: fallback, warnings };
  }

  const activeCellId =
    typeof value.activeCellId === "string" && cells.some((cell) => cell.id === value.activeCellId)
      ? value.activeCellId
      : (cells[0]?.id ?? "cell-1");
  if (activeCellId !== value.activeCellId) {
    warnings.push("The stored active cell was invalid; the first valid cell was selected.");
  }

  return {
    state: {
      version: WORKSPACE_STATE_VERSION,
      layout,
      activeCellId,
      cells,
      sync: normalizeSync(value.sync),
      chrome: {
        header: isRecord(value.chrome) && typeof value.chrome.header === "boolean"
          ? value.chrome.header
          : true,
      },
      docks: normalizeDocks(value.docks),
      keymap: { overrides: normalizeKeymapOverrides(value.keymap) },
      favorites: { timeframes: normalizeFavorites(value.favorites) },
      ...(isJsonRecord(value.ext) ? { ext: copyJsonRecord(value.ext) } : {}),
    },
    warnings,
  };
}

function normalizeLayout(value: unknown, warnings: string[]): WorkspaceLayout {
  if (isRecord(value) && isGridSize(value.rows) && isGridSize(value.cols)) {
    return { rows: value.rows, cols: value.cols };
  }
  warnings.push("The stored layout was invalid; a 1x1 layout was used.");
  return { ...DEFAULT_WORKSPACE_LAYOUT };
}

function normalizeCells(value: unknown, warnings: string[]): WorkspaceCellState[] {
  if (!Array.isArray(value)) {
    if (value !== undefined) warnings.push("The stored cell list was invalid and was ignored.");
    return [];
  }
  const cells: WorkspaceCellState[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const cell = normalizeCell(raw, warnings);
    if (!cell || seen.has(cell.id)) continue;
    seen.add(cell.id);
    cells.push(cell);
  }
  return cells;
}

function normalizeCell(value: unknown, warnings: string[]): WorkspaceCellState | null {
  if (!isRecord(value)) {
    warnings.push("A malformed cell was dropped.");
    return null;
  }
  const id = typeof value.id === "string" ? value.id : "";
  if (!/^cell-(?:[1-9]|1[0-6])$/.test(id)) {
    warnings.push(`Cell "${id || "unknown"}" has an invalid id and was dropped.`);
    return null;
  }
  const symbol = typeof value.symbol === "string" ? value.symbol.trim() : "";
  if (!symbol) {
    warnings.push(`Cell ${id} has no symbol and was dropped.`);
    return null;
  }
  const timeframe = parseTimeframe(value.timeframe);
  if (!timeframe) {
    warnings.push(`Cell ${id} has an invalid timeframe and was dropped.`);
    return null;
  }
  if (!isChartType(value.chartType)) {
    warnings.push(`Cell ${id} has an invalid chart type and was dropped.`);
    return null;
  }

  return {
    id,
    symbol,
    timeframe,
    chartType: value.chartType,
    settings: normalizeChartSettings(value.settings),
    chartTypeOptions: normalizeChartTypeOptions(value.chartTypeOptions),
    studies: normalizeStudies(value.studies, id, warnings),
    drawings: normalizeDrawings(value.drawings, id, warnings),
    paneLayout: normalizePaneLayout(value.paneLayout),
    viewport: normalizeViewport(value.viewport),
    ...(typeof value.legendCollapsed === "boolean"
      ? { legendCollapsed: value.legendCollapsed }
      : {}),
    ...(isJsonRecord(value.ext) ? { ext: copyJsonRecord(value.ext) } : {}),
  };
}

function normalizeChartTypeOptions(value: unknown): ChartTypeOptions {
  if (!isRecord(value)) return {};
  const options: ChartTypeOptions = {};
  for (const key of [
    "renkoBrickSize",
    "baselinePrice",
    "lineBreakLines",
    "kagiReversal",
    "pointFigureBoxSize",
    "pointFigureReversal",
  ] as const) {
    const candidate = value[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) options[key] = candidate;
  }
  return options;
}

function normalizeStudies(value: unknown, cellId: string, warnings: string[]): StoredStudy[] {
  if (!Array.isArray(value)) return [];
  const studies: StoredStudy[] = [];
  for (const raw of value) {
    const study = normalizeStoredIndicator(raw);
    if (!study) {
      warnings.push(`Cell ${cellId} contained a malformed study that was dropped.`);
      continue;
    }
    studies.push(study);
  }
  return studies;
}

function normalizeStoredIndicator(value: unknown): StoredIndicator | null {
  if (!isRecord(value)) return null;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const name = typeof value.name === "string" ? value.name : "";
  if (!id || !name) return null;
  if (value.kind !== "native" && value.kind !== "script") return null;
  if (value.kind === "script" && typeof value.scriptId !== "string") return null;
  if (!isRecord(value.inputs)) return null;
  return {
    id,
    kind: value.kind,
    ...(typeof value.type === "string" ? { type: value.type } : {}),
    ...(typeof value.scriptId === "string" ? { scriptId: value.scriptId } : {}),
    ...(typeof value.scriptVersion === "string" ? { scriptVersion: value.scriptVersion } : {}),
    name,
    inputs: copyJsonRecord(value.inputs),
    visible: value.visible !== false,
    paneId: typeof value.paneId === "string" ? value.paneId : null,
    scaleId: typeof value.scaleId === "string" ? value.scaleId : null,
    ...(isJsonRecord(value.plots) ? { plots: copyJsonRecord(value.plots) } : {}),
    ...(isJsonRecord(value.config) ? { config: copyJsonRecord(value.config) } : {}),
  };
}

function normalizeDrawings(
  value: unknown,
  cellId: string,
  warnings: string[],
): PersistedDrawingDocument {
  if (value !== undefined) {
    try {
      const parsed = parseDrawingDocument(JSON.stringify(value));
      if (parsed) return parsed;
    } catch {
      // Fall through to the warning and empty document.
    }
    warnings.push(`Cell ${cellId} contained a malformed drawing document that was reset.`);
  }
  return { version: DRAWING_DOCUMENT_VERSION, byKey: {} };
}

function normalizePaneLayout(value: unknown): PaneLayoutState | null {
  if (!isRecord(value) || !Array.isArray(value.panes)) return null;
  return JSON.parse(JSON.stringify(value)) as PaneLayoutState;
}

function normalizeViewport(value: unknown): WorkspaceViewport | null {
  if (!isRecord(value)) return null;
  const fields = ["from", "to", "barSpacing", "firstBar", "rightOffset"] as const;
  for (const field of fields) {
    if (typeof value[field] !== "number" || !Number.isFinite(value[field])) return null;
  }
  return {
    from: value.from as number,
    to: value.to as number,
    barSpacing: value.barSpacing as number,
    firstBar: value.firstBar as number,
    rightOffset: value.rightOffset as number,
  };
}

function normalizeSync(value: unknown): WorkspaceSync {
  const source = isRecord(value) ? value : {};
  return {
    symbol: source.symbol === true,
    interval: source.interval === true,
    crosshair: source.crosshair === true,
    style: source.style === true,
    time: source.time === true,
  };
}

function normalizeDocks(value: unknown) {
  const source = isRecord(value) ? value : {};
  return {
    left: normalizeDockPlacement(source.left),
    right: normalizeDockPlacement(source.right),
    bottom: normalizeDockPlacement(source.bottom),
  };
}

function normalizeDockPlacement(value: unknown): DockPlacementState | null {
  if (!isRecord(value)) return null;
  return {
    openId: typeof value.openId === "string" && value.openId ? value.openId : null,
    size: typeof value.size === "number" && Number.isFinite(value.size) && value.size > 0
      ? value.size
      : null,
    pinned: value.pinned === true,
  };
}

function normalizeKeymapOverrides(value: unknown): Record<string, readonly string[]> {
  if (!isRecord(value) || !isRecord(value.overrides)) return {};
  const overrides: Record<string, readonly string[]> = {};
  for (const [id, keys] of Object.entries(value.overrides)) {
    if (!id || !Array.isArray(keys)) continue;
    const normalized = keys.filter(
      (key): key is string => typeof key === "string" && key.trim().length > 0,
    );
    if (normalized.length > 0) overrides[id] = normalized;
  }
  return overrides;
}

function normalizeFavorites(value: unknown): Record<string, readonly string[]> {
  if (!isRecord(value) || !isRecord(value.timeframes)) return {};
  const favorites: Record<string, readonly string[]> = {};
  for (const [key, values] of Object.entries(value.timeframes)) {
    if (!key || !Array.isArray(values)) continue;
    const normalized: string[] = [];
    for (const candidate of values) {
      const timeframe = parseTimeframe(candidate);
      if (!timeframe) continue;
      const formatted = formatTimeframe(timeframe);
      if (!normalized.includes(formatted)) normalized.push(formatted);
    }
    favorites[key] = normalized;
  }
  return favorites;
}

export function isGridSize(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 4;
}

export function clampGridSize(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(4, Math.trunc(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  try {
    JSON.stringify(value);
    return true;
  } catch {
    return false;
  }
}

function copyJsonRecord(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}
