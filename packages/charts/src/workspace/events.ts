/** Typed workspace lifecycle and feature events. */

import type { DockPlacement } from "./dock.js";
import type { WorkspaceReplayState } from "./replay.js";
import type { WorkspaceLayout, WorkspaceState } from "./state.js";
import type { ThemeName } from "./theme.js";
import type { WorkspaceCell, WorkspaceMeta } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export interface WorkspaceReadyEvent {
  workspace: AtlasWorkspace;
}

export interface WorkspaceErrorEvent {
  error: Error;
}

export interface WorkspaceEvents {
  ready: WorkspaceReadyEvent;
  error: WorkspaceErrorEvent;
  "state:changed": { state: WorkspaceState };
  "cell:active": { cell: WorkspaceCell };
  "cell:created": { cell: WorkspaceCell };
  "cell:destroyed": { cell: WorkspaceCell };
  "layout:changed": { layout: WorkspaceLayout };
  "theme:changed": { theme: ThemeName };
  "workspace:switched": { meta: WorkspaceMeta };
  "workspace:created": { meta: WorkspaceMeta };
  "workspace:renamed": { meta: WorkspaceMeta };
  "workspace:deleted": { id: string };
  "dock:opened": { id: string; placement: DockPlacement };
  "dock:closed": { placement: DockPlacement };
  "replay:start": { state: WorkspaceReplayState };
  "replay:step": { state: WorkspaceReplayState };
  "replay:tick": { state: WorkspaceReplayState };
  "replay:pause": { state: WorkspaceReplayState };
  "replay:stop": { state: WorkspaceReplayState };
}
