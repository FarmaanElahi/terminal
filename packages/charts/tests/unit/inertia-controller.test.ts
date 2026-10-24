import { describe, expect, it } from "vitest";

import { InertiaController } from "../../src/core/interaction/inertia-controller.js";
import type { InertiaClock } from "../../src/core/interaction/inertia-controller.js";

function clock(): { clock: InertiaClock; advance(ms: number): void; run(): void } {
  let now = 0;
  let next = 1;
  const frames = new Map<number, (time: number) => void>();
  return {
    clock: {
      now: () => now,
      request: (callback) => {
        const id = next++;
        frames.set(id, callback);
        return id;
      },
      cancel: (id) => frames.delete(id),
    },
    advance(ms) {
      now += ms;
    },
    run() {
      const batch = [...frames.entries()];
      frames.clear();
      for (const [, callback] of batch) callback(now);
    },
  };
}

describe("inertia controller", () => {
  it("decays velocity over frames and finishes once", () => {
    const time = clock();
    const moves: number[] = [];
    let finished = 0;
    const inertia = new InertiaController({
      panByPixels: (pixels) => moves.push(pixels),
      finish: () => { finished += 1; },
    }, time.clock);

    expect(inertia.start(1)).toBe(true);
    expect(inertia.running).toBe(true);
    time.advance(16);
    time.run();
    expect(moves[0]).toBeGreaterThan(0);
    for (let frame = 0; frame < 200 && inertia.running; frame += 1) {
      time.advance(16);
      time.run();
    }
    expect(inertia.running).toBe(false);
    expect(finished).toBe(1);
  });

  it("ignores too-slow starts and cancels on stop", () => {
    const time = clock();
    let finished = 0;
    const inertia = new InertiaController({
      panByPixels: () => {},
      finish: () => { finished += 1; },
    }, time.clock);
    expect(inertia.start(0.01)).toBe(false);
    expect(inertia.start(2)).toBe(true);
    inertia.stop();
    expect(inertia.running).toBe(false);
    expect(finished).toBe(0);
  });
});
