import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasWorkspace } from "../../src/workspace/index.js";
import type { KeyBinding } from "../../src/workspace/keymap.js";
import { createHost, FakeElement, installFakeDom } from "../helpers/fake-dom.js";
import type { FakeEvent } from "../helpers/fake-dom.js";

function find(
  element: FakeElement,
  predicate: (candidate: FakeElement) => boolean,
): FakeElement | null {
  if (predicate(element)) return element;
  for (const child of element.children) {
    const match = find(child, predicate);
    if (match) return match;
  }
  return null;
}

function keydown(
  host: FakeElement,
  key: string,
  options: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    target?: FakeElement;
  } = {},
): void {
  const event = {
    type: "keydown",
    key,
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
    altKey: options.altKey ?? false,
    shiftKey: options.shiftKey ?? false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
  if (options.target) {
    Object.defineProperty(event, "target", {
      get: () => options.target,
      set: () => {},
      configurable: true,
    });
  }
  host.dispatchEvent(event as unknown as FakeEvent);
}

function binding(id: string, keys: string | readonly string[], run = vi.fn(), scope: KeyBinding["scope"] = "workspace"): KeyBinding {
  return {
    id,
    keys,
    label: id,
    category: "Test",
    scope,
    run,
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("workspace keymap", () => {
  it("registers bindings and dispatches normalized chords", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    const run = vi.fn();
    const off = workspace.keymap.register(binding("test.plain", "x", run));
    keydown(root, "x");
    expect(run).toHaveBeenCalledTimes(1);

    off();
    keydown(root, "x");
    expect(run).toHaveBeenCalledTimes(1);
    workspace.destroy();
  });

  it("supports mod chords and chart scope while suppressing typed input", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    const workspaceRun = vi.fn();
    const chartRun = vi.fn();
    workspace.keymap.register(binding("test.mod", "mod+j", workspaceRun));
    workspace.keymap.register(binding("test.chart", "x", chartRun, "chart"));

    keydown(root, "j", { ctrlKey: true });
    expect(workspaceRun).toHaveBeenCalledTimes(1);

    const cell = find(root, (candidate) => candidate.hasAttribute("data-atlas-workspace-cell"));
    if (!cell) throw new Error("Missing cell.");
    keydown(root, "x", { target: cell });
    expect(chartRun).toHaveBeenCalledTimes(1);

    const input = document.createElement("input");
    keydown(root, "x", { target: input as unknown as FakeElement });
    expect(chartRun).toHaveBeenCalledTimes(1);
    workspace.destroy();
  });

  it("rejects remap conflicts and persists accepted overrides", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));
    const firstRun = vi.fn();
    const secondRun = vi.fn();
    workspace.keymap.register(binding("test.first", "x", firstRun));
    workspace.keymap.register(binding("test.second", "y", secondRun));

    workspace.keymap.rebind("test.second", "x");
    expect(errors.some((message) => /conflict/i.test(message))).toBe(true);
    expect(workspace.keymap.bindings().find((item) => item.id === "test.second")?.keys).toEqual(["y"]);

    workspace.keymap.rebind("test.second", "mod+shift+y");
    expect(workspace.keymap.bindings().find((item) => item.id === "test.second")?.keys).toEqual([
      "mod+shift+y",
    ]);
    expect(workspace.getState().keymap.overrides["test.second"]).toEqual(["mod+shift+y"]);
    keydown(root, "y", { ctrlKey: true, shiftKey: true });
    expect(secondRun).toHaveBeenCalledTimes(1);

    workspace.keymap.reset("test.second");
    expect(workspace.keymap.bindings().find((item) => item.id === "test.second")?.keys).toEqual(["y"]);
    workspace.destroy();
  });

  it("opens the shortcuts panel with every binding exactly once", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    workspace.keymap.register(binding("test.panel", "mod+u"));
    keydown(root, "?", { shiftKey: true });
    const panel = find(root, (candidate) => candidate.hasAttribute("data-atlas-shortcuts-panel"));
    expect(panel).toBeTruthy();
    if (!panel) return;
    const rows: FakeElement[] = [];
    const collect = (element: FakeElement) => {
      if (element.hasAttribute("data-atlas-shortcuts-binding")) rows.push(element);
      for (const child of element.children) collect(child);
    };
    collect(panel);
    const bindings = workspace.keymap.bindings();
    expect(rows).toHaveLength(bindings.length);
    const ids = rows.map((row) => row.getAttribute("data-atlas-shortcuts-binding"));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("workspace.shortcuts");
    expect(ids).toContain("edit.undo");
    workspace.destroy();
  });

  it("routes chart shortcuts through the workspace keymap", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    const chart = workspace.activeCell.chart;
    if (!chart) throw new Error("Missing active chart.");
    const undo = vi.spyOn(chart, "undo");
    const cell = find(root, (candidate) => candidate.hasAttribute("data-atlas-workspace-cell"));
    if (!cell) throw new Error("Missing cell.");
    keydown(root, "z", { ctrlKey: true, target: cell });
    expect(undo).toHaveBeenCalledTimes(1);
    workspace.destroy();
  });

  it("removes its listener on destroy", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    const run = vi.fn();
    workspace.keymap.register(binding("test.destroy", "x", run));
    workspace.destroy();
    keydown(root, "x");
    expect(run).not.toHaveBeenCalled();
  });
});
