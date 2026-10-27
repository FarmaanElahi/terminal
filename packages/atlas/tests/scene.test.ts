import { describe, expect, it } from "vitest";

import { SceneBuilder } from "../src/core/scene/SceneBuilder.js";
import type { Bar } from "../src/core/types.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
];

describe("SceneBuilder", () => {
  it("projects state by reference and carries the revision", () => {
    const scene = new SceneBuilder().build({
      bars: BARS,
      visibleRange: { from: 0, to: 0 },
      size: { width: 800, height: 600, dpr: 1 },
      revision: 7,
    });

    expect(scene.bars).toBe(BARS);
    expect(scene.visibleRange).toEqual({ from: 0, to: 0 });
    expect(scene.layout.plot.width).toBe(736);
    expect(scene.panes[0]?.id).toBe("main");
    expect(scene.revision).toBe(7);
  });
});
