import { afterEach, describe, expect, it, vi } from "vitest";

import { Scheduler } from "../src/render/native/core/scheduler.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("Scheduler", () => {
  it("coalesces scheduled frames into one callback", () => {
    vi.useFakeTimers();
    let frames = 0;
    const scheduler = new Scheduler(() => {
      frames += 1;
    });

    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    expect(frames).toBe(0);

    vi.runAllTimers();
    expect(frames).toBe(1);
  });
});
