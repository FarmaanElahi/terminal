import { describe, expect, it } from "vitest";

import { computePaneLayout } from "../../src/render/renderer.js";
import type { PaneLayoutState, PaneState } from "../../src/core/pane-layout.js";
import { PANE_HEADER_HEIGHT, PANE_MIN_HEIGHT } from "../../src/core/pane-layout.js";

function pane(
  id: string,
  patch: Partial<PaneState> = {},
): PaneState {
  return {
    id,
    height: 180,
    collapsed: false,
    main: false,
    studyIds: [],
    scales: [],
    ...patch,
  };
}

function layout(panes: PaneState[]): PaneLayoutState {
  return { version: 1, panes };
}

describe("pane layout renderer", () => {
  it("lays out multiple panes with independent left and right scale gutters", () => {
    const state = layout([
      pane("main", {
        main: true,
        height: 420,
        studyIds: ["volume"],
        scales: [
          { id: "main-right-price", side: "right", mode: "price", log: false, min: null, max: null },
          { id: "main-left-percent", side: "left", mode: "percent", log: false, min: null, max: null },
        ],
      }),
      pane("pane-1", {
        height: 240,
        studyIds: ["ema"],
        scales: [
          { id: "pane-1-right", side: "right", mode: "price", log: false, min: 10, max: 20 },
          { id: "pane-1-left", side: "left", mode: "percent", log: false, min: null, max: null },
        ],
      }),
    ]);
    const computed = computePaneLayout(1200, 720, state);

    const computedPanes = computed.panes!;
    expect(computedPanes).toHaveLength(2);
    expect(computed.leftAxisW).toBe(64);
    expect(computed.rightAxisW).toBe(64);
    expect(computed.plotLeft).toBe(64);
    expect(computed.plotRight).toBe(1136);
    expect(computed.plotWidth).toBe(1072);
    expect(computed.main.height).toBeGreaterThan(0);
    expect(computedPanes[0]?.main).toBe(true);
    expect(computedPanes[1]?.main).toBe(false);
    expect(computedPanes[1]?.scales.map((scale) => scale.side)).toEqual(["right", "left"]);
    expect(computedPanes[1]?.scales[0]).toMatchObject({ min: 10, max: 20, mode: "price" });
    expect(computedPanes.every((item) => item.plotLeft === computed.plotLeft && item.plotRight === computed.plotRight)).toBe(true);
    expect(computed.scrollExtent).toBe(0);
  });

  it("keeps collapsed panes header-sized, supports maximize transparency, and scrolls overflow", () => {
    const state = layout([
      pane("main", {
        main: true,
        height: 300,
        scales: [{ id: "main-right", side: "right", mode: "price", log: false, min: null, max: null }],
      }),
      pane("pane-1", {
        height: 160,
        collapsed: true,
        studyIds: ["ema"],
        scales: [{ id: "pane-1-right", side: "right", mode: "price", log: false, min: null, max: null }],
      }),
    ]);
    const collapsed = computePaneLayout(900, 600, state);
    expect(collapsed.panes?.[1]?.height).toBe(PANE_HEADER_HEIGHT);
    expect(collapsed.panes?.[1]?.visible).toBe(false);
    expect(collapsed.main.height).toBeGreaterThan(0);

    const maximized = computePaneLayout(900, 600, state, "pane-1");
    expect(maximized.panes).toHaveLength(1);
    expect(maximized.panes?.[0]?.id).toBe("pane-1");
    expect(maximized.main.height).toBe(0);

    const many = Array.from({ length: 14 }, (_, index) =>
      pane(index === 0 ? "main" : `pane-${index}`, {
        main: index === 0,
        height: PANE_MIN_HEIGHT,
        studyIds: [`study-${index}`],
        scales: [{ id: `scale-${index}`, side: "right", mode: "price", log: false, min: null, max: null }],
      }),
    );
    const overflow = computePaneLayout(900, 600, layout(many));
    expect(overflow.scrollExtent).toBeGreaterThan(0);
    const scrolled = computePaneLayout(900, 600, layout(many), null, 100);
    expect(scrolled.paneScrollTop).toBe(100);
    expect(scrolled.panes?.[0]?.top).toBeLessThan(overflow.panes?.[0]?.top ?? Infinity);
  });
});
