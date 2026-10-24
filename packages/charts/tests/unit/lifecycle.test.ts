import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { Bar } from "../../src/core/types.js";
import { canvasesIn, createHost, flushAnimationFrames, installFakeDom, listenerCountIn } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function snapshotFeed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("AtlasChart lifecycle", () => {
  it("settles whenReady after the first frame and removes owned DOM on destroy", async () => {
    const dom = installFakeDom();
    const host = createHost();
    host.setAttribute("role", "region");
    host.setAttribute("aria-label", "Host chart");
    const hadTabIndex = host.hasAttribute("tabindex");

    const chart = new AtlasChart(host, { feed: snapshotFeed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    flushAnimationFrames();

    expect(chart.getState().ready).toBe(true);
    expect(chart.getState().readyState).toBe("ready");
    expect(chart.getState().legend).not.toBeNull();
    expect(canvasesIn(host)).toHaveLength(4);
    expect(listenerCountIn(host, "keydown")).toBe(1);
    expect(dom.window.listenerCount("blur")).toBe(1);

    const overlay = canvasesIn(host).find((canvas) => canvas.className.includes("overlay"));
    expect(overlay?.listenerCount("pointerdown")).toBe(1);

    chart.destroy();

    expect(canvasesIn(host)).toHaveLength(0);
    expect(host.getAttribute("role")).toBe("region");
    expect(host.getAttribute("aria-label")).toBe("Host chart");
    expect(host.hasAttribute("tabindex")).toBe(hadTabIndex);
    expect(listenerCountIn(host)).toBe(0);
    expect(dom.window.listenerCount()).toBe(0);
    expect(chart.getState().readyState).toBe("destroyed");

    chart.destroy();
    expect(chart.getState().readyState).toBe("destroyed");
  });

  it("drops an in-flight initial load and rejects pending readiness on destroy", async () => {
    const holder: { resolve?: (value: Bar[]) => void } = {};
    const pending = new Promise<Bar[]>((resolve) => {
      holder.resolve = resolve;
    });
    const feed: ChartFeed = {
      loadBars: async (request) => ({ bars: await pending, requestId: request.requestId }),
    };
    const host = createHost();
    const chart = new AtlasChart(host, { feed, symbol: "NVDA", timeframe: "1D" });

    expect(chart.getState().readyState).toBe("loading");
    const readiness = chart.whenReady();
    const readinessAssertion = expect(readiness).rejects.toMatchObject({ code: "destroy" });

    chart.destroy();
    await readinessAssertion;

    holder.resolve?.(bars);
    await Promise.resolve();
    await Promise.resolve();

    expect(chart.getState().readyState).toBe("destroyed");
    expect(chart.getState().status.bars).toBe(0);
    expect(canvasesIn(host)).toHaveLength(0);
  });

  it("rejects whenReady on a fatal initial feed error and keeps a typed error state", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const feed: ChartFeed = {
      loadBars: async () => {
        throw new Error("feed unavailable");
      },
    };
    const host = createHost();
    const chart = new AtlasChart(host, { feed, symbol: "NVDA", timeframe: "1D" });

    await expect(chart.whenReady()).rejects.toMatchObject({
      code: "feed",
      message: "feed unavailable",
    });
    expect(chart.getState().readyState).toBe("error");
    expect(chart.getState().ready).toBe(false);

    chart.destroy();
    expect(chart.getState().readyState).toBe("destroyed");
    errorSpy.mockRestore();
  });
});
