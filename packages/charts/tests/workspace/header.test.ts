import { beforeEach, describe, expect, it } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace } from "../../src/workspace/index.js";
import { createHost, FakeElement, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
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
    timeframeConfig: {
      supportedTimeframes: ["1m", "1h", "1D", "1W", "1M"],
      defaultTimeframe: "1D",
    },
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

function countElements(element: FakeElement, attribute: string): number {
  const own = element.hasAttribute(attribute) ? 1 : 0;
  return element.children.reduce((count, child) => count + countElements(child, attribute), own);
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

beforeEach(() => {
  installFakeDom();
});

describe("WorkspaceHeader", () => {
  it("renders exactly one header bound to the active cell", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();

    const header = byAttribute(host, "data-atlas-workspace-header");
    expect(
      host.children.reduce((count, child) => count + countElements(child, "data-atlas-workspace-header"), 0),
    ).toBe(1);
    expect(header.getAttribute("data-active-cell-id")).toBe("cell-1");
    expect(byAttribute(header, "data-atlas-header-action", "symbol-trigger").textContent).toBe("NVDA");
    expect(byAttribute(header, "data-atlas-header-actions")).toBeTruthy();
    expect(byAttribute(header, "data-atlas-layout-trigger")).toBeTruthy();
    expect(byAttribute(header, "data-atlas-header-action", "indicators")).toBeTruthy();
    expect(byAttribute(header, "data-atlas-header-action", "replay")).toBeTruthy();
    expect(byAttribute(header, "data-atlas-header-action", "undo")).toBeTruthy();
    expect(byAttribute(header, "data-atlas-header-action", "redo")).toBeTruthy();

    workspace.setActiveCell("cell-2");
    expect(header.getAttribute("data-active-cell-id")).toBe("cell-2");
    workspace.destroy();
  });

  it("applies symbol, timeframe, custom interval, and chart type changes", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const header = byAttribute(host, "data-atlas-workspace-header");

    click(byAttribute(header, "data-atlas-header-action", "symbol-trigger"));
    const symbolInput = byAttribute(header, "data-atlas-header-symbol-input") as unknown as { value: string };
    symbolInput.value = "AAPL";
    click(byAttribute(header, "data-atlas-header-action", "symbol-apply"));
    await until(() => workspace.activeCell.symbol === "AAPL");

    click(byAttribute(header, "data-atlas-timeframe", "1W"));
    await until(() => workspace.activeCell.timeframe === "1W");

    click(byAttribute(header, "data-atlas-header-action", "timeframe-trigger"));
    const customInput = byAttribute(header, "data-atlas-header-custom-interval") as unknown as { value: string };
    customInput.value = "1h";
    click(byAttribute(header, "data-atlas-header-action", "apply-custom-timeframe"));
    await until(() => workspace.activeCell.timeframe === "1h");

    const select = byAttribute(header, "data-atlas-header-chart-type") as unknown as { value: string };
    select.value = "line";
    byAttribute(header, "data-atlas-header-chart-type").dispatchEvent({
      type: "change",
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    await until(() => workspace.activeCell.chartType === "line");
    workspace.destroy();
  });

  it("changes layout from the shared layout picker", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const header = byAttribute(host, "data-atlas-workspace-header");
    click(byAttribute(header, "data-atlas-layout-trigger"));
    const target = find(
      header,
      (candidate) =>
        candidate.getAttribute("data-layout-rows") === "2" &&
        candidate.getAttribute("data-layout-cols") === "2",
    );
    if (!target) throw new Error("Missing 2x2 layout target.");
    click(target);
    expect(workspace.getLayout()).toEqual({ rows: 2, cols: 2 });
    workspace.destroy();
  });

  it("omits the header when the construction option disables it", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, {
      feed: fakeFeed(),
      header: false,
    });
    await workspace.whenReady();
    expect(host.children.some((child) => child.hasAttribute("data-atlas-workspace-header"))).toBe(false);
    workspace.destroy();
  });
});
