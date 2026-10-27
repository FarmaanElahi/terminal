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

function click(element: FakeElement): void {
  element.dispatchEvent({
    type: "click",
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  });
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

  it("starts with no default bindings and does not fire legacy shortcuts", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");
    expect(workspace.keymap.bindings()).toEqual([]);

    keydown(root, "?", { shiftKey: true });
    keydown(root, "k", { ctrlKey: true });
    keydown(root, "i", { ctrlKey: true });
    expect(find(root, (candidate) => candidate.hasAttribute("data-atlas-shortcuts-panel"))).toBeNull();
    workspace.destroy();
  });

  it("opens an empty shortcuts panel and lists only host bindings", async () => {
    const workspace = new AtlasWorkspace(createHost());
    await workspace.whenReady();
    const root = (workspace.getHost() as unknown as FakeElement).children[0];
    if (!root) throw new Error("Missing workspace root.");

    workspace.keymap.openPanel();
    const panel = find(root, (candidate) => candidate.hasAttribute("data-atlas-shortcuts-panel"));
    expect(panel).toBeTruthy();
    if (!panel) return;
    expect(find(panel, (candidate) => candidate.hasAttribute("data-atlas-shortcuts-empty"))).toBeTruthy();
    const close = find(panel, (candidate) => candidate.getAttribute("data-atlas-shortcuts-action") === "close-shortcuts");
    if (!close) throw new Error("Missing close button.");
    click(close);

    workspace.keymap.register(binding("test.panel", "mod+u"));
    workspace.keymap.openPanel();
    const reopened = find(root, (candidate) => candidate.hasAttribute("data-atlas-shortcuts-panel"));
    if (!reopened) throw new Error("Missing shortcuts panel.");
    const rows: FakeElement[] = [];
    const collect = (element: FakeElement) => {
      if (element.hasAttribute("data-atlas-shortcuts-binding")) rows.push(element);
      for (const child of element.children) collect(child);
    };
    collect(reopened);
    const bindings = workspace.keymap.bindings();
    expect(bindings.map((item) => item.id)).toEqual(["test.panel"]);
    expect(rows).toHaveLength(bindings.length);
    expect(rows[0]?.getAttribute("data-atlas-shortcuts-binding")).toBe("test.panel");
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
