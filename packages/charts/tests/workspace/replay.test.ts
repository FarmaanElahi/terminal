import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import { timeframeStepMs } from "../../src/core/timeframe.js";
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
    timeframeConfig: { supportedTimeframes: ["1D"], defaultTimeframe: "1D" },
  };
}

async function until(predicate: () => boolean, attempts = 60): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    flushAnimationFrames();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition was not met.");
}

function find(element: FakeElement, attribute: string): FakeElement | null {
  if (element.hasAttribute(attribute)) return element;
  for (const child of element.children) {
    const match = find(child, attribute);
    if (match) return match;
  }
  return null;
}

beforeEach(() => {
  installFakeDom();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("workspace replay", () => {
  it("starts a shared cut, steps the clock, and stops every cell", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();
    await until(() => (workspace.getCell("cell-2")?.chart?.getBars().length ?? 0) === bars.length);
    const step = timeframeStepMs("1D") ?? 0;
    const origin = bars[5];
    if (!origin) throw new Error("Missing origin bar.");
    await workspace.replay.start({ from: origin.t + step, cell: "cell-1" });
    expect(workspace.replay.state().active).toBe(true);
    const firstChart = workspace.getCell("cell-1")?.chart;
    const secondChart = workspace.getCell("cell-2")?.chart;
    expect(firstChart?.getReplay()).not.toBeNull();
    expect(secondChart?.getReplay()).not.toBeNull();
    const startCursor = workspace.replay.state().cursorTime;
    expect(startCursor).toBe(bars[5]?.t);
    expect(workspace.replay.bounds()).toEqual({
      from: bars[0]?.t,
      to: bars[bars.length - 1]?.t,
    });

    const events: string[] = [];
    workspace.replay.on("replay:step", () => events.push("step"));
    workspace.replay.step();
    expect(workspace.replay.state().cursorTime).toBe(bars[6]?.t);
    expect(events).toEqual(["step"]);
    expect(JSON.stringify(workspace.getState())).not.toMatch(/replay/i);

    workspace.replay.stop();
    expect(workspace.replay.state().active).toBe(false);
    expect(firstChart?.getReplay()).toBeNull();
    expect(secondChart?.getReplay()).toBeNull();
    workspace.destroy();
  });

  it("joins a cell added by a layout change at the shared replay time", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === bars.length);
    const step = timeframeStepMs("1D") ?? 0;
    const origin = bars[4];
    if (!origin) throw new Error("Missing origin bar.");
    await workspace.replay.start({ from: origin.t + step });
    workspace.setLayout({ rows: 1, cols: 2 });
    await until(() => workspace.getCell("cell-2")?.chart?.getReplay() != null);
    const added = workspace.getCell("cell-2")?.chart;
    expect(added?.getReplay()).not.toBeNull();
    workspace.setActiveCell("cell-2");
    expect(workspace.replay.state().cursorTime).toBe(added?.getReplay()?.time);
    workspace.replay.stop();
    workspace.destroy();
  });

  it("delegates single-cell replay to the chart instance", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed(), layout: false });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === bars.length);
    await workspace.replay.start();
    expect(workspace.activeCell.chart?.getReplay()).not.toBeNull();
    workspace.replay.step();
    expect(workspace.activeCell.chart?.getReplay()?.cursor).toBeGreaterThanOrEqual(0);
    workspace.replay.stop();
    expect(workspace.activeCell.chart?.getReplay()).toBeNull();
    workspace.destroy();
  });

  it("plays and pauses on the workspace clock", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed(), layout: false });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === bars.length);
    await workspace.replay.start();
    const before = workspace.replay.state().cursorTime;
    vi.useFakeTimers();
    workspace.replay.play(100);
    vi.advanceTimersByTime(100);
    const after = workspace.replay.state();
    expect(after.cursorTime).not.toBe(before);
    workspace.replay.pause();
    expect(workspace.replay.state().playing).toBe(false);
    workspace.replay.stop();
    workspace.destroy();
  });

  it("drives the tree from the header replay control", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === bars.length);
    const header = find(host, "data-atlas-workspace-header");
    if (!header) throw new Error("Missing header.");
    // Open the replay popover through the header action with that id.
    const buttons: FakeElement[] = [];
    const collect = (element: FakeElement) => {
      if (element.getAttribute("data-atlas-header-action") === "replay") buttons.push(element);
      for (const child of element.children) collect(child);
    };
    collect(header);
    const trigger = buttons[0];
    if (!trigger) throw new Error("Missing replay trigger.");
    trigger.dispatchEvent({ type: "click", preventDefault: () => {}, stopPropagation: () => {} });
    const replayStart = (() => {
      let found: FakeElement | null = null;
      const walk = (element: FakeElement) => {
        if (element.getAttribute("data-atlas-header-action") === "replay-start") found = element;
        for (const child of element.children) walk(child);
      };
      walk(header);
      return found as FakeElement | null;
    })();
    if (!replayStart) throw new Error("Missing replay start.");
    replayStart.dispatchEvent({ type: "click", preventDefault: () => {}, stopPropagation: () => {} });
    await until(() => workspace.replay.state().active);
    workspace.replay.stop();
    workspace.destroy();
  });
});
