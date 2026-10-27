import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RENDER_LAYER_DATA,
  RENDER_LAYER_OVERLAY,
} from "../src/core/ports/IChartRenderer.js";
import { Scheduler } from "../src/render/native/scheduler.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("Scheduler", () => {
  it("coalesces the dirty layers into one callback", () => {
    vi.useFakeTimers();
    const seen: number[][] = [];
    const scheduler = new Scheduler<number>((tasks) => {
      seen.push([...tasks]);
    });

    scheduler.schedule(RENDER_LAYER_DATA);
    scheduler.schedule(RENDER_LAYER_OVERLAY);
    scheduler.schedule(RENDER_LAYER_DATA);
    expect(seen).toEqual([]);

    vi.runAllTimers();
    expect(seen).toEqual([[RENDER_LAYER_DATA, RENDER_LAYER_OVERLAY]]);
  });
});
