import { afterEach, describe, expect, it, vi } from "vitest";

import { Scheduler } from "../src/render/native/scheduler.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("Scheduler", () => {
  it("coalesces multiple requests into one callback", () => {
    vi.useFakeTimers();
    let calls = 0;
    const scheduler = new Scheduler(() => {
      calls += 1;
    });

    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    expect(calls).toBe(0);

    vi.runAllTimers();
    expect(calls).toBe(1);
  });
});
