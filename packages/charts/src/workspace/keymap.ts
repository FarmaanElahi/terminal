/** Workspace keymap contracts. */

import type { AtlasChart } from "../chart.js";
import type { DockPlacement } from "./dock.js";
import type { WorkspaceReplayController } from "./replay.js";
import type { Unsubscribe, WorkspaceCell } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export type KeyScope = "global" | "workspace" | "chart" | "dialog" | "text";

export interface KeymapContext {
  workspace: AtlasWorkspace;
  activeCell: WorkspaceCell;
  chart: AtlasChart;
  event: KeyboardEvent;
  replay: WorkspaceReplayController;
  openSymbolSearch(query?: string): void;
  openIntervalPalette(seed?: string): void;
  openDock(id: string): void;
  closeDock(placement: DockPlacement): void;
  openWorkspacePicker(): void;
}

export interface KeyBinding {
  id: string;
  keys: string | readonly string[];
  label: string;
  category: string;
  description?: string;
  scope?: KeyScope;
  priority?: number;
  when?: (ctx: KeymapContext) => boolean;
  run: (ctx: KeymapContext, event: KeyboardEvent) => void;
}

/** Normalized binding data used by the shortcuts panel. */
export interface ResolvedKeyBinding {
  id: string;
  keys: readonly string[];
  label: string;
  category: string;
  description?: string;
  scope: KeyScope;
  priority: number;
}

/** Workspace-owned keymap exposed as `ws.keymap`. */
export interface WorkspaceKeymap {
  register(binding: KeyBinding): Unsubscribe;
  unregister(id: string): void;
  rebind(id: string, keys: string | readonly string[]): void;
  reset(id?: string): void;
  resetAll(): void;
  bindings(): readonly ResolvedKeyBinding[];
  openPanel(): void;
}
