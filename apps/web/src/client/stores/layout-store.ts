/**
 * Tiling layout store — Zustand.
 *
 * Fully reactive docking layout state engine with localStorage persistence.
 * Avoids any non-null assertions (!).
 */

import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

import { getWidget } from "../lib/widget-registry";
import type {
  ChannelColor,
  ChannelContext,
  DropZone,
  FloatingWindow,
  LayoutNode,
  LayoutTab,
  PaneNode,
  SplitNode,
  Theme,
  WidgetInstance,
  WorkspaceState,
} from "../types/layout";

const STORAGE_KEY = "@terminal/layout-state";

// ─── Helpers ───────────────────────────────────────────────────────

function uid(): string {
  return uuidv4().slice(0, 8);
}

export function getWidgetDefaultTitle(widgetType: string): string {
  const def = getWidget(widgetType);
  if (def?.title) return def.title;
  if (widgetType === "chart" || widgetType === "upstox_chart" || widgetType === "unified_chart") {
    return "Chart";
  }
  if (widgetType === "watchlist") return "Watchlist";
  return widgetType.charAt(0).toUpperCase() + widgetType.slice(1).replace(/_/g, " ");
}

export function createPane(
  widgetType: string,
  settings?: Record<string, unknown>,
): PaneNode {
  const def = getWidget(widgetType);
  return {
    type: "pane",
    id: uid(),
    tabs: [
      {
        id: uid(),
        widgetType,
        title: getWidgetDefaultTitle(widgetType),
        settings: settings ?? def?.defaultSettings ?? {},
        channelColor: null,
      },
    ],
    activeTabIndex: 0,
  };
}

export function createDefaultLayout(): LayoutTab {
  return {
    id: uid(),
    name: "Layout 1",
    root: createPane("chart", { symbol: "NSE:NIFTY", interval: "15" }),
    floatingWindows: [],
  };
}

function findNode(root: LayoutNode, id: string): LayoutNode | null {
  if (root.id === id) return root;
  if (root.type === "split") {
    for (const child of root.children) {
      const found = findNode(child, id);
      if (found !== null) return found;
    }
  }
  return null;
}

function recursiveGenerateIds(node: LayoutNode): LayoutNode {
  if (node.type === "split") {
    return {
      ...node,
      id: uid(),
      children: node.children.map(recursiveGenerateIds),
    };
  }
  return {
    ...node,
    id: uid(),
    tabs: node.tabs.map((t) => ({ ...t, id: uid() })),
  };
}

/**
 * Remove a node from the tree. Collapses a parent split that's left with
 * only one child. Returns null if the root itself was removed.
 */
function removeNode(root: LayoutNode, targetId: string): LayoutNode | null {
  if (root.id === targetId) return null;
  if (root.type !== "split") return root;

  const newChildren: LayoutNode[] = [];
  const newSizes: number[] = [];

  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i];
    const size = root.sizes[i];
    if (!child || child.id === targetId) continue;
    const updated = removeNode(child, targetId);
    if (updated === null) continue;
    newChildren.push(updated);
    if (size !== undefined) {
      newSizes.push(size);
    }
  }

  if (newChildren.length === 0) return null;
  const single = newChildren[0];
  if (newChildren.length === 1 && single) return single;

  const total = newSizes.reduce((a, b) => a + b, 0);
  return {
    ...root,
    children: newChildren,
    sizes: total > 0 ? newSizes.map((s) => s / total) : newSizes,
  };
}

function mutateNode(
  root: LayoutNode,
  targetId: string,
  fn: (node: LayoutNode) => LayoutNode,
): LayoutNode {
  if (root.id === targetId) return fn(root);
  if (root.type !== "split") return root;
  return {
    ...root,
    children: root.children.map((c) => mutateNode(c, targetId, fn)),
  };
}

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

// ─── Actions ───────────────────────────────────────────────────────

interface LayoutActions {
  initializeLayout: (state: WorkspaceState) => void;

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
}

export type LayoutStore = WorkspaceState & LayoutActions;

// ─── Initial state & localStorage hydration ─────────────────────────

function sanitizeNode(node: LayoutNode): LayoutNode {
  if (node.type === "pane") {
    return {
      ...node,
      tabs: node.tabs.map((tab) => {
        if (
          tab.widgetType === "chart" &&
          (tab.title === "chart" ||
            tab.title === "TradingView Chart" ||
            tab.title === "tradingview_chart" ||
            !tab.title)
        ) {
          return { ...tab, title: "Chart" };
        }
        return tab;
      }),
    };
  }
  return {
    ...node,
    children: node.children.map(sanitizeNode),
  };
}

function getStoredState(): WorkspaceState {
  const fallback = createDefaultLayout();
  const defaultState: WorkspaceState = {
    layouts: [fallback],
    activeLayoutId: fallback.id,
    maximizedPaneId: null,
    channelContexts: { blue: {}, red: {}, green: {}, yellow: {} },
    globalContext: { symbol: "NSE:NIFTY" },
    theme: "dark",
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
    };
  } catch (err) {
    console.warn("[layout-store] failed to parse localStorage:", err);
    return defaultState;
  }
}

let saveTimeout: any = null;
function persistState(state: LayoutStore) {
  if (typeof window === "undefined" || !window.localStorage) return;
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    try {
      const serializable: WorkspaceState = {
        layouts: state.layouts,
        activeLayoutId: state.activeLayoutId,
        maximizedPaneId: null,
        channelContexts: state.channelContexts,
        globalContext: state.globalContext,
        theme: state.theme,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch (err) {
      console.warn("[layout-store] save failed:", err);
    }
  }, 250);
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

    initializeLayout: (serverState) => {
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

      syncSet({
        layouts: serverState.layouts,
        activeLayoutId: activeId,
        maximizedPaneId: null,
        channelContexts: serverState.channelContexts ?? {
          blue: {},
          red: {},
          green: {},
          yellow: {},
        },
        globalContext: serverState.globalContext ?? {},
        theme,
      });
    },

    // ─── Tree mutations ──────────────────────────────────────────────

    splitPane: (paneId, direction, widgetType) => {
      syncSet((state) => {
        const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
        if (layout === undefined) return {};
        const newPane = createPane(widgetType ?? "chart");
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
            root: newRoot ?? createPane("chart"),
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
          const direction: "horizontal" | "vertical" =
            zone === "north" || zone === "south" ? "horizontal" : "vertical";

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
            const newRoot = mutateNode(layout.root, fromPaneId, (node) => {
              const first = zone === "north" || zone === "west" ? clonedPane : node;
              const second = zone === "north" || zone === "west" ? node : clonedPane;
              const split: SplitNode = {
                type: "split",
                id: uid(),
                direction,
                children: [first, second],
                sizes: [0.5, 0.5],
              };
              return split;
            });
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
            const first = zone === "north" || zone === "west" ? movedPane : updatedSource;
            const second = zone === "north" || zone === "west" ? updatedSource : movedPane;
            const split: SplitNode = {
              type: "split",
              id: uid(),
              direction,
              children: [first, second],
              sizes: [0.5, 0.5],
            };
            return split;
          });
          return mutateActiveLayout(state, () => ({ root: newRoot }));
        }

        // Cross-pane: remove from source, insert into target.
        let newRoot = layout.root;
        const remainingTabs = fromPane.tabs.filter((t) => t.id !== tabId);
        if (remainingTabs.length === 0) {
          newRoot = removeNode(newRoot, fromPaneId) ?? createPane("chart");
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
          const direction: "horizontal" | "vertical" =
            zone === "north" || zone === "south" ? "horizontal" : "vertical";
          const newPane: PaneNode = {
            type: "pane",
            id: uid(),
            tabs: [tab],
            activeTabIndex: 0,
          };
          newRoot = mutateNode(newRoot, toPaneId, (node) => {
            const first = zone === "north" || zone === "west" ? newPane : node;
            const second = zone === "north" || zone === "west" ? node : newPane;
            const split: SplitNode = {
              type: "split",
              id: uid(),
              direction,
              children: [first, second],
              sizes: [0.5, 0.5],
            };
            return split;
          });
        }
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
          root: newRoot ?? createPane("chart"),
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
          root: newRoot ?? createPane("chart"),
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
          const direction: "horizontal" | "vertical" =
            zone === "north" || zone === "south" ? "horizontal" : "vertical";
          newRoot = mutateNode(newRoot, targetPaneId, (node) => {
            const first = zone === "north" || zone === "west" ? fw.pane : node;
            const second = zone === "north" || zone === "west" ? node : fw.pane;
            const split: SplitNode = {
              type: "split",
              id: uid(),
              direction,
              children: [first, second],
              sizes: [0.5, 0.5],
            };
            return split;
          });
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

    maximizePane: (paneId) => set({ maximizedPaneId: paneId }),
    restorePane: () => set({ maximizedPaneId: null }),

    // ─── Layout tabs ────────────────────────────────────────────────

    createLayout: () => {
      const newLayout = createDefaultLayout();
      syncSet((state) => ({
        layouts: [...state.layouts, newLayout],
        activeLayoutId: newLayout.id,
      }));
    },

    renameLayout: (id, name) => {
      syncSet((state) => ({
        layouts: state.layouts.map((l) => (l.id === id ? { ...l, name } : l)),
      }));
    },

    duplicateLayout: (id) => {
      syncSet((state) => {
        const source = state.layouts.find((l) => l.id === id);
        if (source === undefined) return {};
        const duplicatedRoot = recursiveGenerateIds(
          JSON.parse(JSON.stringify(source.root)) as LayoutNode,
        );
        const dup: LayoutTab = {
          id: uid(),
          name: `${source.name} (Copy)`,
          root: duplicatedRoot,
          floatingWindows: source.floatingWindows.map((fw) => ({
            ...fw,
            id: uid(),
            pane: recursiveGenerateIds(
              JSON.parse(JSON.stringify(fw.pane)) as LayoutNode,
            ) as PaneNode,
          })),
        };
        return { layouts: [...state.layouts, dup], activeLayoutId: dup.id };
      });
    },

    deleteLayout: (id) => {
      syncSet((state) => {
        if (state.layouts.length <= 1) return {};
        const filtered = state.layouts.filter((l) => l.id !== id);
        const first = filtered[0];
        return {
          layouts: filtered,
          activeLayoutId:
            state.activeLayoutId === id && first
              ? first.id
              : state.activeLayoutId,
        };
      });
    },

    switchLayout: (id) => {
      syncSet({ activeLayoutId: id, maximizedPaneId: null });
    },

    updateChannelContext: (color, context) => {
      syncSet((state) => ({
        channelContexts: {
          ...state.channelContexts,
          [color]: { ...state.channelContexts[color], ...context },
        },
      }));
    },

    updateGlobalContext: (context) => {
      syncSet((state) => ({
        globalContext: { ...state.globalContext, ...context },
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
      const fresh = createDefaultLayout();
      syncSet({
        layouts: [fresh],
        activeLayoutId: fresh.id,
        maximizedPaneId: null,
      });
    },

    getActiveLayout: () => {
      const state = get();
      return (
        state.layouts.find((l) => l.id === state.activeLayoutId) ??
        state.layouts[0] ??
        null
      );
    },
  };
});
