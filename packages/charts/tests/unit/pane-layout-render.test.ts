import { describe, expect, it } from "vitest";

import { computePaneLayout } from "../../src/render/renderer.js";
import type { PaneLayoutState, PaneScaleState, PaneState } from "../../src/core/pane-layout.js";
import {
  createScaleSnapshot,
  PANE_HEADER_HEIGHT,
  PANE_MIN_HEIGHT,
} from "../../src/core/pane-layout.js";

function scale(
  id: string,
  side: "left" | "right",
  mode: "normal" | "percent" = "normal",
  manualRange: { min: number; max: number } | null = null,
): PaneScaleState {
  const snapshot = createScaleSnapshot(
    id,
    side,
    "price",
    mode,
    mode === "percent" ? "percent" : "price",
  );
  return { ...snapshot, manualRange, autoScale: manualRange === null };
}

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
    overlayScales: {},
    ...patch,
  };
}

function layout(panes: PaneState[]): PaneLayoutState {
  return { version: 2, panes };
}

describe("pane layout renderer", () => {
  it("lays out multiple panes with independent left and right scale gutters", () => {
    const state = layout([
      pane("main", {
        main: true,
        height: 420,
        studyIds: ["volume"],
        scales: [
          scale("main-right-price", "right"),
          scale("main-left-percent", "left", "percent"),
        ],
      }),
      pane("pane-1", {
        height: 240,
        studyIds: ["ema"],
        scales: [
          scale("pane-1-right", "right", "normal", { min: 10, max: 20 }),
          scale("pane-1-left", "left", "percent"),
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
    expect(computedPanes[1]?.scales.map((item) => item.side)).toEqual(["right", "left"]);
    expect(computedPanes[1]?.scales[0]).toMatchObject({ min: 10, max: 20, mode: "price" });
    expect(computedPanes.every((item) => item.plotLeft === computed.plotLeft && item.plotRight === computed.plotRight)).toBe(true);
    expect(computed.scrollExtent).toBe(0);
  });

  it("keeps collapsed panes header-sized, supports maximize transparency, and scrolls overflow", () => {
    const state = layout([
      pane("main", {
        main: true,
        height: 300,
        scales: [scale("main-right", "right")],
      }),
      pane("pane-1", {
        height: 160,
        collapsed: true,
        studyIds: ["ema"],
        scales: [scale("pane-1-right", "right")],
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
        scales: [scale(`scale-${index}-right`, "right")],
      }),
    );
    const overflow = computePaneLayout(900, 600, layout(many));
    expect(overflow.scrollExtent).toBeGreaterThan(0);
    const scrolled = computePaneLayout(900, 600, layout(many), null, 100);
    expect(scrolled.paneScrollTop).toBe(100);
    expect(scrolled.panes?.[0]?.top).toBeLessThan(overflow.panes?.[0]?.top ?? Infinity);
  });

  it("creates a separate axis column per same-side scale", () => {
    const state = layout([
      pane("main", {
        main: true,
        height: 300,
        scales: [
          scale("main-right", "right"),
          scale("second-right", "right", "percent"),
        ],
      }),
    ]);
    const computed = computePaneLayout(1200, 720, state);
    const main = computed.panes?.[0];
    expect(computed.rightAxisW).toBe(128);
    expect(main?.scales.map((item) => item.axisX)).toEqual([computed.plotRight, computed.plotRight + 64]);
    expect(main?.scales.map((item) => item.axisWidth)).toEqual([64, 64]);
  });
});
