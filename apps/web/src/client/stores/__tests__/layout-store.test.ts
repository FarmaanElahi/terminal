import { describe, it, expect, beforeEach } from "vitest";
import { useLayoutStore, createDefaultLayout } from "../layout-store.js";
import { registerAllWidgets } from "../../lib/register-widgets.js";
import { getAllWidgets, getWidget } from "../../lib/widget-registry.js";

describe("Widget Registry", () => {
  beforeEach(() => {
    registerAllWidgets();
  });

  it("registers chart and watchlist widgets", () => {
    const widgets = getAllWidgets();
    expect(widgets.length).toBeGreaterThanOrEqual(2);

    const chartWidget = getWidget("chart");
    expect(chartWidget).toBeDefined();
    expect(chartWidget?.type).toBe("chart");
    expect(chartWidget?.title).toBe("Chart");

    const watchlistWidget = getWidget("watchlist");
    expect(watchlistWidget).toBeDefined();
    expect(watchlistWidget?.type).toBe("watchlist");
  });
});

describe("Layout Store", () => {
  beforeEach(() => {
    registerAllWidgets();
    useLayoutStore.getState().resetToDefaultLayout();
  });

  it("initializes with single pane chart layout", () => {
    const activeLayout = useLayoutStore.getState().getActiveLayout();
    expect(activeLayout).not.toBeNull();
    if (!activeLayout) return;

    expect(activeLayout.name).toBe("Layout 1");
    expect(activeLayout.root.type).toBe("pane");
    if (activeLayout.root.type === "pane") {
      expect(activeLayout.root.tabs.length).toBe(1);
      const tab = activeLayout.root.tabs[0];
      expect(tab?.widgetType).toBe("chart");
      expect(tab?.title).toBe("Chart");
    }
  });

  it("can split a pane into two panes", () => {
    const activeLayout = useLayoutStore.getState().getActiveLayout();
    if (!activeLayout || activeLayout.root.type !== "pane") return;

    const rootPaneId = activeLayout.root.id;
    useLayoutStore.getState().splitPane(rootPaneId, "horizontal", "watchlist");

    const updatedLayout = useLayoutStore.getState().getActiveLayout();
    if (!updatedLayout) return;

    expect(updatedLayout.root.type).toBe("split");
    if (updatedLayout.root.type === "split") {
      expect(updatedLayout.root.direction).toBe("horizontal");
      expect(updatedLayout.root.children.length).toBe(2);
    }
  });

  it("can add tabs to a pane and switch between them", () => {
    const activeLayout = useLayoutStore.getState().getActiveLayout();
    if (!activeLayout || activeLayout.root.type !== "pane") return;

    const rootPaneId = activeLayout.root.id;
    useLayoutStore.getState().addTab(rootPaneId, "watchlist");

    const updatedLayout = useLayoutStore.getState().getActiveLayout();
    if (!updatedLayout || updatedLayout.root.type !== "pane") return;

    expect(updatedLayout.root.tabs.length).toBe(2);
    expect(updatedLayout.root.activeTabIndex).toBe(1);
    const secondTab = updatedLayout.root.tabs[1];
    expect(secondTab?.widgetType).toBe("watchlist");
  });

  it("can assign channel color and sync symbol", () => {
    const activeLayout = useLayoutStore.getState().getActiveLayout();
    if (!activeLayout || activeLayout.root.type !== "pane") return;

    const firstTab = activeLayout.root.tabs[0];
    if (!firstTab) return;

    useLayoutStore.getState().setTabChannel(firstTab.id, "blue");
    useLayoutStore.getState().updateChannelContext("blue", { symbol: "NSE:TCS" });

    const state = useLayoutStore.getState();
    expect(state.channelContexts.blue.symbol).toBe("NSE:TCS");
  });
});
