/**
 * Tiling layout store — Zustand.
 *
 * Port of terminal-data/src/web/src/stores/layout-store.ts with one key
 * difference: we do NOT use Zustand's `persist` middleware. Persistence is
 * handled by `lib/layout-sync.ts` which subscribes to the store and funnels
 * changes into the FSA-backed `prefs.json` via the existing debounced saver.
 * This keeps the "single source of truth is the user's chosen folder"
 * property of the storage plan.
 */

import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

import { getWidget } from "../lib/widget-registry.js";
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
} from "../types/layout.js";

// ─── Helpers ───────────────────────────────────────────────────────

function uid(): string {
  return uuidv4().slice(0, 8);
}

function createPane(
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
        title: def?.title ?? widgetType,
        settings: settings ?? def?.defaultSettings ?? {},
        channelColor: null,
      },
    ],
    activeTabIndex: 0,
  };
}

function createDefaultLayout(): LayoutTab {
  return {
    id: uid(),
    name: "Layout 1",
    root: createPane("screener"),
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
    const child = root.children[i]!;
    if (child.id === targetId) continue;
    const updated = removeNode(child, targetId);
    if (updated === null) continue;
    newChildren.push(updated);
    newSizes.push(root.sizes[i]!);
  }

  if (newChildren.length === 0) return null;
  if (newChildren.length === 1) return newChildren[0]!;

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
  /** Replace the entire workspace from a persisted blob (called on app boot). */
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

  getActiveLayout: () => LayoutTab | null;
}

export type LayoutStore = WorkspaceState & LayoutActions;

// ─── Initial state ─────────────────────────────────────────────────

const INITIAL_LAYOUT = createDefaultLayout();

const INITIAL_STATE: WorkspaceState = {
  layouts: [INITIAL_LAYOUT],
  activeLayoutId: INITIAL_LAYOUT.id,
  maximizedPaneId: null,
  channelContexts: { blue: {}, red: {}, green: {}, yellow: {} },
  globalContext: {},
  theme: "dark",
};

// ─── Store ─────────────────────────────────────────────────────────

export const useLayoutStore = create<LayoutStore>((set, get) => ({
  ...INITIAL_STATE,

  initializeLayout: (serverState) => {
    if (serverState.layouts.length === 0) return;
    const activeId =
      serverState.activeLayoutId.length > 0 &&
      serverState.layouts.some((l) => l.id === serverState.activeLayoutId)
        ? serverState.activeLayoutId
        : serverState.layouts[0]!.id;

    const theme: Theme = serverState.theme === "light" ? "light" : "dark";
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(theme);
    }

    set({
      layouts: serverState.layouts,
      activeLayoutId: activeId,
      // Don't restore transient UI state.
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
    set((state) => {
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
    set((state) => {
      const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
      if (layout === undefined) return {};
      const def = getWidget(widgetType);
      const newTab: WidgetInstance = {
        id: uid(),
        widgetType,
        title: def?.title ?? widgetType,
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
    set((state) => {
      const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
      if (layout === undefined) return {};
      const pane = findNode(layout.root, paneId);
      if (pane === null || pane.type !== "pane") return {};

      const newTabs = pane.tabs.filter((t) => t.id !== tabId);
      if (newTabs.length === 0) {
        const newRoot = removeNode(layout.root, paneId);
        return mutateActiveLayout(state, () => ({
          root: newRoot ?? createPane("screener"),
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
    set((state) => {
      const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
      if (layout === undefined) return {};
      const newRoot = mutateNode(layout.root, paneId, (node) =>
        node.type === "pane" ? { ...node, activeTabIndex: index } : node,
      );
      return mutateActiveLayout(state, () => ({ root: newRoot }));
    });
  },

  moveTab: (fromPaneId, tabId, toPaneId, zone) => {
    set((state) => {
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
          // Clone: single tab — can't move the only tab out without emptying the pane.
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

        // Move: multi-tab — split off the dragged tab.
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
        newRoot = removeNode(newRoot, fromPaneId) ?? createPane("screener");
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
    set((state) => {
      const layout = state.layouts.find((l) => l.id === state.activeLayoutId);
      if (layout === undefined) return {};
      const newRoot = mutateNode(layout.root, splitId, (node) =>
        node.type === "split" ? { ...node, sizes } : node,
      );
      return mutateActiveLayout(state, () => ({ root: newRoot }));
    });
  },

  removePane: (paneId) => {
    set((state) => {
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
        root: newRoot ?? createPane("screener"),
      }));
    });
  },

  updateWidgetSettings: (widgetId, patch) => {
    set((state) => {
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
    set((state) => {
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
    set((state) => {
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
    set((state) => {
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
        root: newRoot ?? createPane("screener"),
        floatingWindows: [...layout.floatingWindows, floating],
      }));
    });
  },

  dockPane: (floatingId, targetPaneId, zone) => {
    set((state) => {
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
    set((state) =>
      mutateActiveLayout(state, (l) => ({
        floatingWindows: l.floatingWindows.map((f) =>
          f.id === id ? { ...f, x, y } : f,
        ),
      })),
    );
  },

  updateFloatingSize: (id, w, h) => {
    set((state) =>
      mutateActiveLayout(state, (l) => ({
        floatingWindows: l.floatingWindows.map((f) =>
          f.id === id ? { ...f, w, h } : f,
        ),
      })),
    );
  },

  removeFloating: (id) => {
    set((state) =>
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
    set((state) => ({
      layouts: [...state.layouts, newLayout],
      activeLayoutId: newLayout.id,
    }));
  },

  renameLayout: (id, name) => {
    set((state) => ({
      layouts: state.layouts.map((l) => (l.id === id ? { ...l, name } : l)),
    }));
  },

  duplicateLayout: (id) => {
    set((state) => {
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
    set((state) => {
      if (state.layouts.length <= 1) return {};
      const filtered = state.layouts.filter((l) => l.id !== id);
      return {
        layouts: filtered,
        activeLayoutId:
          state.activeLayoutId === id
            ? filtered[0]!.id
            : state.activeLayoutId,
      };
    });
  },

  switchLayout: (id) => set({ activeLayoutId: id, maximizedPaneId: null }),

  updateChannelContext: (color, context) => {
    set((state) => ({
      channelContexts: {
        ...state.channelContexts,
        [color]: { ...state.channelContexts[color], ...context },
      },
    }));
  },

  updateGlobalContext: (context) => {
    set((state) => ({
      globalContext: { ...state.globalContext, ...context },
    }));
  },

  setTheme: (theme) => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("dark", "light");
      document.documentElement.classList.add(theme);
    }
    set({ theme });
  },

  getActiveLayout: () => {
    const state = get();
    return (
      state.layouts.find((l) => l.id === state.activeLayoutId) ??
      state.layouts[0] ??
      null
    );
  },
}));

/**
 * Serialize the layout-relevant slice for prefs.json. Excludes transient
 * UI state (maximizedPaneId) which is reset to null on reload.
 */
export function serializeWorkspace(s: LayoutStore): WorkspaceState {
  return {
    layouts: s.layouts,
    activeLayoutId: s.activeLayoutId,
    maximizedPaneId: null,
    channelContexts: s.channelContexts,
    globalContext: s.globalContext,
    theme: s.theme,
  };
}
