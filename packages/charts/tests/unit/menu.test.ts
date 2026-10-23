import { describe, expect, it } from "vitest";

import {
  buildChartMenu,
  buildDrawingMenu,
  findMenuEntry,
} from "../../src/core/menu.js";
import type { MenuState } from "../../src/core/menu.js";
import { shortcutById } from "../../src/core/shortcuts.js";

function state(overrides: Partial<MenuState> = {}): MenuState {
  return {
    hasData: true,
    drawing: {
      count: 0,
      hiddenCount: 0,
      selected: null,
      clipboard: false,
    },
    studies: {
      active: null,
      options: [
        { id: "sma", name: "Simple Moving Average" },
        { id: "macd", name: "MACD" },
      ],
    },
    alerts: { count: 0, canCreate: true },
    workspace: null,
    capabilities: { clipboardText: true, clipboardRead: true, clipboardImage: true },
    ...overrides,
  };
}

const selectedDrawing = {
  id: "drawing-1",
  type: "trendline",
  label: "Trend line",
  locked: false,
  hidden: false,
  canMoveForward: true,
  canMoveBackward: false,
};

describe("context-menu model", () => {
  it("groups the chart menu and enables data-backed view actions", () => {
    const groups = buildChartMenu(state());
    expect(groups.map((group) => group.id)).toEqual(["chart", "drawings", "studies", "alerts"]);
    for (const id of [
      "chart.reset-view",
      "chart.fit-content",
      "chart.auto-scale",
      "chart.settings",
      "chart.copy-image",
      "chart.copy-data",
      "chart.copy-state",
      "chart.paste-state",
      "chart.save-template",
      "chart.load-template",
      "drawings.remove-all",
      "studies.add",
      "alerts.create",
    ]) {
      expect(findMenuEntry(groups, id), id).not.toBeNull();
    }
    expect(findMenuEntry(groups, "chart.reset-view")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "studies.add")?.submenu).toHaveLength(2);
  });

  it("disables actions with explicit reasons when prerequisites are missing", () => {
    const groups = buildChartMenu(state({
      hasData: false,
      capabilities: { clipboardText: false, clipboardRead: false, clipboardImage: false },
    }));
    const reset = findMenuEntry(groups, "chart.reset-view");
    expect(reset?.enabled).toBe(false);
    expect(reset?.reason).toBe("No bars are loaded");
    const copyImage = findMenuEntry(groups, "chart.copy-image");
    expect(copyImage?.reason).toContain("Clipboard image");
    expect(findMenuEntry(groups, "chart.paste-state")?.reason).toContain("Clipboard text reads");
    expect(findMenuEntry(groups, "drawings.copy")?.reason).toBe("Select a drawing first");
    expect(findMenuEntry(groups, "drawings.paste")?.reason).toBe("The drawing clipboard is empty");
    expect(findMenuEntry(groups, "drawings.remove-all")?.reason).toBe("There are no drawings to remove");
    expect(findMenuEntry(groups, "studies.settings")?.reason).toBe("Add an indicator first");
    expect(findMenuEntry(groups, "alerts.create")?.reason).toBe("No bars are loaded");
    expect(findMenuEntry(groups, "trading.buy")?.reason).toContain("No trading integration");
  });

  it("separates clipboard write and read capabilities", () => {
    const groups = buildChartMenu(state({
      capabilities: { clipboardText: true, clipboardRead: false, clipboardImage: false },
    }));
    expect(findMenuEntry(groups, "chart.copy-state")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "chart.paste-state")?.enabled).toBe(false);
    expect(findMenuEntry(groups, "chart.paste-state")?.reason).toContain("reads");
  });

  it("keeps locked drawings protected while allowing copy and order changes", () => {
    const groups = buildChartMenu(state({
      drawing: {
        count: 3,
        hiddenCount: 0,
        selected: { ...selectedDrawing, locked: true, canMoveForward: true },
        clipboard: true,
      },
    }));
    expect(findMenuEntry(groups, "drawings.lock")?.checked).toBe(true);
    expect(findMenuEntry(groups, "drawings.lock")?.label).toBe("Unlock drawing");
    expect(findMenuEntry(groups, "drawings.remove-selected")?.enabled).toBe(false);
    expect(findMenuEntry(groups, "drawings.remove-selected")?.reason).toBe("Unlock the drawing first");
    expect(findMenuEntry(groups, "drawings.copy")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "drawings.forward")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "drawings.backward")?.enabled).toBe(false);
    expect(findMenuEntry(groups, "drawings.show-all")?.enabled).toBe(false);
  });

  it("surfaces hidden drawings and blocks impossible order moves", () => {
    const groups = buildChartMenu(state({
      drawing: {
        count: 2,
        hiddenCount: 2,
        selected: { ...selectedDrawing, hidden: true, canMoveForward: false, canMoveBackward: true },
        clipboard: true,
      },
    }));
    expect(findMenuEntry(groups, "drawings.hide")?.label).toBe("Show drawing");
    expect(findMenuEntry(groups, "drawings.show-all")?.label).toContain("2");
    expect(findMenuEntry(groups, "drawings.show-all")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "drawings.forward")?.reason).toBe("Already on top");
    expect(findMenuEntry(groups, "drawings.backward")?.enabled).toBe(true);
  });

  it("targets the active study for hide, settings, remove, and pane moves", () => {
    const groups = buildChartMenu(state({
      studies: {
        active: { id: "study-1", name: "MACD", visible: false, pane: "separate" },
        options: [{ id: "macd", name: "MACD" }],
      },
    }));
    expect(findMenuEntry(groups, "studies.toggle")?.label).toBe("Show MACD");
    expect(findMenuEntry(groups, "studies.toggle")?.checked).toBeUndefined();
    expect(findMenuEntry(groups, "studies.settings")?.label).toContain("MACD");
    expect(findMenuEntry(groups, "studies.remove")?.label).toContain("MACD");
    expect(findMenuEntry(groups, "studies.move.separate")?.checked).toBe(true);
    expect(findMenuEntry(groups, "studies.move.main")?.checked).toBe(false);
  });

  it("shows drawing-specific actions in paint order, with disable reasons", () => {
    const groups = buildDrawingMenu(state({
      drawing: {
        count: 2,
        hiddenCount: 0,
        selected: selectedDrawing,
        clipboard: false,
      },
    }));
    expect(groups[0]?.label).toContain("Trend line");
    for (const id of [
      "drawing.style",
      "drawing.coordinates",
      "drawing.lock",
      "drawing.hide",
      "drawing.copy",
      "drawing.duplicate",
      "drawing.bring-forward",
      "drawing.send-backward",
      "drawing.remove",
    ]) {
      expect(findMenuEntry(groups, id), id).not.toBeNull();
    }
    expect(findMenuEntry(groups, "drawing.bring-forward")?.enabled).toBe(true);
    expect(findMenuEntry(groups, "drawing.send-backward")?.reason).toBe("Already at the back");
    expect(findMenuEntry(groups, "drawing.remove")?.danger).toBe(true);
  });

  it("omits workspace when absent and exposes it when a command bridge exists", () => {
    expect(buildChartMenu(state()).some((group) => group.id === "workspace")).toBe(false);
    const groups = buildChartMenu(state({
      workspace: {
        available: true,
        layout: "split",
        syncSymbol: true,
        syncTimeframe: false,
        commandBridge: true,
      },
    }));
    expect(groups.some((group) => group.id === "workspace")).toBe(true);
    expect(findMenuEntry(groups, "workspace.layout.split")?.checked).toBe(true);
    expect(findMenuEntry(groups, "workspace.sync.symbol")?.checked).toBe(true);
    expect(findMenuEntry(groups, "workspace.sync.timeframe")?.enabled).toBe(true);
  });

  it("explains an unavailable workspace command bridge", () => {
    const groups = buildChartMenu(state({
      workspace: {
        available: true,
        layout: "single",
        syncSymbol: false,
        syncTimeframe: false,
        commandBridge: false,
      },
    }));
    expect(findMenuEntry(groups, "workspace.layout.single")?.enabled).toBe(false);
    expect(findMenuEntry(groups, "workspace.layout.single")?.reason).toContain("command bridge");
  });

  it("only references shortcut ids that exist in the registry", () => {
    const groups = [
      ...buildChartMenu(state({
        drawing: {
          count: 1,
          hiddenCount: 0,
          selected: selectedDrawing,
          clipboard: true,
        },
      })),
      ...buildDrawingMenu(state({
        drawing: {
          count: 1,
          hiddenCount: 0,
          selected: selectedDrawing,
          clipboard: true,
        },
      })),
    ];
    for (const group of groups) {
      for (const item of group.items) {
        if (item.shortcutId) expect(shortcutById(item.shortcutId), item.shortcutId).not.toBeNull();
        for (const child of item.submenu ?? []) {
          if (child.shortcutId) expect(shortcutById(child.shortcutId), child.shortcutId).not.toBeNull();
        }
      }
    }
  });
});
