/**
 * Pure multi-chart workspace state.
 *
 * The workspace owns layout, per-cell chart configuration, active-cell identity
 * and synchronization flags. It has no DOM dependency so the shell can mount
 * `AtlasChart` instances around it and a host can persist the same snapshot.
 *
 * Synchronization is directional: only the active cell is an origin. Events
 * received from passive cells never fan out, which makes feedback loops
 * impossible even when a target applies a change asynchronously.
 */

import { isChartType } from "./chart-types.js";
import type { ChartTypeOptions } from "./chart-types.js";
import { DEFAULT_CHART_SETTINGS, cloneChartSettings, mergeChartSettings, normalizeChartSettings } from "./chart-settings.js";
import type { ChartSettings } from "./chart-settings.js";
import type { StudyInstance, StudyPlotStyleOverride } from "./study-types.js";
import type { PaneLayoutState } from "./pane-layout.js";
import type { CompareDocument } from "./document.js";
import type { ChartType, Drawing, PriceScaleMode, Timeframe } from "./types.js";
import { MIN_BAR_SPACING } from "./scale.js";
import { formatTimeframe, parseTimeframe, timeframeEquals } from "./timeframe.js";

export type WorkspaceLayoutId =
  | "1x1"
  | "1x2"
  | "1x3"
  | "2x2"
  | "2x3"
  | "1x4"
  | "2x4"
  | "3x3";

export type WorkspaceSyncKey =
  | "symbol"
  | "interval"
  | "chartType"
  | "crosshair"
  | "time"
  | "viewport"
  | "drawings";

export interface WorkspaceSyncFlags {
  symbol: boolean;
  interval: boolean;
  chartType: boolean;
  crosshair: boolean;
  time: boolean;
  viewport: boolean;
  drawings: boolean;
}

export interface WorkspaceLayoutPreset {
  id: WorkspaceLayoutId;
  label: string;
  shortLabel: string;
  columns: number;
  rows: number;
  /** Cell count for fixed presets. Flexible presets use a selectable count. */
  cells: number;
  flexible?: boolean;
  counts?: readonly number[];
}

export interface WorkspaceTracks {
  /** Normalized column weights (sum to 1). */
  columns: number[];
  /** Normalized row weights (sum to 1). */
  rows: number[];
}

export interface WorkspaceGridShape {
  columns: number;
  rows: number;
}

export interface WorkspaceViewport {
  firstBar: number;
  barSpacing: number;
  rightOffset: number;
  from?: number;
  to?: number;
}

export interface WorkspaceCellState {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: string;
  scaleMode: PriceScaleMode;
  chartTypeOptions: ChartTypeOptions;
  studyInstances: StudyInstance[];
  /** Compare overlays, rehydrated from the feed on mount. */
  compare: CompareDocument[];
  settings: ChartSettings;
  viewport: WorkspaceViewport | null;
  /** Per-cell pane order/heights/collapse/scales, persisted with the workspace. */
  paneLayout: PaneLayoutState | null;
  /** Per-cell inline legend collapse state, persisted with the workspace. */
  legendCollapsed: boolean;
}

export interface WorkspaceState {
  version: 1;
  layout: WorkspaceLayoutId;
  cells: WorkspaceCellState[];
  activeCellId: string;
  sync: WorkspaceSyncFlags;
  tracks: WorkspaceTracks;
}

export interface CreateWorkspaceOptions {
  defaultCell?: Partial<WorkspaceCellState>;
  count?: number;
}

export const WORKSPACE_STORAGE_VERSION = 1 as const;
export const WORKSPACE_TRACK_MINIMUM = 0.05;

export const WORKSPACE_LAYOUTS: readonly WorkspaceLayoutPreset[] = [
  { id: "1x1", label: "1 × 1", shortLabel: "Single", columns: 1, rows: 1, cells: 1 },
  { id: "1x2", label: "1 × 2", shortLabel: "Two", columns: 2, rows: 1, cells: 2 },
  { id: "1x3", label: "1 × 3", shortLabel: "Three", columns: 3, rows: 1, cells: 3 },
  { id: "2x2", label: "2 × 2", shortLabel: "Quad", columns: 2, rows: 2, cells: 4 },
  { id: "2x3", label: "2 × 3", shortLabel: "Six", columns: 3, rows: 2, cells: 6 },
  { id: "1x4", label: "1 × 4", shortLabel: "Four", columns: 4, rows: 1, cells: 4 },
  { id: "2x4", label: "2 × 4", shortLabel: "Eight", columns: 4, rows: 2, cells: 8 },
  {
    id: "3x3",
    label: "3 × 3 flex",
    shortLabel: "Flexible",
    columns: 3,
    rows: 3,
    cells: 5,
    flexible: true,
    counts: [5, 6, 7, 8, 9],
  },
];

export const DEFAULT_WORKSPACE_SYNC: WorkspaceSyncFlags = {
  symbol: false,
  interval: false,
  chartType: false,
  crosshair: false,
  time: false,
  viewport: false,
  drawings: false,
};

const DEFAULT_SYMBOLS = ["NVDA", "SPY", "AAPL", "MSFT"] as const;
const DEFAULT_TIMEFRAMES: readonly Timeframe[] = ["1D", "1D", "1W", "1M"];
const DEFAULT_TYPES: readonly ChartType[] = [
  "candle",
  "candle-volume",
  "line",
  "area",
  "hollow",
  "ohlc",
  "heikin-ashi",
  "baseline",
  "step",
];

const SCALE_MODES = new Set<PriceScaleMode>(["linear", "log", "percent"]);
const SYNC_KEYS: readonly WorkspaceSyncKey[] = [
  "symbol",
  "interval",
  "chartType",
  "crosshair",
  "time",
  "viewport",
  "drawings",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneStudy(instance: StudyInstance): StudyInstance {
  return {
    ...instance,
    inputs: { ...instance.inputs },
    ...(instance.plots
      ? {
          plots: Object.fromEntries(
            Object.entries(instance.plots).map(([key, value]) => [key, { ...value }]),
          ),
        }
      : {}),
  };
}

/**
 * New chart cells start clean apart from volume, which is an ordinary generic
 * study instance. Users add SMA/BB/RSI and other indicators from the library.
 */
export const DEFAULT_WORKSPACE_STUDIES: readonly StudyInstance[] = [
  {
    id: "volume-default",
    type: "volume",
    inputs: {},
    visible: true,
    pane: "main",
    scale: "volume",
  },
];

function cloneCell(cell: WorkspaceCellState): WorkspaceCellState {
  return {
    ...cell,
    timeframe: typeof cell.timeframe === "string" ? cell.timeframe : { ...cell.timeframe },
    chartTypeOptions: { ...cell.chartTypeOptions },
    studyInstances: cell.studyInstances.map(cloneStudy),
    compare: (cell.compare ?? []).map((item) => ({ ...item })),
    settings: cloneChartSettings(cell.settings),
    viewport: cell.viewport ? { ...cell.viewport } : null,
    paneLayout: cell.paneLayout
      ? {
          version: 1,
          panes: cell.paneLayout.panes.map((pane) => ({
            ...pane,
            studyIds: [...pane.studyIds],
            ...(pane.compareIds ? { compareIds: [...pane.compareIds] } : {}),
            scales: pane.scales.map((scale) => ({ ...scale })),
          })),
        }
      : null,
  };
}

export function workspaceLayout(id: string | null | undefined): WorkspaceLayoutPreset {
  return WORKSPACE_LAYOUTS.find((layout) => layout.id === id) ?? WORKSPACE_LAYOUTS[0]!;
}

export function isWorkspaceLayout(id: unknown): id is WorkspaceLayoutId {
  return typeof id === "string" && WORKSPACE_LAYOUTS.some((layout) => layout.id === id);
}

/** Visual grid shape for a layout and actual cell count. */
export function workspaceGridShape(layoutId: WorkspaceLayoutId, cellCount: number): WorkspaceGridShape {
  const layout = workspaceLayout(layoutId);
  const count = Math.max(1, Math.round(cellCount));
  return {
    columns: Math.max(1, layout.columns),
    rows: layout.flexible ? Math.max(1, Math.ceil(count / layout.columns)) : Math.max(1, layout.rows),
  };
}

export function equalTrackSizes(count: number): number[] {
  const length = Math.max(1, Math.round(count));
  return Array.from({ length }, () => 1 / length);
}

/**
 * Normalize arbitrary positive weights to fractions summing to one and enforce
 * a minimum fraction per track. When the minimum cannot fit all tracks, an
 * equal distribution is the only valid result.
 */
export function normalizeTrackSizes(
  sizes: readonly number[],
  count: number,
  minimum = WORKSPACE_TRACK_MINIMUM,
): number[] {
  const length = Math.max(1, Math.round(count));
  if (length === 1) return [1];
  const min = clamp(minimum, 0, 0.49);
  let result = Array.from({ length }, (_, index) => {
    const value = sizes[index];
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
  });
  const total = result.reduce((sum, value) => sum + value, 0);
  result = result.map((value) => value / total);
  if (min <= 0) return result;
  if (min * length >= 1 - 1e-9) return equalTrackSizes(length);

  for (let iteration = 0; iteration < 6; iteration += 1) {
    let deficit = 0;
    let freeTotal = 0;
    const below: number[] = [];
    for (let index = 0; index < length; index += 1) {
      const value = result[index] ?? 0;
      if (value < min - 1e-9) below.push(index);
      else freeTotal += value;
    }
    if (!below.length) break;
    for (const index of below) {
      deficit += min - (result[index] ?? 0);
      result[index] = min;
    }
    if (freeTotal <= deficit || freeTotal <= 1e-9) return equalTrackSizes(length);
    for (let index = 0; index < length; index += 1) {
      if (below.includes(index)) continue;
      result[index] = (result[index] ?? 0) * (1 - deficit / freeTotal);
    }
  }
  const sum = result.reduce((value, item) => value + item, 0);
  return sum > 0 ? result.map((value) => value / sum) : equalTrackSizes(length);
}

/**
 * Resize a track list while preserving leading weights (and their relative
 * ratios). Missing tracks inherit the average existing weight.
 */
export function reconcileTrackSizes(
  sizes: readonly number[] | null | undefined,
  count: number,
  minimum = WORKSPACE_TRACK_MINIMUM,
): number[] {
  const length = Math.max(1, Math.round(count));
  const source = Array.isArray(sizes) ? sizes : [];
  const weights = Array.from({ length }, (_, index) => {
    const value = source[index];
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  });
  const present = weights.filter((value): value is number => value != null);
  if (!present.length) return equalTrackSizes(length);
  const average = present.reduce((sum, value) => sum + value, 0) / present.length;
  return normalizeTrackSizes(
    weights.map((value) => value ?? average),
    length,
    minimum,
  );
}

/** Move one divider by a fraction of the available axis space. */
export function moveTrackBoundary(
  sizes: readonly number[],
  boundaryIndex: number,
  delta: number,
  minimum = WORKSPACE_TRACK_MINIMUM,
): number[] {
  const normalized = normalizeTrackSizes(sizes, sizes.length, minimum);
  if (!Number.isInteger(boundaryIndex) || boundaryIndex < 0 || boundaryIndex >= normalized.length - 1) {
    return normalized;
  }
  const min = clamp(minimum, 0, 0.49);
  const pair = (normalized[boundaryIndex] ?? 0) + (normalized[boundaryIndex + 1] ?? 0);
  if (pair <= min * 2 + 1e-9) return normalized;
  const next = [...normalized];
  const left = clamp((normalized[boundaryIndex] ?? 0) + (Number.isFinite(delta) ? delta : 0), min, pair - min);
  next[boundaryIndex] = left;
  next[boundaryIndex + 1] = pair - left;
  return next;
}

/** Reset only the two tracks around a divider to equal size. */
export function equalizeTrackBoundary(
  sizes: readonly number[],
  boundaryIndex: number,
  minimum = WORKSPACE_TRACK_MINIMUM,
): number[] {
  const normalized = normalizeTrackSizes(sizes, sizes.length, minimum);
  if (!Number.isInteger(boundaryIndex) || boundaryIndex < 0 || boundaryIndex >= normalized.length - 1) {
    return normalized;
  }
  const next = [...normalized];
  const pair = (normalized[boundaryIndex] ?? 0) + (normalized[boundaryIndex + 1] ?? 0);
  next[boundaryIndex] = pair / 2;
  next[boundaryIndex + 1] = pair / 2;
  return next;
}

export function setWorkspaceTrackSizes(
  state: WorkspaceState,
  axis: keyof WorkspaceTracks,
  sizes: readonly number[],
): WorkspaceState {
  const shape = workspaceGridShape(state.layout, state.cells.length);
  const count = axis === "columns" ? shape.columns : shape.rows;
  return {
    ...state,
    tracks: {
      ...state.tracks,
      [axis]: normalizeTrackSizes(sizes, count, WORKSPACE_TRACK_MINIMUM),
    },
  };
}

export function resetWorkspaceTrackSizes(state: WorkspaceState): WorkspaceState {
  const shape = workspaceGridShape(state.layout, state.cells.length);
  return {
    ...state,
    tracks: {
      columns: equalTrackSizes(shape.columns),
      rows: equalTrackSizes(shape.rows),
    },
  };
}

export function createCellState(index: number, overrides: Partial<WorkspaceCellState> = {}): WorkspaceCellState {
  const position = Math.max(0, index);
  const symbol = DEFAULT_SYMBOLS[position % DEFAULT_SYMBOLS.length] ?? "NVDA";
  const timeframe = DEFAULT_TIMEFRAMES[position % DEFAULT_TIMEFRAMES.length] ?? "1D";
  const chartType = DEFAULT_TYPES[position % DEFAULT_TYPES.length] ?? "candle";
  const base: WorkspaceCellState = {
    id: `cell-${position + 1}`,
    symbol,
    timeframe,
    chartType,
    theme: "dark",
    scaleMode: "linear",
    chartTypeOptions: {},
    studyInstances: [],
    compare: [],
    settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, {}),
    viewport: null,
    paneLayout: null,
    legendCollapsed: false,
  };
  const studies = overrides.studyInstances !== undefined ? overrides.studyInstances : DEFAULT_WORKSPACE_STUDIES;
  return {
    ...base,
    ...overrides,
    chartTypeOptions: { ...(overrides.chartTypeOptions ?? {}) },
    studyInstances: studies.map(cloneStudy),
    compare: (overrides.compare ?? []).map((item) => ({ ...item })),
    settings: mergeChartSettings(DEFAULT_CHART_SETTINGS, overrides.settings ?? {}),
    viewport: overrides.viewport ? { ...overrides.viewport } : null,
    paneLayout: overrides.paneLayout
      ? {
          version: 1,
          panes: overrides.paneLayout.panes.map((pane) => ({
            ...pane,
            studyIds: [...pane.studyIds],
            ...(pane.compareIds ? { compareIds: [...pane.compareIds] } : {}),
            scales: pane.scales.map((scale) => ({ ...scale })),
          })),
        }
      : null,
    legendCollapsed: overrides.legendCollapsed === true,
  };
}

export function createWorkspaceState(options: CreateWorkspaceOptions = {}): WorkspaceState {
  const count = clamp(Math.round(options.count ?? 1), 1, 9);
  const cells = Array.from({ length: count }, (_, index) =>
    createCellState(index, index === 0 ? options.defaultCell : {}),
  );
  const layout =
    count === 1 ? "1x1"
      : count === 2 ? "1x2"
        : count === 3 ? "1x3"
          : count === 4 ? "2x2"
            : count === 6 ? "2x3"
              : count === 8 ? "2x4"
                : "3x3";
  const shape = workspaceGridShape(layout, cells.length);
  return {
    version: WORKSPACE_STORAGE_VERSION,
    layout,
    cells,
    activeCellId: cells[0]?.id ?? "cell-1",
    sync: { ...DEFAULT_WORKSPACE_SYNC },
    tracks: {
      columns: equalTrackSizes(shape.columns),
      rows: equalTrackSizes(shape.rows),
    },
  };
}

/** Cell count for a preset, clamped to the flexible range when applicable. */
export function layoutCellCount(layout: WorkspaceLayoutPreset, requested?: number): number {
  if (!layout.flexible) return layout.cells;
  const counts = layout.counts ?? [layout.cells];
  const value = requested == null ? layout.cells : Math.round(requested);
  const allowed = counts.includes(value) ? value : counts.reduce((best, count) =>
    Math.abs(count - value) < Math.abs(best - value) ? count : best,
  counts[0] ?? layout.cells);
  return allowed;
}

/**
 * Switch layouts while preserving existing cell objects. Only cells beyond the
 * next preset count are removed; only the missing tail is created.
 */
export function resizeWorkspace(
  state: WorkspaceState,
  layoutId: WorkspaceLayoutId,
  requestedCount?: number,
): WorkspaceState {
  const layout = workspaceLayout(layoutId);
  const count = layoutCellCount(layout, requestedCount ?? (layout.flexible ? state.cells.length : undefined));
  const cells = state.cells.slice(0, count);
  for (let index = cells.length; index < count; index += 1) {
    cells.push(createCellState(index));
  }
  const activeStillPresent = cells.some((cell) => cell.id === state.activeCellId);
  const shape = workspaceGridShape(layout.id, cells.length);
  return {
    ...state,
    layout: layout.id,
    cells,
    activeCellId: activeStillPresent ? state.activeCellId : (cells[0]?.id ?? "cell-1"),
    tracks: {
      columns: reconcileTrackSizes(state.tracks?.columns, shape.columns),
      rows: reconcileTrackSizes(state.tracks?.rows, shape.rows),
    },
  };
}

export function setWorkspaceActive(state: WorkspaceState, cellId: string): WorkspaceState {
  if (!state.cells.some((cell) => cell.id === cellId) || state.activeCellId === cellId) return state;
  return { ...state, activeCellId: cellId };
}

export function updateWorkspaceCell(
  state: WorkspaceState,
  cellId: string,
  patch: Partial<WorkspaceCellState>,
): WorkspaceState {
  let changed = false;
  const cells = state.cells.map((cell) => {
    if (cell.id !== cellId) return cell;
    changed = true;
    return { ...cell, ...patch };
  });
  return changed ? { ...state, cells } : state;
}

export function setWorkspaceSyncFlag(
  state: WorkspaceState,
  key: WorkspaceSyncKey,
  enabled: boolean,
): WorkspaceState {
  if (!SYNC_KEYS.includes(key) || state.sync[key] === enabled) return state;
  return { ...state, sync: { ...state.sync, [key]: enabled } };
}

export function serializeWorkspaceState(state: WorkspaceState): string {
  return JSON.stringify({
    ...state,
    cells: state.cells.map((cell) => ({ ...cell, timeframe: formatTimeframe(cell.timeframe) })),
  });
}

function parseSync(value: unknown): WorkspaceSyncFlags {
  const flags = { ...DEFAULT_WORKSPACE_SYNC };
  if (!isRecord(value)) return flags;
  for (const key of SYNC_KEYS) {
    if (typeof value[key] === "boolean") flags[key] = value[key];
  }
  return flags;
}

function parseStudy(value: unknown): StudyInstance | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.type !== "string") return null;
  const inputs: StudyInstance["inputs"] = {};
  if (isRecord(value.inputs)) {
    for (const [key, input] of Object.entries(value.inputs)) {
      if (input == null || typeof input === "number" || typeof input === "string" || typeof input === "boolean") {
        inputs[key] = input ?? null;
      }
    }
  }
  const plots: Record<string, StudyPlotStyleOverride> = {};
  if (isRecord(value.plots)) {
    for (const [key, plot] of Object.entries(value.plots)) {
      if (isRecord(plot)) plots[key] = { ...plot } as StudyPlotStyleOverride;
    }
  }
  const requestedPane =
    value.pane === "main" || value.pane === "separate" || value.pane === "auto" ? value.pane : undefined;
  const pane =
    value.type === "volume" && requestedPane === "separate" && value.scale === "volume"
      ? "main"
      : requestedPane;
  return {
    id: value.id,
    type: value.type,
    inputs,
    ...(typeof value.visible === "boolean" ? { visible: value.visible } : {}),
    ...(pane ? { pane } : {}),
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
    ...(Object.keys(plots).length ? { plots } : {}),
  };
}

function parseViewport(value: unknown): WorkspaceViewport | null {
  if (!isRecord(value)) return null;
  const firstBar = finite(value.firstBar, 0);
  const barSpacing = clamp(finite(value.barSpacing, 8), MIN_BAR_SPACING, 10_000);
  const rightOffset = clamp(finite(value.rightOffset, 0), -1_000_000, 1_000_000);
  return {
    firstBar,
    barSpacing,
    rightOffset,
    ...(typeof value.from === "number" && Number.isFinite(value.from) ? { from: value.from } : {}),
    ...(typeof value.to === "number" && Number.isFinite(value.to) ? { to: value.to } : {}),
  };
}

function parseCell(value: unknown, index: number, usedIds: Set<string>): WorkspaceCellState | null {
  if (!isRecord(value)) return null;
  const rawId = typeof value.id === "string" ? value.id.trim() : "";
  let id = /^[a-z0-9-]{1,48}$/i.test(rawId) ? rawId : `cell-${index + 1}`;
  if (usedIds.has(id)) id = `cell-${index + 1}`;
  while (usedIds.has(id)) id = `${id}-${index + 1}`;
  usedIds.add(id);

  const symbol =
    typeof value.symbol === "string" && value.symbol.trim().length > 0 && value.symbol.length <= 24
      ? value.symbol.trim().toUpperCase()
      : undefined;
  const timeframe = parseTimeframe(value.timeframe) ?? undefined;
  const chartType =
    typeof value.chartType === "string" && isChartType(value.chartType) ? value.chartType : undefined;
  const scaleMode =
    typeof value.scaleMode === "string" && SCALE_MODES.has(value.scaleMode as PriceScaleMode)
      ? (value.scaleMode as PriceScaleMode)
      : undefined;
  const studyInstances = Array.isArray(value.studyInstances)
    ? value.studyInstances.map(parseStudy).filter((study): study is StudyInstance => study !== null)
    : undefined;
  const compare = Array.isArray(value.compare)
    ? value.compare
        .filter((item): item is Record<string, unknown> =>
          isRecord(item) && typeof item.id === "string" && typeof item.symbol === "string")
        .map((item): CompareDocument => {
          const renderType =
            item.renderType === "line" ||
            item.renderType === "columns" ||
            item.renderType === "ohlc" ||
            item.renderType === "candle"
              ? item.renderType
              : "line";
          return {
            id: item.id as string,
            symbol: item.symbol as string,
            normalization:
              item.normalization === "price" || item.normalization === "difference"
                ? item.normalization
                : "percent",
            color: typeof item.color === "string" ? item.color : "#7DA9D8",
            renderType,
            ...(typeof item.paneId === "string" ? { paneId: item.paneId } : {}),
            ...(typeof item.scaleId === "string" ? { scaleId: item.scaleId } : {}),
          };
        })
    : undefined;
  const settings = isRecord(value.settings)
    ? normalizeChartSettings(value.settings)
    : mergeChartSettings(DEFAULT_CHART_SETTINGS, {});
  const rawPaneLayout = isRecord(value.paneLayout) ? value.paneLayout : null;
  const base = createCellState(index);
  return {
    ...base,
    id,
    ...(symbol ? { symbol } : {}),
    ...(timeframe ? { timeframe } : {}),
    ...(chartType ? { chartType } : {}),
    ...(typeof value.theme === "string" && value.theme.length <= 40 ? { theme: value.theme } : {}),
    ...(scaleMode ? { scaleMode } : {}),
    ...(isRecord(value.chartTypeOptions)
      ? { chartTypeOptions: value.chartTypeOptions as ChartTypeOptions }
      : {}),
    ...(studyInstances !== undefined ? { studyInstances } : {}),
    ...(compare !== undefined ? { compare } : {}),
    settings,
    viewport: parseViewport(value.viewport),
    paneLayout: rawPaneLayout
      ? {
          version: 1,
          panes: Array.isArray(rawPaneLayout.panes)
            ? rawPaneLayout.panes
                .filter((pane): pane is Record<string, unknown> => isRecord(pane) && typeof pane.id === "string")
                .map((pane) => ({
                  id: pane.id as string,
                  height: finite(pane.height, 180),
                  collapsed: pane.collapsed === true,
                  main: pane.id === "main",
                  studyIds: Array.isArray(pane.studyIds)
                    ? pane.studyIds.filter((id): id is string => typeof id === "string")
                    : [],
                  ...(Array.isArray(pane.compareIds)
                    ? { compareIds: pane.compareIds.filter((id): id is string => typeof id === "string") }
                    : {}),
                  scales: Array.isArray(pane.scales)
                    ? pane.scales
                        .filter((scale): scale is Record<string, unknown> => isRecord(scale) && typeof scale.id === "string")
                        .map((scale) => ({
                          id: scale.id as string,
                          side: scale.side === "left" ? ("left" as const) : ("right" as const),
                          mode:
                            scale.mode === "percent" || scale.mode === "bounded" || scale.mode === "volume"
                              ? scale.mode
                              : ("price" as const),
                          log: scale.log === true,
                          min: typeof scale.min === "number" && Number.isFinite(scale.min) ? scale.min : null,
                          max: typeof scale.max === "number" && Number.isFinite(scale.max) ? scale.max : null,
                        }))
                    : [],
                }))
            : [],
        }
      : null,
    legendCollapsed: value.legendCollapsed === true,
  };
}

function parseTracks(value: unknown, shape: WorkspaceGridShape): WorkspaceTracks {
  const record = isRecord(value) ? value : {};
  const columnWeights = Array.isArray(record.columns) ? record.columns.filter((item): item is number => typeof item === "number") : [];
  const rowWeights = Array.isArray(record.rows) ? record.rows.filter((item): item is number => typeof item === "number") : [];
  return {
    columns: reconcileTrackSizes(columnWeights, shape.columns),
    rows: reconcileTrackSizes(rowWeights, shape.rows),
  };
}

/**
 * Safe restore. Invalid JSON, unknown versions, malformed cells and extra
 * values are ignored; the layout's minimum cells are recreated instead.
 */
export function parseWorkspaceState(raw: string | null): WorkspaceState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== WORKSPACE_STORAGE_VERSION) return null;
  const layout = workspaceLayout(isWorkspaceLayout(parsed.layout) ? parsed.layout : "1x1");
  const usedIds = new Set<string>();
  const cells = Array.isArray(parsed.cells)
    ? parsed.cells
        .slice(0, 9)
        .map((cell, index) => parseCell(cell, index, usedIds))
        .filter((cell): cell is WorkspaceCellState => cell !== null)
    : [];
  if (!cells.length) return null;
  const count = layout.flexible
    ? layoutCellCount(layout, cells.length)
    : layout.cells;
  while (cells.length < count) cells.push(createCellState(cells.length));
  cells.length = count;
  const activeCellId =
    typeof parsed.activeCellId === "string" && cells.some((cell) => cell.id === parsed.activeCellId)
      ? parsed.activeCellId
      : (cells[0]?.id ?? "cell-1");
  const shape = workspaceGridShape(layout.id, cells.length);
  return {
    version: WORKSPACE_STORAGE_VERSION,
    layout: layout.id,
    cells,
    activeCellId,
    sync: parseSync(parsed.sync),
    tracks: parseTracks(parsed.tracks, shape),
  };
}

export function cloneWorkspaceCell(cell: WorkspaceCellState): WorkspaceCellState {
  return cloneCell(cell);
}

/* ------------------------------------------------------------------ */
/* Synchronization plan                                                */
/* ------------------------------------------------------------------ */

export interface WorkspaceSyncCell {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  /** Drawing bucket identity. Drawings only copy between identical keys. */
  key: string;
}

export interface WorkspaceCrosshair {
  index: number;
  time: number;
  price: number;
  yRatio: number;
}

export type WorkspaceSyncChange =
  | { kind: "symbol"; symbol: string }
  | { kind: "interval"; timeframe: Timeframe }
  | { kind: "chartType"; chartType: ChartType }
  | { kind: "crosshair"; crosshair: WorkspaceCrosshair | null }
  | { kind: "viewport"; viewport: WorkspaceViewport; fromTime: number; toTime: number }
  | { kind: "drawings"; key: string; drawings: readonly Drawing[] };

export type WorkspaceSyncAction =
  | { type: "symbol"; symbol: string }
  | { type: "interval"; timeframe: Timeframe }
  | { type: "chartType"; chartType: ChartType }
  | { type: "crosshair"; crosshair: WorkspaceCrosshair | null }
  | { type: "time"; fromTime: number; toTime: number }
  | { type: "viewport"; viewport: WorkspaceViewport }
  | { type: "drawings"; key: string; drawings: readonly Drawing[] };

export interface WorkspaceSyncDispatch {
  targetId: string;
  action: WorkspaceSyncAction;
}

export interface WorkspaceSyncPlanInput {
  origin: WorkspaceSyncCell;
  activeCellId: string;
  flags: WorkspaceSyncFlags;
  targets: readonly WorkspaceSyncCell[];
  change: WorkspaceSyncChange;
}

/**
 * Directional, loop-safe sync plan. The origin must be the active cell; a
 * passive cell's event can never fan out. Drawings copy only within the same
 * `symbol|timeframe` bucket so annotations cannot leak across scopes.
 */
export function planWorkspaceSync(input: WorkspaceSyncPlanInput): WorkspaceSyncDispatch[] {
  const { origin, activeCellId, flags, targets, change } = input;
  if (origin.id !== activeCellId) return [];
  const dispatches: WorkspaceSyncDispatch[] = [];

  if (change.kind === "symbol") {
    if (!flags.symbol) return dispatches;
    for (const target of targets) {
      if (target.id !== origin.id && target.symbol !== change.symbol) {
        dispatches.push({ targetId: target.id, action: { type: "symbol", symbol: change.symbol } });
      }
    }
    return dispatches;
  }
  if (change.kind === "interval") {
    if (!flags.interval) return dispatches;
    for (const target of targets) {
      if (target.id !== origin.id && !timeframeEquals(target.timeframe, change.timeframe)) {
        dispatches.push({ targetId: target.id, action: { type: "interval", timeframe: change.timeframe } });
      }
    }
    return dispatches;
  }
  if (change.kind === "chartType") {
    if (!flags.chartType) return dispatches;
    for (const target of targets) {
      if (target.id !== origin.id && target.chartType !== change.chartType) {
        dispatches.push({ targetId: target.id, action: { type: "chartType", chartType: change.chartType } });
      }
    }
    return dispatches;
  }
  if (change.kind === "crosshair") {
    if (!flags.crosshair) return dispatches;
    for (const target of targets) {
      if (target.id !== origin.id) {
        dispatches.push({ targetId: target.id, action: { type: "crosshair", crosshair: change.crosshair } });
      }
    }
    return dispatches;
  }
  if (change.kind === "drawings") {
    if (!flags.drawings) return dispatches;
    for (const target of targets) {
      if (target.id !== origin.id && target.key === change.key) {
        dispatches.push({
          targetId: target.id,
          action: { type: "drawings", key: change.key, drawings: change.drawings },
        });
      }
    }
    return dispatches;
  }

  // Viewport synchronization: exact pan/zoom wins over the looser time window.
  if (change.kind === "viewport") {
    if (flags.viewport) {
      for (const target of targets) {
        if (target.id !== origin.id) {
          dispatches.push({ targetId: target.id, action: { type: "viewport", viewport: change.viewport } });
        }
      }
    } else if (flags.time) {
      for (const target of targets) {
        if (target.id !== origin.id) {
          dispatches.push({
            targetId: target.id,
            action: { type: "time", fromTime: change.fromTime, toTime: change.toTime },
          });
        }
      }
    }
  }
  return dispatches;
}

export function shouldDispatchSync(
  originCellId: string,
  activeCellId: string | null,
  applying = false,
): boolean {
  return !applying && activeCellId !== null && originCellId === activeCellId;
}

/**
 * Synchronous re-entrancy guard for shell sync application. While a plan is
 * being applied, callbacks from the targets cannot open another plan.
 */
export class WorkspaceSyncRouter {
  private activeId: string | null = null;
  private applying = false;

  setActive(cellId: string | null): void {
    this.activeId = cellId;
  }

  get activeCellId(): string | null {
    return this.activeId;
  }

  get isApplying(): boolean {
    return this.applying;
  }

  dispatch(originCellId: string, apply: () => void): boolean {
    if (!shouldDispatchSync(originCellId, this.activeId, this.applying)) return false;
    this.applying = true;
    try {
      apply();
      return true;
    } finally {
      this.applying = false;
    }
  }
}
