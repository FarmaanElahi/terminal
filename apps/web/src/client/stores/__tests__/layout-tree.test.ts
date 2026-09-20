import { describe, expect, it } from "vitest";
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
} from "../layout-tree";
import type { LayoutNode, PaneNode, SplitNode } from "../../types/layout";

describe("layout-tree operations", () => {
  it("creates pane and default layout correctly", () => {
    const pane = createPane("chart");
    expect(pane.type).toBe("pane");
    expect(pane.tabs.length).toBe(1);
    expect(pane.tabs[0]?.title).toBe("Chart");

    const layout = createDefaultLayout();
    expect(layout.name).toBe("Layout 1");
    expect(layout.root.type).toBe("pane");
  });

  it("finds node by id in nested split hierarchy", () => {
    const child1 = createPane("chart");
    const child2 = createPane("watchlist");
    const root: SplitNode = {
      type: "split",
      id: "root-split",
      direction: "horizontal",
      children: [child1, child2],
      sizes: [0.5, 0.5],
    };

    expect(findNode(root, child1.id)).toBe(child1);
    expect(findNode(root, child2.id)).toBe(child2);
    expect(findNode(root, "non-existent")).toBeNull();
  });

  it("removes node and auto-collapses single-child split", () => {
    const child1 = createPane("chart");
    const child2 = createPane("watchlist");
    const root: SplitNode = {
      type: "split",
      id: "root-split",
      direction: "horizontal",
      children: [child1, child2],
      sizes: [0.5, 0.5],
    };

    const remaining = removeNode(root, child1.id);
    expect(remaining).not.toBeNull();
    // After removing child1, root split collapses to single child2
    expect(remaining?.id).toBe(child2.id);
    expect(remaining?.type).toBe("pane");
  });

  it("creates directional splits from drop zones", () => {
    const target = createPane("chart");
    const incoming = createPane("watchlist");

    const northSplit = createSplitFromDrop(target, incoming, "north");
    expect(northSplit.direction).toBe("horizontal");
    expect(northSplit.children[0]?.id).toBe(incoming.id);
    expect(northSplit.children[1]?.id).toBe(target.id);

    const southSplit = createSplitFromDrop(target, incoming, "south");
    expect(southSplit.direction).toBe("horizontal");
    expect(southSplit.children[0]?.id).toBe(target.id);
    expect(southSplit.children[1]?.id).toBe(incoming.id);

    const westSplit = createSplitFromDrop(target, incoming, "west");
    expect(westSplit.direction).toBe("vertical");
    expect(westSplit.children[0]?.id).toBe(incoming.id);
    expect(westSplit.children[1]?.id).toBe(target.id);

    const eastSplit = createSplitFromDrop(target, incoming, "east");
    expect(eastSplit.direction).toBe("vertical");
    expect(eastSplit.children[0]?.id).toBe(target.id);
    expect(eastSplit.children[1]?.id).toBe(incoming.id);
  });

  it("mutates node immutably", () => {
    const pane = createPane("chart");
    const mutated = mutateNode(pane, pane.id, (node) => {
      if (node.type === "pane") {
        return { ...node, activeTabIndex: 3 };
      }
      return node;
    });

    expect(mutated.id).toBe(pane.id);
    if (mutated.type === "pane") {
      expect(mutated.activeTabIndex).toBe(3);
    }
  });

  it("sanitizes legacy chart tab titles", () => {
    const legacyPane: PaneNode = {
      type: "pane",
      id: "p1",
      tabs: [
        {
          id: "t1",
          widgetType: "chart",
          title: "TradingView Chart",
          settings: {},
          channelColor: null,
        },
      ],
      activeTabIndex: 0,
    };

    const clean = sanitizeNode(legacyPane);
    if (clean.type === "pane") {
      expect(clean.tabs[0]?.title).toBe("Chart");
    }
  });

  it("generates fresh unique IDs recursively", () => {
    const child1 = createPane("chart");
    const child2 = createPane("watchlist");
    const root: SplitNode = {
      type: "split",
      id: "root-split",
      direction: "horizontal",
      children: [child1, child2],
      sizes: [0.5, 0.5],
    };

    const cloned = recursiveGenerateIds(root);
    expect(cloned.id).not.toBe(root.id);
    if (cloned.type === "split") {
      expect(cloned.children[0]?.id).not.toBe(child1.id);
      expect(cloned.children[1]?.id).not.toBe(child2.id);
    }
  });

  it("resolves default titles for Kite portfolio widgets", () => {
    expect(getWidgetDefaultTitle("kite")).toBe("Kite Position/Hold/Order");
    expect(getWidgetDefaultTitle("positions")).toBe("Kite Position/Hold/Order");
    expect(getWidgetDefaultTitle("holdings")).toBe("Kite Position/Hold/Order");
    expect(getWidgetDefaultTitle("orders")).toBe("Kite Position/Hold/Order");
  });
});
