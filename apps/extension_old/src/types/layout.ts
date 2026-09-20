/**
 * Layout engine types — recursive tiling tree, floating windows, channels.
 *
 * Port of terminal-data/src/web/src/types/layout.ts — identical shapes so
 * layout JSON written by the parent app can be read by the extension and
 * vice versa.
 */

export type LayoutNode = SplitNode | PaneNode;

export interface SplitNode {
  type: "split";
  id: string;
  direction: "horizontal" | "vertical";
  children: LayoutNode[];
  /** Flex ratios; must sum to ~1. */
  sizes: number[];
}

export interface PaneNode {
  type: "pane";
  id: string;
  tabs: WidgetInstance[];
  activeTabIndex: number;
}

export interface WidgetInstance {
  id: string;
  widgetType: string;
  title: string;
  settings: Record<string, unknown>;
  channelColor: ChannelColor | null;
}

// ─── Floating windows ──────────────────────────────────────────────

export interface FloatingWindow {
  id: string;
  pane: PaneNode;
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex: number;
}

// ─── Layout tabs ───────────────────────────────────────────────────

export interface LayoutTab {
  id: string;
  name: string;
  root: LayoutNode;
  floatingWindows: FloatingWindow[];
}

export type Theme = "dark" | "light";

export interface WorkspaceState {
  layouts: LayoutTab[];
  activeLayoutId: string;
  maximizedPaneId: string | null;
  channelContexts: Record<ChannelColor, ChannelContext>;
  globalContext: ChannelContext;
  theme: Theme;
}

// ─── Channel linking ───────────────────────────────────────────────

export type ChannelColor = "blue" | "red" | "green" | "yellow";

export interface ChannelContext {
  symbol?: string;
}

export interface ChannelEvent {
  type: string;
  payload: unknown;
  sourceId: string;
  channel: ChannelColor;
}

// ─── DnD ───────────────────────────────────────────────────────────

export type DropZone = "north" | "south" | "east" | "west" | "center";

export interface DragItem {
  type: "pane" | "tab";
  paneId: string;
  tabId?: string;
}

// ─── Widget registry ───────────────────────────────────────────────

export interface WidgetProps {
  instanceId: string;
  settings: Record<string, unknown>;
  onSettingsChange: (patch: Record<string, unknown>) => void;
}

export interface WidgetDefinition {
  type: string;
  title: string;
  icon: string; // lucide icon name
  component: React.ComponentType<WidgetProps>;
  defaultSettings: Record<string, unknown>;
}
