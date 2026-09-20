/**
 * Pure Layout Tree Operations.
 *
 * Implements immutable tree manipulation algorithms for the tiling layout engine:
 * searching, removing, mutating, cloning, and split node creation.
 * Pure functions with zero side effects.
 */

import { v4 as uuidv4 } from "uuid";
import { getWidget } from "../lib/widget-registry.js";
import type {
  DropZone,
  LayoutNode,
  LayoutTab,
  PaneNode,
  SplitNode,
} from "../types/layout.js";

/**
 * Generates an 8-character unique identifier for tree nodes and tabs.
 */
export function uid(): string {
  return uuidv4().slice(0, 8);
}

/**
 * Resolves the display title for a widget type from registry or defaults.
 */
export function getWidgetDefaultTitle(widgetType: string): string {
  const def = getWidget(widgetType);
  if (def?.title) return def.title;
  if (
    widgetType === "chart" ||
    widgetType === "upstox_chart" ||
    widgetType === "unified_chart"
  ) {
    return "Chart";
  }
  if (widgetType === "watchlist") return "Watchlist";
  if (
    widgetType === "kite" ||
    widgetType === "positions" ||
    widgetType === "holdings" ||
    widgetType === "orders"
  ) {
    return "Kite Position/Hold/Order";
  }
  return (
    widgetType.charAt(0).toUpperCase() + widgetType.slice(1).replace(/_/g, " ")
  );
}

/**
 * Creates a new single-tab pane node for the specified widget type.
 */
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

/**
 * Constructs the standard fallback initial layout with a single chart pane.
 */
export function createDefaultLayout(): LayoutTab {
  return {
    id: uid(),
    name: "Layout 1",
    root: createPane("chart", { symbol: "NSE:NIFTY", interval: "15" }),
    floatingWindows: [],
  };
}

/**
 * Recursively locates a node by ID in a layout tree.
 */
export function findNode(root: LayoutNode, id: string): LayoutNode | null {
  if (root.id === id) return root;
  if (root.type === "split") {
    for (const child of root.children) {
      const found = findNode(child, id);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * Deep clones a layout node hierarchy with fresh unique IDs.
 */
export function recursiveGenerateIds(node: LayoutNode): LayoutNode {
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
 * Removes a target node from the tree and auto-collapses single-child splits.
 * Returns null if the root itself was removed.
 */
export function removeNode(
  root: LayoutNode,
  targetId: string,
): LayoutNode | null {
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

/**
 * Immutably updates the node matching targetId using the transform function fn.
 */
export function mutateNode(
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

/**
 * Creates a new SplitNode from a drop interaction (North, South, East, West),
 * standardizing orientation and relative ordering.
 */
export function createSplitFromDrop(
  targetNode: LayoutNode,
  newPane: LayoutNode,
  zone: DropZone,
): SplitNode {
  const direction: "horizontal" | "vertical" =
    zone === "north" || zone === "south" ? "horizontal" : "vertical";
  const first = zone === "north" || zone === "west" ? newPane : targetNode;
  const second = zone === "north" || zone === "west" ? targetNode : newPane;
  return {
    type: "split",
    id: uid(),
    direction,
    children: [first, second],
    sizes: [0.5, 0.5],
  };
}

/**
 * Normalizes legacy tab titles to standard labels.
 */
export function sanitizeNode(node: LayoutNode): LayoutNode {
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
