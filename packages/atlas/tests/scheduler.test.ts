import { afterEach, describe, expect, it, vi } from "vitest";

import { Scheduler } from "../src/render/native/scheduler.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("Scheduler", () => {
  it("coalesces the dirty layers into one callback", () => {
    vi.useFakeTimers();
    const seen: string[][] = [];
    const scheduler = new Scheduler<string>((tasks) => {
      seen.push([...tasks]);
    });

    scheduler.schedule("data");
    scheduler.schedule("overlay");
    scheduler.schedule("data");
    expect(seen).toEqual([]);

    vi.runAllTimers();
    expect(seen).toEqual([["data", "overlay"]]);
  });
});
