import { beforeEach, describe, expect, it } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import { formatTimeframe } from "../../src/core/timeframe.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace } from "../../src/workspace/index.js";
import { createMemoryStorage } from "../../src/workspace/storage.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const BASE = Date.UTC(2024, 0, 10);
const DAY = 86_400_000;

function makeBars(times: readonly number[]): Bar[] {
  return times.map((t, index) => ({
    t,
    o: 100 + index,
    h: 101 + index,
    l: 99 + index,
    c: 100.5 + index,
    v: 1_000 + index,
  }));
}

const tickBars = makeBars([1, 2, 3, 4, 5, 6].map((index) => BASE + index * 1_000));
const dailyBars = makeBars([-2, -1, 0, 1, 2, 3].map((index) => BASE + index * DAY));
const spacedTickBars = makeBars([0, 2, 4, 6].map((index) => BASE + index * DAY));
const spacedDailyBars = makeBars([0, 1, 2, 3, 4, 5].map((index) => BASE + index * DAY));

function feedFor(tick: () => readonly Bar[], daily: () => readonly Bar[]): ChartFeed {
  return {
    loadBars: async (request) => {
      const timeframe = formatTimeframe(request.timeframe);
      return {
        bars: timeframe === "tick:100" ? [...tick()] : [...daily()],
        requestId: request.requestId,
      };
    },
    timeframeConfig: {
      supportedTimeframes: ["tick:100", "1D"],
      defaultTimeframe: "1D",
      supportsTicks: true,
      baseTimeframe: "1D",
    },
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

beforeEach(() => {
  installFakeDom();
});

describe("workspace replay with tick timeframes", () => {
  it("steps tick:100 bars by index and stops at the last bar without look-ahead", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: feedFor(() => tickBars, () => dailyBars),
      timeframe: "tick:100",
      layout: false,
    });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === tickBars.length);
    const chart = workspace.activeCell.chart;
    if (!chart) throw new Error("Missing tick chart.");

    const startBar = tickBars[1];
    if (!startBar) throw new Error("Missing start bar.");
    await workspace.replay.start({ from: startBar.t });
    expect(workspace.replay.state().active).toBe(true);
    expect(workspace.replay.state().cursorTime).toBe(startBar.t);
    expect(chart.getReplay()?.cursor).toBe(1);
    expect(chart.paintBars).toHaveLength(2);

    const nextBar = tickBars[2];
    if (!nextBar) throw new Error("Missing next bar.");
    workspace.replay.step();
    expect(workspace.replay.state().cursorTime).toBe(nextBar.t);
    expect(chart.getReplay()?.cursor).toBe(2);
    expect(chart.paintBars).toHaveLength(3);

    let cursorBeforeLastStep: number | null = null;
    let maxPainted = chart.paintBars.length;
    while (workspace.replay.state().active) {
      const snapshot = chart.getReplay();
      cursorBeforeLastStep = snapshot?.cursor ?? cursorBeforeLastStep;
      maxPainted = Math.max(maxPainted, chart.paintBars.length);
      workspace.replay.step();
      if (workspace.replay.state().active) {
        maxPainted = Math.max(maxPainted, chart.paintBars.length);
        const replay = chart.getReplay();
        if (replay) expect(chart.paintBars.length).toBeLessThanOrEqual(replay.cursor + 1);
      }
    }
    expect(cursorBeforeLastStep).toBe(tickBars.length - 2);
    expect(maxPainted).toBeLessThanOrEqual(tickBars.length);
    expect(workspace.replay.state().active).toBe(false);
    expect(chart.getReplay()).toBeNull();
    workspace.destroy();
  });

  it("uses the earliest boundary across tick and time cells", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: feedFor(() => spacedTickBars, () => spacedDailyBars),
      timeframe: "tick:100",
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();
    await until(() => (workspace.getCell("cell-1")?.chart?.getBars().length ?? 0) === spacedTickBars.length);
    workspace.setActiveCell("cell-2");
    workspace.setTimeframe("1D");
    await until(() => (workspace.getCell("cell-2")?.chart?.getBars().length ?? 0) === spacedDailyBars.length);
    const tick = workspace.getCell("cell-1")?.chart;
    const daily = workspace.getCell("cell-2")?.chart;
    if (!tick || !daily) throw new Error("Missing replay charts.");

    const startBar = spacedTickBars[1];
    if (!startBar) throw new Error("Missing tick start bar.");
    await workspace.replay.start({ from: startBar.t, cell: "cell-1" });
    expect(tick.getReplay()?.cursor).toBe(1);
    expect(daily.getReplay()?.cursor).toBe(1);
    expect(tick.paintBars).toHaveLength(2);
    expect(daily.paintBars).toHaveLength(2);

    // Tick next boundary = BASE + 4d; daily next close = BASE + 3d. Daily wins.
    workspace.replay.step();
    expect(workspace.replay.state().cursorTime).toBe(startBar.t);
    expect(tick.getReplay()?.cursor).toBe(1);
    expect(daily.getReplay()?.cursor).toBe(2);
    expect(tick.paintBars).toHaveLength(2);
    expect(daily.paintBars).toHaveLength(3);

    // Both boundaries converge at BASE + 4d; both reveal one whole bar.
    workspace.replay.step();
    expect(tick.getReplay()?.cursor).toBe(2);
    expect(daily.getReplay()?.cursor).toBe(3);
    expect(tick.paintBars).toHaveLength(3);
    expect(daily.paintBars).toHaveLength(4);
    workspace.replay.stop();
    workspace.destroy();
  });

  it("rejects tick replay when no tick bars exist and still replays a time cell", async () => {
    const tickWorkspace = new AtlasWorkspace(createHost(), {
      feed: feedFor(() => [], () => dailyBars),
      timeframe: "tick:100",
      layout: false,
      storage: createMemoryStorage(),
    });
    await tickWorkspace.whenReady();
    await until(() => tickWorkspace.activeCell.chart !== null);
    expect(tickWorkspace.activeCell.chart?.getBars()).toHaveLength(0);
    await expect(tickWorkspace.replay.start()).rejects.toThrow(/loaded bars/i);
    expect(tickWorkspace.replay.state().active).toBe(false);
    expect(tickWorkspace.activeCell.chart?.getReplay()).toBeNull();
    tickWorkspace.destroy();

    const timeWorkspace = new AtlasWorkspace(createHost(), {
      feed: feedFor(() => [], () => dailyBars),
      timeframe: "1D",
      layout: false,
      storage: createMemoryStorage(),
    });
    await timeWorkspace.whenReady();
    await until(() => (timeWorkspace.activeCell.chart?.getBars().length ?? 0) === dailyBars.length);
    await timeWorkspace.replay.start({ from: dailyBars[2]?.t });
    expect(timeWorkspace.replay.state().active).toBe(true);
    expect(timeWorkspace.activeCell.chart?.getReplay()).not.toBeNull();
    timeWorkspace.replay.stop();
    timeWorkspace.destroy();
  });

  it("does not reveal live updates while tick replay is active", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: feedFor(() => tickBars, () => dailyBars),
      timeframe: "tick:100",
      layout: false,
    });
    await workspace.whenReady();
    await until(() => (workspace.activeCell.chart?.getBars().length ?? 0) === tickBars.length);
    const chart = workspace.activeCell.chart;
    if (!chart) throw new Error("Missing tick chart.");
    await workspace.replay.start({ from: tickBars[1]?.t });
    const painted = chart.paintBars.length;
    const liveBar = tickBars[tickBars.length - 1];
    if (!liveBar) throw new Error("Missing live bar.");
    chart.pushBar({ ...liveBar, t: (liveBar.t ?? 0) + 1_000, c: 999 });
    expect(chart.paintBars).toHaveLength(painted);
    workspace.replay.stop();
    workspace.destroy();
  });
});
