/** Core public workspace types shared across modules. */

import type { AtlasChart } from "../chart.js";
import type { ChartSettings } from "../core/chart-settings.js";
import type { ChartTypeOptions } from "../core/chart-types.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { PersistedDrawingDocument, WorkspaceCellState, WorkspaceLayout, WorkspaceViewport } from "./state.js";
import type { StoredStudy } from "./indicator.js";

/** Detach a listener registered with an `on`/`register` method. */
export type Unsubscribe = () => void;

export interface WorkspaceMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
}

/**
 * Runtime handle for a live cell.
 *
 * Dormant cells keep their `WorkspaceCellState` in the document but are not
 * exposed as live cells. Chart mounting is owned by the grid phase.
 */
export interface WorkspaceCell {
  readonly id: string;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly chartType: ChartType;
  readonly chart: AtlasChart | null;
}

/**
 * Construction seed for a cell. Every field is optional; omitted values use
 * the workspace defaults for that slot.
 */
export interface WorkspaceCellSeed {
  id?: string;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
  settings?: ChartSettings;
  chartTypeOptions?: ChartTypeOptions;
  studies?: readonly StoredStudy[];
  drawings?: PersistedDrawingDocument;
  paneLayout?: WorkspaceCellState["paneLayout"];
  viewport?: WorkspaceViewport | null;
  legendCollapsed?: boolean;
  ext?: Record<string, unknown>;
}

/** Input accepted by `ws.workspaces.create()`. */
export interface CreateWorkspaceInput {
  name?: string;
  layout?: WorkspaceLayout;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
}
