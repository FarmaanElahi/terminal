import { beforeEach, describe, expect, it } from "vitest";

import { AtlasWorkspace } from "../../src/workspace/index.js";
import { WorkspaceManager } from "../../src/workspace/manager.js";
import { WorkspacePicker } from "../../src/workspace/picker.js";
import type { WorkspaceStateDefaults } from "../../src/workspace/state.js";
import { createMemoryStorage } from "../../src/workspace/storage.js";
import { createHost, FakeElement, installFakeDom } from "../helpers/fake-dom.js";

const DEFAULTS: WorkspaceStateDefaults = {
  layout: { rows: 1, cols: 1 },
  header: true,
  symbol: "MSFT",
  timeframe: "1D",
  chartType: "candle",
};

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

function findByAction(root: FakeElement, action: string): FakeElement {
  const element = find(
    root,
    (candidate) => candidate.getAttribute("data-atlas-picker-action") === action,
  );
  if (!element) throw new Error(`Missing picker action "${action}".`);
  return element;
}

function setInputValue(element: FakeElement, value: string): void {
  (element as unknown as { value: string }).value = value;
}

function click(element: FakeElement): void {
  element.dispatchEvent({
    type: "click",
    preventDefault: () => {},
    stopPropagation: () => {},
  });
}

function keydown(element: FakeElement, key: string): void {
  element.dispatchEvent({
    type: "keydown",
    preventDefault: () => {},
    stopPropagation: () => {},
    key,
  } as unknown as Parameters<FakeElement["dispatchEvent"]>[0]);
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  installFakeDom();
});

describe("WorkspacePicker", () => {
  it("renders accessible workspace rows with the active state", async () => {
    const storage = createMemoryStorage();
    const manager = new WorkspaceManager({ storage, defaults: DEFAULTS });
    await manager.initialize();
    const host = createHost() as unknown as FakeElement;
    const picker = new WorkspacePicker({ host: host as unknown as HTMLElement, manager, theme: "dark" });
    picker.open();

    const root = host.children[0];
    expect(root).toBeDefined();
    if (!root) return;
    expect(root.getAttribute("data-atlas-workspace-picker")).toBe("");
    expect(root.getAttribute("role")).toBe("dialog");
    expect(root.getAttribute("aria-modal")).toBe("true");
    expect(root.getAttribute("data-atlas-theme")).toBe("dark");
    expect(root.getAttribute("aria-labelledby")).toBeTruthy();

    const title = find(root, (candidate) => candidate.tagName === "H2");
    expect(title?.textContent).toBe("Workspaces");
    expect(find(root, (candidate) => candidate.getAttribute("aria-label") === "New workspace name")).toBeTruthy();
    expect(find(root, (candidate) => candidate.getAttribute("data-atlas-picker-active") === "true")).toBeTruthy();

    picker.setTheme("light");
    expect(root.getAttribute("data-atlas-theme")).toBe("light");
    picker.destroy();
  });

  it("creates, switches, renames, and deletes workspaces", async () => {
    const storage = createMemoryStorage();
    const manager = new WorkspaceManager({ storage, defaults: DEFAULTS });
    await manager.initialize();
    const host = createHost() as unknown as FakeElement;
    const picker = new WorkspacePicker({ host: host as unknown as HTMLElement, manager });
    picker.open();
    let root = host.children[0];
    if (!root) throw new Error("picker did not open");

    const newInput = find(
      root,
      (candidate) => candidate.getAttribute("data-atlas-picker-input") === "new",
    );
    if (!newInput) throw new Error("missing create input");
    setInputValue(newInput, "Research");
    click(findByAction(root, "create"));
    await settle();

    expect(manager.list()).toHaveLength(2);
    expect(manager.active().name).toBe("Research");
    const created = manager.active();
    root = host.children[0];
    if (!root) throw new Error("picker closed unexpectedly");
    const createdRow = find(
      root,
      (candidate) =>
        candidate.getAttribute("data-atlas-workspace-id") === created.id &&
        candidate.getAttribute("data-atlas-picker-row") !== null,
    );
    expect(createdRow?.getAttribute("data-atlas-picker-active")).toBe("true");

    const renameButton = find(
      createdRow ?? root,
      (candidate) =>
        candidate.getAttribute("data-atlas-picker-action") === "rename" &&
        candidate.getAttribute("data-atlas-workspace-target") === created.id,
    );
    if (!renameButton) throw new Error("missing rename action");
    click(renameButton);
    root = host.children[0];
    if (!root) throw new Error("picker closed unexpectedly");
    const renameInput = find(
      root,
      (candidate) => candidate.getAttribute("data-atlas-picker-input") === "rename",
    );
    if (!renameInput) throw new Error("missing rename input");
    setInputValue(renameInput, "Renamed");
    click(findByAction(root, "rename-save"));
    await settle();
    expect(manager.active().name).toBe("Renamed");

    const deleteButton = find(
      root,
      (candidate) =>
        candidate.getAttribute("data-atlas-picker-action") === "delete" &&
        candidate.getAttribute("data-atlas-workspace-target") === created.id,
    );
    if (!deleteButton) throw new Error("missing delete action");
    click(deleteButton);
    root = host.children[0];
    if (!root) throw new Error("picker closed unexpectedly");
    expect(find(root, (candidate) => candidate.getAttribute("data-atlas-picker-confirm") === created.id)).toBeTruthy();
    click(findByAction(root, "delete-confirm"));
    await settle();

    expect(manager.list()).toHaveLength(1);
    expect(manager.active().name).not.toBe("Renamed");
    picker.destroy();
  });

  it("switches the active workspace from the list", async () => {
    const storage = createMemoryStorage();
    const manager = new WorkspaceManager({ storage, defaults: DEFAULTS });
    await manager.initialize();
    const initial = manager.active();
    await manager.create({ name: "Research" });
    await manager.switch(manager.list().find((meta) => meta.name === "Research")?.id ?? initial.id);

    const host = createHost() as unknown as FakeElement;
    const picker = new WorkspacePicker({ host: host as unknown as HTMLElement, manager });
    picker.open();
    const root = host.children[0];
    if (!root) throw new Error("picker did not open");
    expect(manager.active().id).not.toBe(initial.id);

    const switchButton = find(
      root,
      (candidate) =>
        candidate.getAttribute("data-atlas-picker-action") === "switch" &&
        candidate.getAttribute("data-atlas-workspace-target") === initial.id,
    );
    if (!switchButton) throw new Error("missing switch action");
    click(switchButton);
    await settle();

    expect(manager.active().id).toBe(initial.id);
    const activeRow = find(
      host.children[0] ?? root,
      (candidate) =>
        candidate.getAttribute("data-atlas-picker-row") !== null &&
        candidate.getAttribute("data-atlas-picker-active") === "true",
    );
    expect(activeRow?.getAttribute("data-atlas-workspace-id")).toBe(initial.id);
    picker.destroy();
  });

  it("opens through the workspace manager and closes on Escape", async () => {
    const storage = createMemoryStorage();
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { storage });
    await workspace.whenReady();

    workspace.workspaces.openPicker();
    const pickerRoot = find(host, (candidate) => candidate.hasAttribute("data-atlas-workspace-picker"));
    expect(pickerRoot).toBeDefined();
    if (!pickerRoot) return;

    keydown(pickerRoot, "Escape");
    expect(find(host, (candidate) => candidate.hasAttribute("data-atlas-workspace-picker"))).toBeNull();

    workspace.destroy();
    expect(host.children).toHaveLength(0);
  });
});
