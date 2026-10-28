/**
 * Tiling layout store — Zustand.
 *
 * Fully reactive docking layout state engine with localStorage persistence.
 * Leverages pure immutable tree algorithms from layout-tree.ts.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";
import { getWidget } from "../lib/widget-registry.js";
import { syncManager } from "../lib/sync/sync-manager.js";
import {
  cloneWorkspaceState,
  createChartWorkspaceEntry,
  createDefaultChartWorkspaces,
  isPristineChartWorkspaces,
  mergeChartWorkspaces,
  newChartWorkspaceId,
  nextChartWorkspaceName,
  sanitizeChartWorkspaces,
} from "../lib/chart-workspaces.js";
import type {
  ChannelColor,
  ChannelContext,
  ChartWorkspaceCollection,
  ChartWorkspaceEntry,
  DropZone,
  FloatingWindow,
  LayoutNode,
  LayoutTab,
  PaneNode,
  SplitNode,
  Theme,
  WidgetInstance,
  WorkspaceState,
} from "../types/layout.js";
import {
  createDefaultLayout,
  createPane,
  createSplitFromDrop,
  findNode,
  getWidgetDefaultTitle,
  mutateNode,
  recursiveGenerateIds,
  removeNode,
  sanitizeNode,
  uid,
} from "./layout-tree.js";

export { createDefaultLayout, createPane, getWidgetDefaultTitle };
export type { WorkspaceState };

const STORAGE_KEY = "@terminal/layout-state";

function mutateActiveLayout(
  state: WorkspaceState,
  fn: (layout: LayoutTab) => Partial<LayoutTab>,
): Partial<WorkspaceState> {
  return {
    layouts: state.layouts.map((l) =>
      l.id === state.activeLayoutId ? { ...l, ...fn(l) } : l,
    ),
  };
}

function chartWorkspacesOf(state: LayoutStore): ChartWorkspaceCollection {
  return state.chartWorkspaces ?? createDefaultChartWorkspaces();
}

// ─── Actions ───────────────────────────────────────────────────────

export interface LayoutActions {
  initializeLayout: (
    state: WorkspaceState,
    options?: { replaceChartWorkspaces?: boolean },
  ) => void;

  splitPane: (
    paneId: string,
    direction: "horizontal" | "vertical",
    widgetType?: string,
  ) => void;
  addTab: (paneId: string, widgetType: string) => void;
  removeTab: (paneId: string, tabId: string) => void;
  setActiveTab: (paneId: string, index: number) => void;
  moveTab: (
    fromPaneId: string,
    tabId: string,
    toPaneId: string,
    zone: DropZone,
  ) => void;
  reorderTab: (paneId: string, fromIndex: number, toIndex: number) => void;
  resizeSplit: (splitId: string, sizes: number[]) => void;
  removePane: (paneId: string) => void;
  updateWidgetSettings: (
    widgetId: string,
    patch: Record<string, unknown>,
  ) => void;

  setTabChannel: (tabId: string, color: ChannelColor | null) => void;
  renameTab: (tabId: string, title: string) => void;

  floatPane: (paneId: string) => void;
  dockPane: (floatingId: string, targetPaneId: string, zone: DropZone) => void;
  updateFloatingPosition: (id: string, x: number, y: number) => void;
  updateFloatingSize: (id: string, w: number, h: number) => void;
  removeFloating: (id: string) => void;

  maximizePane: (paneId: string) => void;
  restorePane: () => void;

  createLayout: () => void;
  renameLayout: (id: string, name: string) => void;
  duplicateLayout: (id: string) => void;
  deleteLayout: (id: string) => void;
  switchLayout: (id: string) => void;

  updateChannelContext: (
    color: ChannelColor,
    context: Partial<ChannelContext>,
  ) => void;
  updateGlobalContext: (context: Partial<ChannelContext>) => void;
  setTheme: (theme: Theme) => void;
  resetToDefaultLayout: () => void;

  getActiveLayout: () => LayoutTab | null;

  // ─── Chart workspaces (`/charts`) ───────────────────────────────
  createChartWorkspace: (
    name?: string,
    state?: Record<string, unknown> | null,
  ) => string;
  renameChartWorkspace: (id: string, name: string) => void;
  duplicateChartWorkspace: (id: string) => string | null;
  deleteChartWorkspace: (id: string) => void;
  switchChartWorkspace: (id: string) => void;
  saveChartWorkspaceState: (
    id: string,
    state: Record<string, unknown>,
  ) => void;
  getActiveChartWorkspace: () => ChartWorkspaceEntry | null;
}

export type LayoutStore = WorkspaceState & LayoutActions;

// ─── Initial state & localStorage hydration ─────────────────────────

function getStoredState(): WorkspaceState {
  const fallback = createDefaultLayout();
  const defaultState: WorkspaceState = {
    layouts: [fallback],
    activeLayoutId: fallback.id,
    maximizedPaneId: null,
    channelContexts: { blue: {}, red: {}, green: {}, yellow: {} },
    globalContext: { symbol: "NSE:NIFTY" },
    theme: "dark",
    chartWorkspaces: createDefaultChartWorkspaces(),
  };

  if (typeof window === "undefined" || !window.localStorage) {
    return defaultState;
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw) as WorkspaceState;
    if (!parsed || !Array.isArray(parsed.layouts) || parsed.layouts.length === 0) {
      return defaultState;
    }
    const sanitizedLayouts = parsed.layouts.map((layout) => ({
      ...layout,
      root: sanitizeNode(layout.root),
    }));
    const firstLayout = sanitizedLayouts[0];
    return {
      layouts: sanitizedLayouts,
      activeLayoutId: parsed.activeLayoutId || (firstLayout ? firstLayout.id : fallback.id),
      maximizedPaneId: null,
      channelContexts: parsed.channelContexts ?? { blue: {}, red: {}, green: {}, yellow: {} },
      globalContext: parsed.globalContext ?? { symbol: "NSE:NIFTY" },
      theme: parsed.theme === "light" ? "light" : "dark",
      chartWorkspaces:
        sanitizeChartWorkspaces(parsed.chartWorkspaces) ?? createDefaultChartWorkspaces(),
    };
  } catch (err) {
    console.warn("[layout-store] failed to parse localStorage:", err);
    return defaultState;
  }
}

function persistState(state: LayoutStore): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const serializable: WorkspaceState = {
    layouts: state.layouts,
    activeLayoutId: state.activeLayoutId,
    maximizedPaneId: null,
    channelContexts: state.channelContexts,
    globalContext: state.globalContext,
    theme: state.theme,
    chartWorkspaces: state.chartWorkspaces,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch (err) {
    console.warn("[layout-store] save failed:", err);
  }
  syncManager.scheduleLayoutPush(serializable);
}

// ─── Store ─────────────────────────────────────────────────────────

export const useLayoutStore = create<LayoutStore>((set, get) => {
  const initial = getStoredState();

  const syncSet: typeof set = (updater) => {
    set(updater);
    persistState(get());
  };

  return {
    ...initial,

    initializeLayout: (serverState, options) => {
      if (serverState.layouts.length === 0) return;
      const first = serverState.layouts[0];
      const activeId =
        serverState.activeLayoutId.length > 0 &&
        serverState.layouts.some((l) => l.id === serverState.activeLayoutId)
          ? serverState.activeLayoutId
          : (first ? first.id : "");

      const theme: Theme = serverState.theme === "light" ? "light" : "dark";
      if (typeof document !== "undefined") {
        document.documentElement.classList.remove("dark", "light");
        document.documentElement.classList.add(theme);
      }

      // Preserve active local symbol and channel symbols if set in current session
      const currentGlobal = get().globalContext;
      const currentChannels = get().channelContexts;
      const targetSymbol = currentGlobal.symbol || serverState.globalContext?.symbol;

      const mergedGlobal: ChannelContext = {
        ...serverState.globalContext,
        ...(targetSymbol ? { symbol: targetSymbol } : {}),
      };

      const mergedChannels = {
        blue: { ...serverState.channelContexts?.blue, ...currentChannels.blue },
        red: { ...serverState.channelContexts?.red, ...currentChannels.red },
        green: { ...serverState.channelContexts?.green, ...currentChannels.green },
        yellow: { ...serverState.channelContexts?.yellow, ...currentChannels.yellow },
      };

      // Chart workspaces ride the same sync blob. Merge per workspace by
      // `updatedAt` so a local edit made just before close beats an older server
      // copy; a fresh device still hydrates from the server. An explicit restore
      // (backup import) replaces the collection instead.
      const incomingChartWorkspaces = sanitizeChartWorkspaces(serverState.chartWorkspaces);
      const localChartWorkspaces = get().chartWorkspaces;
      const chartWorkspaces =
        options?.replaceChartWorkspaces === true && incomingChartWorkspaces
          ? incomingChartWorkspaces
          : incomingChartWorkspaces && isPristineChartWorkspaces(localChartWorkspaces)
            ? incomingChartWorkspaces
            : mergeChartWorkspaces(localChartWorkspaces, incomingChartWorkspaces) ??
              createDefaultChartWorkspaces();

      // Set directly to avoid re-triggering a push of server data back to server
      set({
        layouts: serverState.layouts,
        activeLayoutId: activeId,
        maximizedPaneId: null,
        channelContexts: mergedChannels,
        globalContext: mergedGlobal,
        theme,
        chartWorkspaces,
      });

      // Update localStorage synchronously
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          const serializable: WorkspaceState = {
            layouts: serverState.layouts,
            activeLayoutId: activeId,
            maximizedPaneId: null,
            channelContexts: mergedChannels,
            globalContext: mergedGlobal,
            theme,
            chartWorkspaces,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
        } catch (err) {
          console.warn("[layout-store] failed to persist to localStorage:", err);
        }
      }
    },

    // ─── Tree mutations ──────────────────────────────────────────────

    splitPane: (paneId, direction, widgetType) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const newPane = createPane(widgetType ?? "watchlist");
        const newRoot = mutateNode(layout.root, paneId, (node) => {
          const split: SplitNode = {
            type: "split",
            id: uid(),
            direction,
            children: [node, newPane],
            sizes: [0.5, 0.5],
          };
          return split;
        });
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    addTab: (paneId, widgetType) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const def = getWidget(widgetType);
        const newTab: WidgetInstance = {
          id: uid(),
          widgetType,
          title: getWidgetDefaultTitle(widgetType),
          settings: def?.defaultSettings ?? {},
          channelColor: null,
        };
        const newRoot = mutateNode(layout.root, paneId, (node) => {
          if (node.type !== "pane") return node;
          return {
            ...node,
            tabs: [...node.tabs, newTab],
            activeTabIndex: node.tabs.length,
          };
        });
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    removeTab: (paneId, tabId) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const pane = findNode(layout.root, paneId);
        if (pane === null || pane.type !== "pane") return {};

        const newTabs = pane.tabs.filter((t) => t.id !== tabId);
        if (newTabs.length === 0) {
          const newRoot = removeNode(layout.root, paneId);
          return mutateActiveLayout(state, () => ({
            root: newRoot ?? createPane("watchlist"),
          }));
        }
        const newRoot = mutateNode(layout.root, paneId, (node) => {
          if (node.type !== "pane") return node;
          return {
            ...node,
            tabs: newTabs,
            activeTabIndex: Math.min(node.activeTabIndex, newTabs.length - 1),
          };
        });
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    setActiveTab: (paneId, index) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const newRoot = mutateNode(layout.root, paneId, (node) =>
          node.type === "pane" ? { ...node, activeTabIndex: index } : node,
        );
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    moveTab: (fromPaneId, tabId, toPaneId, zone) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};

        const fromPane = findNode(layout.root, fromPaneId) as PaneNode | null;
        if (fromPane === null || fromPane.type !== "pane") return {};
        const tab = fromPane.tabs.find((t) => t.id === tabId);
        if (tab === undefined) return {};

        const isSamePane = fromPaneId === toPaneId;

        if (isSamePane) {
          if (zone === "center") return {};

          if (fromPane.tabs.length === 1) {
            const clonedTab: WidgetInstance = {
              ...tab,
              id: uid(),
              settings: { ...tab.settings },
            };
            const clonedPane: PaneNode = {
              type: "pane",
              id: uid(),
              tabs: [clonedTab],
              activeTabIndex: 0,
            };
            const newRoot = mutateNode(layout.root, fromPaneId, (node) =>
              createSplitFromDrop(node, clonedPane, zone),
            );
            return mutateActiveLayout(state, () => ({ root: newRoot }));
          }

          const movedPane: PaneNode = {
            type: "pane",
            id: uid(),
            tabs: [tab],
            activeTabIndex: 0,
          };
          const newRoot = mutateNode(layout.root, fromPaneId, (node) => {
            if (node.type !== "pane") return node;
            const remaining = node.tabs.filter((t) => t.id !== tabId);
            const updatedSource: PaneNode = {
              ...node,
              tabs: remaining,
              activeTabIndex: Math.min(node.activeTabIndex, remaining.length - 1),
            };
            return createSplitFromDrop(updatedSource, movedPane, zone);
          });
          return mutateActiveLayout(state, () => ({ root: newRoot }));
        }

        // Cross-pane: remove from source, insert into target.
        let newRoot = layout.root;
        const remainingTabs = fromPane.tabs.filter((t) => t.id !== tabId);
        if (remainingTabs.length === 0) {
          newRoot = removeNode(newRoot, fromPaneId) ?? createPane("watchlist");
        } else {
          newRoot = mutateNode(newRoot, fromPaneId, (node) => {
            if (node.type !== "pane") return node;
            return {
              ...node,
              tabs: remainingTabs,
              activeTabIndex: Math.min(node.activeTabIndex, remainingTabs.length - 1),
            };
          });
        }

        if (zone === "center") {
          newRoot = mutateNode(newRoot, toPaneId, (node) => {
            if (node.type !== "pane") return node;
            return {
              ...node,
              tabs: [...node.tabs, tab],
              activeTabIndex: node.tabs.length,
            };
          });
        } else {
          const newPane: PaneNode = {
            type: "pane",
            id: uid(),
            tabs: [tab],
            activeTabIndex: 0,
          };
          newRoot = mutateNode(newRoot, toPaneId, (node) =>
            createSplitFromDrop(node, newPane, zone),
          );
        }
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    reorderTab: (paneId, fromIndex, toIndex) => {
      if (fromIndex === toIndex) return;
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const newRoot = mutateNode(layout.root, paneId, (node) => {
          if (node.type !== "pane") return node;
          const tabs = [...node.tabs];
          const [moved] = tabs.splice(fromIndex, 1);
          if (moved === undefined) return node;
          tabs.splice(toIndex, 0, moved);
          // Keep activeTabIndex tracking the same tab after reorder
          const activeTab = node.tabs[node.activeTabIndex];
          const newActiveIndex = activeTab !== undefined
            ? tabs.findIndex((t) => t.id === activeTab.id)
            : 0;
          return { ...node, tabs, activeTabIndex: Math.max(0, newActiveIndex) };
        });
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    resizeSplit: (splitId, sizes) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const newRoot = mutateNode(layout.root, splitId, (node) =>
          node.type === "split" ? { ...node, sizes } : node,
        );
        return mutateActiveLayout(state, () => ({ root: newRoot }));
      });
    },

    removePane: (paneId) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};

        const floatingIdx = layout.floatingWindows.findIndex(
          (fw) => fw.pane.id === paneId,
        );
        if (floatingIdx !== -1) {
          return mutateActiveLayout(state, () => ({
            floatingWindows: layout.floatingWindows.filter(
              (fw) => fw.pane.id !== paneId,
            ),
          }));
        }

        const newRoot = removeNode(layout.root, paneId);
        return mutateActiveLayout(state, () => ({
          root: newRoot ?? createPane("watchlist"),
        }));
      });
    },

    updateWidgetSettings: (widgetId, patch) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};

        const updateInNode = (node: LayoutNode): LayoutNode => {
          if (node.type === "pane") {
            const updatedTabs = node.tabs.map((t) =>
              t.id === widgetId
                ? { ...t, settings: { ...t.settings, ...patch } }
                : t,
            );
            return { ...node, tabs: updatedTabs };
          }
          return { ...node, children: node.children.map(updateInNode) };
        };
        return mutateActiveLayout(state, (l) => ({ root: updateInNode(l.root) }));
      });
    },

    // ─── Channel ─────────────────────────────────────────────────────

    setTabChannel: (tabId, color) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const updateIn = (node: LayoutNode): LayoutNode => {
          if (node.type === "pane") {
            return {
              ...node,
              tabs: node.tabs.map((t) =>
                t.id === tabId ? { ...t, channelColor: color } : t,
              ),
            };
          }
          return { ...node, children: node.children.map(updateIn) };
        };
        return mutateActiveLayout(state, (l) => ({ root: updateIn(l.root) }));
      });
    },

    renameTab: (tabId, title) => {
      const trimmed = title.trim();
      if (trimmed.length === 0) return;
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const updateIn = (node: LayoutNode): LayoutNode => {
          if (node.type === "pane") {
            return {
              ...node,
              tabs: node.tabs.map((t) =>
                t.id === tabId ? { ...t, title: trimmed } : t,
              ),
            };
          }
          return { ...node, children: node.children.map(updateIn) };
        };
        return mutateActiveLayout(state, (l) => ({
          root: updateIn(l.root),
          floatingWindows: l.floatingWindows.map((fw) => ({
            ...fw,
            pane: updateIn(fw.pane) as PaneNode,
          })),
        }));
      });
    },

    // ─── Floating ────────────────────────────────────────────────────

    floatPane: (paneId) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const pane = findNode(layout.root, paneId) as PaneNode | null;
        if (pane === null || pane.type !== "pane") return {};

        const floating: FloatingWindow = {
          id: uid(),
          pane: { ...pane },
          x: 100,
          y: 100,
          w: 400,
          h: 300,
          zIndex: (layout.floatingWindows.length + 1) * 10,
        };
        const newRoot = removeNode(layout.root, paneId);
        return mutateActiveLayout(state, () => ({
          root: newRoot ?? createPane("watchlist"),
          floatingWindows: [...layout.floatingWindows, floating],
        }));
      });
    },

    dockPane: (floatingId, targetPaneId, zone) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const fw = layout.floatingWindows.find((f) => f.id === floatingId);
        if (fw === undefined) return {};

        let newRoot = layout.root;
        if (zone === "center") {
          newRoot = mutateNode(newRoot, targetPaneId, (node) => {
            if (node.type !== "pane") return node;
            return {
              ...node,
              tabs: [...node.tabs, ...fw.pane.tabs],
              activeTabIndex: node.tabs.length,
            };
          });
        } else {
          newRoot = mutateNode(newRoot, targetPaneId, (node) =>
            createSplitFromDrop(node, fw.pane, zone),
          );
        }
        return mutateActiveLayout(state, () => ({
          root: newRoot,
          floatingWindows: layout.floatingWindows.filter(
            (f) => f.id !== floatingId,
          ),
        }));
      });
    },

    updateFloatingPosition: (id, x, y) => {
      syncSet((state) =>
        mutateActiveLayout(state, (l) => ({
          floatingWindows: l.floatingWindows.map((f) =>
            f.id === id ? { ...f, x, y } : f,
          ),
        })),
      );
    },

    updateFloatingSize: (id, w, h) => {
      syncSet((state) =>
        mutateActiveLayout(state, (l) => ({
          floatingWindows: l.floatingWindows.map((f) =>
            f.id === id ? { ...f, w, h } : f,
          ),
        })),
      );
    },

    removeFloating: (id) => {
      syncSet((state) =>
        mutateActiveLayout(state, (l) => ({
          floatingWindows: l.floatingWindows.filter((f) => f.id !== id),
        })),
      );
    },

    // ─── Maximize ────────────────────────────────────────────────────

    maximizePane: (paneId) => {
      syncSet({ maximizedPaneId: paneId });
    },

    restorePane: () => {
      syncSet({ maximizedPaneId: null });
    },

    // ─── Layout management ───────────────────────────────────────────

    createLayout: () => {
      syncSet((state) => {
        const nextNum = state.layouts.length + 1;
        const newLayout: LayoutTab = {
          id: uid(),
          name: `Layout ${nextNum}`,
          root: createPane("watchlist"),
          floatingWindows: [],
        };
        return {
          layouts: [...state.layouts, newLayout],
          activeLayoutId: newLayout.id,
          maximizedPaneId: null,
        };
      });
    },

    renameLayout: (id, name) => {
      const trimmed = name.trim();
      if (trimmed.length === 0) return;
      syncSet((state) => ({
        layouts: state.layouts.map((l) =>
          l.id === id ? { ...l, name: trimmed } : l,
        ),
      }));
    },

    duplicateLayout: (id) => {
      syncSet((state) => {
        const source = state.layouts.find((l) => l.id === id);
        if (source === undefined) return {};
        const cloned: LayoutTab = {
          id: uid(),
          name: `${source.name} (Copy)`,
          root: recursiveGenerateIds(source.root),
          floatingWindows: source.floatingWindows.map((fw) => ({
            ...fw,
            id: uid(),
            pane: recursiveGenerateIds(fw.pane) as PaneNode,
          })),
        };
        const idx = state.layouts.findIndex((l) => l.id === id);
        const next = [...state.layouts];
        next.splice(idx + 1, 0, cloned);
        return {
          layouts: next,
          activeLayoutId: cloned.id,
          maximizedPaneId: null,
        };
      });
    },

    deleteLayout: (id) => {
      syncSet((state) => {
        if (state.layouts.length <= 1) return {};
        const next = state.layouts.filter((l) => l.id !== id);
        const first = next[0];
        const nextActive =
          state.activeLayoutId === id
            ? (first ? first.id : "")
            : state.activeLayoutId;
        return {
          layouts: next,
          activeLayoutId: nextActive,
          maximizedPaneId: null,
        };
      });
    },

    switchLayout: (id) => {
      syncSet({ activeLayoutId: id, maximizedPaneId: null });
    },

    // ─── Channel Context ─────────────────────────────────────────────

    updateChannelContext: (color, patch) => {
      syncSet((state) => ({
        channelContexts: {
          ...state.channelContexts,
          [color]: { ...state.channelContexts[color], ...patch },
        },
      }));
    },

    updateGlobalContext: (patch) => {
      syncSet((state) => ({
        globalContext: { ...state.globalContext, ...patch },
      }));
    },

    setTheme: (theme) => {
      if (typeof document !== "undefined") {
        document.documentElement.classList.remove("dark", "light");
        document.documentElement.classList.add(theme);
      }
      syncSet({ theme });
    },

    resetToDefaultLayout: () => {
      const fallback = createDefaultLayout();
      syncSet({
        layouts: [fallback],
        activeLayoutId: fallback.id,
        maximizedPaneId: null,
      });
    },

    // ─── Chart workspaces (`/charts`) ───────────────────────────────

    createChartWorkspace: (name, state) => {
      const current = chartWorkspacesOf(get());
      const entry = createChartWorkspaceEntry(
        name?.trim() ? name : nextChartWorkspaceName(current),
        state ?? null,
      );
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        return {
          chartWorkspaces: {
            workspaces: [...collection.workspaces, entry],
            activeId: entry.id,
          },
        };
      });
      return entry.id;
    },

    renameChartWorkspace: (id, name) => {
      const trimmed = name.trim();
      if (trimmed.length === 0) return;
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        return {
          chartWorkspaces: {
            ...collection,
            workspaces: collection.workspaces.map((workspace) =>
              workspace.id === id
                ? { ...workspace, name: trimmed, updatedAt: Date.now() }
                : workspace,
            ),
          },
        };
      });
    },

    duplicateChartWorkspace: (id) => {
      const current = chartWorkspacesOf(get());
      const source = current.workspaces.find((workspace) => workspace.id === id);
      if (!source) return null;

      const usedNames = new Set(current.workspaces.map((workspace) => workspace.name));
      const baseName = `${source.name} (Copy)`;
      let name = baseName;
      let copyIndex = 2;
      while (usedNames.has(name)) {
        name = `${source.name} (Copy ${copyIndex})`;
        copyIndex += 1;
      }

      const entry: ChartWorkspaceEntry = {
        id: newChartWorkspaceId(),
        name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        state: cloneWorkspaceState(source.state),
      };
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        const sourceIndex = collection.workspaces.findIndex((workspace) => workspace.id === id);
        const next = [...collection.workspaces];
        next.splice(sourceIndex + 1, 0, entry);
        return {
          chartWorkspaces: { workspaces: next, activeId: entry.id },
        };
      });
      return entry.id;
    },

    deleteChartWorkspace: (id) => {
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        if (collection.workspaces.length <= 1) return {};
        const next = collection.workspaces.filter((workspace) => workspace.id !== id);
        const first = next[0];
        if (!first) return {};
        return {
          chartWorkspaces: {
            workspaces: next,
            activeId: collection.activeId === id ? first.id : collection.activeId,
          },
        };
      });
    },

    switchChartWorkspace: (id) => {
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        if (!collection.workspaces.some((workspace) => workspace.id === id)) return {};
        return { chartWorkspaces: { ...collection, activeId: id } };
      });
    },

    saveChartWorkspaceState: (id, state) => {
      syncSet((store) => {
        const collection = chartWorkspacesOf(store);
        if (!collection.workspaces.some((workspace) => workspace.id === id)) return {};
        const now = Date.now();
        return {
          chartWorkspaces: {
            ...collection,
            workspaces: collection.workspaces.map((workspace) =>
              workspace.id === id
                ? { ...workspace, state, updatedAt: now }
                : workspace,
            ),
          },
        };
      });
    },

    getActiveChartWorkspace: () => {
      const collection = chartWorkspacesOf(get());
      return (
        collection.workspaces.find((workspace) => workspace.id === collection.activeId) ??
        collection.workspaces[0] ??
        null
      );
    },

    getActiveLayout: () => {
      const state = get();
      return state.layouts.find((l) => l.id === state.activeLayoutId) ?? null;
    },
  };
});
