import { beforeEach, describe, expect, it } from "vitest";

import { WorkspaceLayoutPicker } from "../../src/workspace/layout-picker.js";
import { DEFAULT_WORKSPACE_SYNC } from "../../src/workspace/state.js";
import { FakeElement, installFakeDom } from "../helpers/fake-dom.js";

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

function click(element: FakeElement): void {
  element.dispatchEvent({
    type: "click",
    preventDefault: () => {},
    stopPropagation: () => {},
  });
}

beforeEach(() => {
  installFakeDom();
});

describe("WorkspaceLayoutPicker", () => {
  it("selects an arbitrary rectangle and reports sync switches", () => {
    const layouts: { rows: number; cols: number }[] = [];
    const syncChanges: { key: string; value: boolean }[] = [];
    const picker = new WorkspaceLayoutPicker({
      document,
      layout: { rows: 1, cols: 1 },
      sync: { ...DEFAULT_WORKSPACE_SYNC },
      onLayout: (layout) => layouts.push(layout),
      onSync: (key, value) => syncChanges.push({ key, value }),
    });
    const root = picker.element as unknown as FakeElement;
    const trigger = root.children[0];
    if (!trigger) throw new Error("Missing layout trigger.");
    expect(trigger.textContent).toBe("1×1");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(picker.isOpen).toBe(true);

    const target = find(
      root,
      (candidate) =>
        candidate.getAttribute("data-layout-rows") === "2" &&
        candidate.getAttribute("data-layout-cols") === "3",
    );
    if (!target) throw new Error("Missing 2x3 layout target.");
    click(target);
    expect(layouts).toEqual([{ rows: 2, cols: 3 }]);
    expect(picker.isOpen).toBe(false);

    const symbolInput = find(
      root,
      (candidate) => candidate.getAttribute("data-atlas-sync-key") === "symbol",
    );
    if (!symbolInput) throw new Error("Missing symbol sync switch.");
    (symbolInput as unknown as { checked: boolean }).checked = true;
    symbolInput.dispatchEvent({
      type: "change",
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    expect(syncChanges).toEqual([{ key: "symbol", value: true }]);

    picker.setLayout({ rows: 3, cols: 4 });
    expect(trigger.textContent).toBe("3×4");
    const active = find(
      root,
      (candidate) =>
        candidate.getAttribute("data-layout-rows") === "3" &&
        candidate.getAttribute("data-layout-cols") === "4",
    );
    expect(active?.getAttribute("data-layout-active")).toBe("true");
    picker.destroy();
    expect((picker.element as unknown as FakeElement).parentNode).toBeNull();
  });

  it("can be disabled for single-chart mode", () => {
    const picker = new WorkspaceLayoutPicker({
      document,
      layout: { rows: 1, cols: 1 },
      sync: { ...DEFAULT_WORKSPACE_SYNC },
      onLayout: () => {},
      onSync: () => {},
    });
    picker.setEnabled(false);
    expect(picker.element.getAttribute("aria-disabled")).toBe("true");
    picker.open();
    expect(picker.isOpen).toBe(false);
    picker.destroy();
  });
});
