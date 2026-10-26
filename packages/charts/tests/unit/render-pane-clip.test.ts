import { describe, expect, it } from "vitest";

import { PriceScale, TimeScale } from "../../src/core/scale.js";
import type { PaneLayoutState } from "../../src/core/pane-layout.js";
import { createScaleSnapshot } from "../../src/core/pane-layout.js";
import type { ChartPoint, VisibleRange } from "../../src/core/types.js";
import { computePaneLayout, drawGrid, THEMES } from "../../src/render/renderer.js";
import type { RenderState } from "../../src/render/renderer.js";

interface RecordedText {
  text: string;
  x: number;
  y: number;
  clip: { x: number; y: number; width: number; height: number } | null;
}

function gridContext(recorded: RecordedText[]): CanvasRenderingContext2D {
  const clipStack: ({ x: number; y: number; width: number; height: number } | null)[] = [];
  let pending: { x: number; y: number; width: number; height: number } | null = null;
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(object, property) {
      if (property === "fillText") {
        return (text: string, x: number, y: number) => {
          recorded.push({ text, x, y, clip: clipStack[clipStack.length - 1] ?? null });
        };
      }
      if (property === "save") return () => clipStack.push(clipStack[clipStack.length - 1] ?? null);
      if (property === "restore") return () => clipStack.pop();
      if (property === "rect") {
        return (x: number, y: number, width: number, height: number) => {
          pending = { x, y, width, height };
        };
      }
      if (property === "clip") {
        return () => {
          if (clipStack.length) clipStack[clipStack.length - 1] = pending;
        };
      }
      if (typeof Reflect.get(object, property) !== "undefined") return Reflect.get(object, property);
      return () => {};
    },
    set(object, property, value) {
      object[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe("pane scale clipping", () => {
  it("clips each left/right scale label to its pane's gutter segment", () => {
    const paneLayout: PaneLayoutState = {
      version: 2,
      panes: [
        {
          id: "main",
          height: 400,
          collapsed: false,
          main: true,
          studyIds: [],
          scales: [
            createScaleSnapshot("main-right", "right", "price"),
            createScaleSnapshot("main-left", "left", "price"),
          ],
          overlayScales: {},
        },
        {
          id: "pane-1",
          height: 220,
          collapsed: false,
          main: false,
          studyIds: ["ema"],
          scales: [createScaleSnapshot("pane-right", "right", "price")],
          overlayScales: {},
        },
      ],
    };
    const layout = computePaneLayout(900, 700, paneLayout);
    const mainPane = layout.panes?.find((pane) => pane.main);
    const studyPane = layout.panes?.find((pane) => !pane.main);
    if (!mainPane || !studyPane) throw new Error("expected panes");

    const mainRight = new PriceScale();
    mainRight.setBounds(mainPane.top, mainPane.height);
    mainRight.setPriceRange(100, 200);
    const mainLeft = new PriceScale();
    mainLeft.setBounds(mainPane.top, mainPane.height);
    mainLeft.setPriceRange(0, 100);
    const studyRight = new PriceScale();
    studyRight.setBounds(studyPane.top, studyPane.height);
    studyRight.setPriceRange(0, 50);
    const paneScales = new Map([
      ["main-right", mainRight],
      ["main-left", mainLeft],
      ["pane-right", studyRight],
    ]);

    const timeScale = new TimeScale();
    timeScale.setBounds(layout.plotLeft ?? 0, layout.plotWidth);
    const bars: RenderState["bars"] = [];
    const visible: VisibleRange = { from: 0, to: 10 };
    const recorded: RecordedText[] = [];
    const state = {
      layout,
      theme: THEMES.dark,
      priceScale: mainRight,
      timeScale,
      bars,
      series: { bars: [], sourceIndex: 0, studyIndexAt: () => 0, displayIndexForTime: () => 0 },
      options: {},
      chartType: "candle",
      visible,
      studyEvaluations: [],
      timeframe: "1D",
      timezone: "UTC",
      symbol: "TEST",
      hover: null as ChartPoint | null,
      lastBar: null,
      drawings: [],
      selectedId: null,
      hoveredHandle: null,
      pending: null,
      alerts: [],
      showCurrentPrice: false,
      paneScales,
      screenFor: () => [],
    } as unknown as RenderState;

    drawGrid(gridContext(recorded), state);

    const axisLabels = recorded.filter(
      (text) => text.x <= (layout.plotLeft ?? 0) - 7 || text.x >= layout.plotRight + 7,
    );
    expect(axisLabels.length).toBeGreaterThan(0);
    const paneRects = layout.panes ?? [];
    for (const label of axisLabels) {
      expect(label.clip).not.toBeNull();
      const clip = label.clip!;
      expect(clip.height).toBeGreaterThan(0);
      expect(label.y).toBeGreaterThanOrEqual(clip.y);
      expect(label.y).toBeLessThanOrEqual(clip.y + clip.height);
      expect(
        paneRects.some(
          (pane) =>
            Math.abs(pane.top - clip.y) < 0.01 &&
            Math.abs(Math.min(pane.bottom, layout.plotBottom) - clip.y - clip.height) < 0.01,
        ),
      ).toBe(true);
      if (label.x < layout.plotLeft) {
        expect(clip.x).toBe(0);
        expect(clip.width).toBe(layout.leftAxisW);
      } else {
        expect(clip.x).toBe(layout.plotRight);
        expect(clip.width).toBe(layout.rightAxisW);
      }
    }
  });
});
