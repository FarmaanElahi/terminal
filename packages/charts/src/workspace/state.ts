/**
 * Workspace state document schema.
 *
 * Theme and replay are intentionally absent. The document is the only
 * persistence authority while a workspace is mounted.
 */

import type { ChartSettings } from "../core/chart-settings.js";
import type { ChartTypeOptions } from "../core/chart-types.js";
import type { DrawingDocument } from "../core/drawings.js";
import type { PaneLayoutState } from "../core/pane-layout.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { ViewportSnapshot } from "../chart.js";
import type { DockPlacementState } from "./dock.js";
import type { StoredStudy } from "./indicator.js";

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
  settings: ChartSettings;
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
