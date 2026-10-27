/** Topbar action contribution contract. */

import type { AtlasChart } from "../chart.js";
import type { ChartType, Timeframe } from "../core/types.js";
import type { WorkspaceReplayController } from "./replay.js";
import type { WorkspaceCell } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

/**
 * Live action context. Chart- and cell-derived values are resolved when the
 * action is evaluated or invoked; never retain them as long-lived state.
 */
export interface WidgetActionContext {
  workspace: AtlasWorkspace;
  activeCell: WorkspaceCell;
  chart: AtlasChart;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  setSymbol(symbol: string): void;
  setTimeframe(timeframe: Timeframe): void;
  setChartType(type: ChartType): void;
  setLayout(layout: { rows: number; cols: number }): void;
  openDock(id: string): void;
  closeDock(placement: "left" | "right" | "bottom"): void;
  openWorkspacePicker(): void;
  replay: WorkspaceReplayController;
  toast(message: string): void;
  requestSave(): void;
  host: HTMLElement;
}

export interface WidgetActionDescriptor {
  id: string;
  label: string;
  icon: string;
  iconOnly?: boolean;
  order?: number;
  align?: "left" | "right";
  when?: (ctx: WidgetActionContext) => boolean;
  run: (ctx: WidgetActionContext) => void;
}
