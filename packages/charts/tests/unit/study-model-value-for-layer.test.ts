import { describe, expect, it } from "vitest";

import { StudyModelRenderSource } from "../../src/core/study-model/consumers/render-source.js";
import { buildStudyRenderScene } from "../../src/core/study-model/consumers/renderer.js";
import { assembleStudyRun, buildCompareStudyOutput } from "../../src/core/study-model/index.js";
import { PriceScale } from "../../src/core/scale.js";
import { THEMES } from "../../src/render/renderer.js";
import type { ChartLayout, Bar } from "../../src/core/types.js";

const bars: Bar[] = [{ t: Date.UTC(2024, 0, 1), o: 100, h: 101, l: 99, c: 100, v: 1_000 }];
const secondary: Bar[] = [{ t: bars[0]!.t, o: 100, h: 101, l: 99, c: 100, v: 1_000 }];

const scale = new PriceScale({ id: "scale-main-price", domain: "price" });
scale.setBounds(0, 100);
scale.setPriceRange(0, 200, 0);

const output = assembleStudyRun(
  buildCompareStudyOutput(bars, secondary, { symbol: "SPY" }).output,
  {
    instanceId: "compare-1",
    runId: "compare-run",
    sequence: 0,
    cause: "initial",
    mode: "static",
    dataRevision: "d",
    barTimes: [bars[0]!.t],
    startedAt: 0,
  },
).run!.output;

(output.series[0] as unknown as { render: string }).render = "circles";

const placement = {
  paneId: "main",
  scaleId: "scale-main-price",
  pricePaneId: "main",
  priceScaleId: "scale-main-price",
};

const layout: ChartLayout = {
  width: 100,
  height: 100,
  top: 0,
  plotLeft: 0,
  plotRight: 100,
  plotWidth: 100,
  plotBottom: 100,
  priceAxisW: 0,
  timeAxisH: 0,
  main: { top: 0, bottom: 100, height: 100 },
  volumeHeight: 0,
  studyPanes: [],
  panes: [{
    id: "main",
    main: true,
    collapsed: false,
    visible: true,
    studyIds: ["compare-1"],
    scales: [],
    top: 0,
    bottom: 100,
    height: 100,
    plotLeft: 0,
    plotRight: 100,
  }],
};

describe("study model source value mapping", () => {
  it("maps a layer value once before the existing scale projection", () => {
    const scene = buildStudyRenderScene(output, placement);
    const source = new StudyModelRenderSource("study:compare-1", scene, {
      paneId: "main",
      scaleId: "scale-main-price",
      scaleForLayer: () => scale,
      valueForLayer: (_layer, value) => (value === 100 ? 200 : value),
    });
    const chartState = {
      layout,
      theme: THEMES.dark,
      timeScale: { xForIndex: (index: number) => index * 10 + 5, barSpacing: 10 },
      visible: { from: 0, to: 0 },
      bars,
      priceScale: scale,
      paneScales: new Map([["scale-main-price", scale]]),
    };
    const scope = {
      target: { id: "pane:main:base" },
      chartState,
    } as never;
    const hit = source.hitTest({ x: 5, y: 0 }, scope);
    expect(hit?.sourceId).toBe("study:compare-1");
    expect(hit?.itemId).toBe(output.series[0]!.id);
  });
});
