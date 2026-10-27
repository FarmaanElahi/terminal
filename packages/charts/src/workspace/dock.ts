/**
 * Dock placement, panel contribution, and controller contracts.
 *
 * Registration is global and import-time; panel content and registrations are
 * never persisted. Geometry lives in the workspace document.
 */

import type { AtlasChart } from "../chart.js";
import type { ThemeName } from "./theme.js";
import type { WorkspaceCell } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export type DockPlacement = "left" | "right" | "bottom";

export interface DockPlacementState {
  /** Registered panel id, or null when the placement is closed. */
  openId: string | null;
  /** Width for left/right, height for bottom. */
  size: number | null;
  pinned: boolean;
}

export interface DockState {
  left: DockPlacementState | null;
  right: DockPlacementState | null;
  bottom: DockPlacementState | null;
}

export interface DockContext {
  workspace: AtlasWorkspace;
  activeCell: WorkspaceCell;
  activeChart: AtlasChart;
  theme: ThemeName;
  toast(message: string): void;
  requestSave(): void;
  openPanel(id: string): void;
  closePlacement(placement: DockPlacement): void;
}

/** Header owned by the workspace, supplied to a panel's mount function. */
export interface DockHeader {
  readonly title: string;
  /** Optional slot between the title and the header controls. */
  readonly slot: HTMLElement;
  setTitle(title: string): void;
  close(): void;
  setPinned(pinned: boolean): void;
  setMaximized(maximized: boolean): void;
}

export interface DockPanelLifecycle {
  onActiveCell?(cell: WorkspaceCell): void;
  onOpen?(): void;
  destroy?(): void;
}

export interface DockPanelDescriptor {
  id: string;
  placement: DockPlacement;
  title: string;
  icon: string;
  order?: number;
  size?: number;
  minSize?: number;
  maxSize?: number;
  resizable?: boolean;
  overlay?: boolean;
  pinnable?: boolean;
  maximizable?: boolean;
  mount(ctx: DockContext, body: HTMLElement, header: DockHeader): DockPanelLifecycle;
}

/** Workspace-owned dock controller exposed as `ws.docks`. */
export interface WorkspaceDocks {
  open(id: string): void;
  close(placement: DockPlacement): void;
  toggle(id: string): void;
  state(): DockState;
}
