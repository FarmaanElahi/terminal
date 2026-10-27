/**
 * `@terminal/charts/workspace` public surface.
 *
 * Phase 0 ships the package foundation: construction, lifecycle, shared feed
 * ownership, public types, and global contribution registries. Feature
 * controllers exist and fail explicitly until their phase implements them.
 */

export { AtlasWorkspace } from "./workspace.js";
export type { AtlasWorkspaceOptions } from "./options.js";

export { WorkspaceManager } from "./manager.js";
export { WorkspacePicker } from "./picker.js";

export { createMemoryStorage } from "./storage.js";
export type { AtlasStorage } from "./storage.js";

export { registerDockPanel, registerWidgetAction } from "./registry.js";
export {
  registerWorkspaceScriptResolver,
  unregisterWorkspaceScriptResolver,
} from "./script-registry.js";
export type {
  WorkspaceScriptResolution,
  WorkspaceScriptResolver,
} from "./script-registry.js";

export type { ThemeName } from "./theme.js";

export type {
  CreateWorkspaceInput,
  Unsubscribe,
  WorkspaceCell,
  WorkspaceCellSeed,
  WorkspaceMeta,
} from "./types.js";

export type {
  PersistedDrawingDocument,
  WorkspaceCellState,
  WorkspaceLayout,
  WorkspaceState,
  WorkspaceSync,
  WorkspaceViewport,
} from "./state.js";

export type { StoredIndicator, StoredStudy } from "./indicator.js";

export type {
  DockContext,
  DockHeader,
  DockPanelDescriptor,
  DockPanelLifecycle,
  DockPlacement,
  DockPlacementState,
  DockState,
  WorkspaceDocks,
} from "./dock.js";

export type {
  KeyBinding,
  KeymapContext,
  KeyScope,
  ResolvedKeyBinding,
  WorkspaceKeymap,
} from "./keymap.js";

export type {
  ReplayBounds,
  ReplayStartOptions,
  WorkspaceReplayController,
  WorkspaceReplayEvent,
  WorkspaceReplayState,
} from "./replay.js";

export type { WidgetActionContext, WidgetActionDescriptor } from "./widget-action.js";

export type {
  WorkspaceErrorEvent,
  WorkspaceEvents,
  WorkspaceReadyEvent,
} from "./events.js";
