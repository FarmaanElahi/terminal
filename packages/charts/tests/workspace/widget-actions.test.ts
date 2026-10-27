import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import type { Bar } from "../../src/core/types.js";
import {
  AtlasWorkspace,
  registerWidgetAction,
} from "../../src/workspace/index.js";
import { clearContributionRegistries } from "../../src/workspace/registry.js";
import type { WidgetActionContext, WidgetActionDescriptor } from "../../src/workspace/widget-action.js";
import { createHost, FakeElement, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 10 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function fakeFeed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
    timeframeConfig: { supportedTimeframes: ["1D"], defaultTimeframe: "1D" },
  };
}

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

function byAttribute(root: FakeElement, attribute: string, value?: string): FakeElement {
  const element = find(root, (candidate) =>
    value === undefined
      ? candidate.hasAttribute(attribute)
      : candidate.getAttribute(attribute) === value,
  );
  if (!element) throw new Error(`Missing ${attribute}=${value ?? ""}`);
  return element;
}

function click(element: FakeElement): void {
  element.dispatchEvent({
    type: "click",
    preventDefault: () => {},
    stopPropagation: () => {},
  });
}

async function until(predicate: () => boolean, attempts = 40): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    flushAnimationFrames();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition was not met.");
}

function action(overrides: Partial<WidgetActionDescriptor> & Pick<WidgetActionDescriptor, "id" | "label" | "icon" | "run">): WidgetActionDescriptor {
  return overrides;
}

beforeEach(() => {
  clearContributionRegistries();
  installFakeDom();
});

describe("workspace widget actions", () => {
  it("renders deterministic left and right action slots", async () => {
    registerWidgetAction(action({
      id: "test.action.late",
      label: "Late",
      icon: "list",
      order: 20,
      align: "left",
      run: () => {},
    }));
    registerWidgetAction(action({
      id: "test.action.early",
      label: "Early",
      icon: "search",
      order: 10,
      align: "left",
      run: () => {},
    }));
    registerWidgetAction(action({
      id: "test.action.right",
      label: "Right",
      icon: "search",
      order: 5,
      align: "right",
      iconOnly: true,
      run: () => {},
    }));
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const header = byAttribute(host, "data-atlas-workspace-header");
    const leftSlot = byAttribute(header, "data-atlas-header-actions");
    const rightSlot = byAttribute(header, "data-atlas-header-actions-right");
    expect(
      leftSlot.children
        .filter((child) => child.hasAttribute("data-atlas-widget-action"))
        .map((child) => child.getAttribute("data-atlas-widget-action")),
    ).toEqual(["test.action.early", "test.action.late"]);
    expect(byAttribute(rightSlot, "data-atlas-widget-action", "test.action.right")).toBeTruthy();
    expect(byAttribute(rightSlot, "data-atlas-widget-action", "test.action.right").textContent).toBe("⌕");
    workspace.destroy();
  });

  it("gates with when, replaces by id, and refreshes late registrations", async () => {
    registerWidgetAction(action({
      id: "test.action.gated",
      label: "Gated",
      icon: "search",
      when: () => false,
      run: () => {},
    }));
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const header = byAttribute(host, "data-atlas-workspace-header");
    expect(find(header, (candidate) => candidate.getAttribute("data-atlas-widget-action") === "test.action.gated")).toBeNull();

    registerWidgetAction(action({
      id: "test.action.gated",
      label: "Replaced",
      icon: "nope",
      iconOnly: true,
      when: () => true,
      run: () => {},
    }));
    workspace.refreshContributions();
    const button = byAttribute(header, "data-atlas-widget-action", "test.action.gated");
    expect(button.textContent).toBe("Replaced");
    expect(header.children.reduce((count, child) => count + countMatches(child, "test.action.gated"), 0)).toBe(1);
    workspace.destroy();
  });

  it("runs actions with a fresh live context", async () => {
    const contexts: WidgetActionContext[] = [];
    registerWidgetAction(action({
      id: "test.action.context",
      label: "Context",
      icon: "search",
      run: (ctx) => {
        contexts.push(ctx);
        ctx.setSymbol("AAPL");
        ctx.toast("ran");
      },
    }));
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const header = byAttribute(host, "data-atlas-workspace-header");
    click(byAttribute(header, "data-atlas-widget-action", "test.action.context"));
    await until(() => workspace.activeCell.symbol === "AAPL");
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.workspace).toBe(workspace);
    expect(contexts[0]?.activeCell.id).toBe(workspace.activeCell.id);
    expect(contexts[0]?.host).toBe(workspace.getHost());
    expect(find(host, (candidate) => candidate.hasAttribute("data-atlas-workspace-toast"))).toBeTruthy();
    workspace.destroy();
  });
});

function countMatches(element: FakeElement, id: string): number {
  const own = element.getAttribute("data-atlas-widget-action") === id ? 1 : 0;
  return element.children.reduce((count, child) => count + countMatches(child, id), own);
}
