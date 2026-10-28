import { describe, expect, it } from "vitest";
import type { Bar } from "../src/core/types.js";
import type { SeriesSpec } from "../src/core/indicator/model/series.js";
import type { NativeIndicatorScene } from "../src/render/native/painters/projection.js";
import {
  indicatorValueLabels,
  lastBarValue,
  seriesLastColor,
  seriesLastValue,
} from "../src/render/native/painters/axis-labels.js";

const bars: readonly Bar[] = [
  { t: 1, o: 100, h: 102, l: 99, c: 101, v: 10 },
  { t: 2, o: 101, h: 104, l: 100, c: 103, v: 10 },
];

function line(overrides: Partial<SeriesSpec> = {}): SeriesSpec {
  return {
    id: "line",
    title: "Line",
    paneId: "main",
    kind: "line",
    points: [
      { time: 1, value: 10 },
      { time: 2, value: 20, color: "#ff0000" },
    ],
    style: { color: "#00ff00", width: 1, lineStyle: "solid" },
    ...overrides,
  } as SeriesSpec;
}

function scene(series: SeriesSpec, paneId = "main"): NativeIndicatorScene {
  return {
    id: "indicator",
    title: "Indicator",
    overlay: true,
    paneHint: "price",
    paneId,
    output: { series: [series] },
  };
}

describe("axis value labels", () => {
  it("uses the last finite plot value and its plot color", () => {
    const value = seriesLastValue(line());
    expect(value).toBe(20);
    expect(seriesLastColor(line(), "#up", "#down")).toBe("#ff0000");
  });

  it("honors per-series and price-scale visibility", () => {
    expect(seriesLastValue(line({ showLastValue: false }))).toBeNull();
    expect(seriesLastValue(line({ display: { pane: false } }))).toBeNull();
    expect(seriesLastValue(line({ visible: false }))).toBeNull();
  });

  it("uses the latest candle close and skips marker series", () => {
    const candle: SeriesSpec = {
      id: "candle",
      title: "Candle",
      paneId: "main",
      kind: "candle",
      bars: [
        { time: 1, open: 1, high: 2, low: 0, close: 1.5 },
        { time: 2, open: 1.5, high: 3, low: 1, close: 2.5 },
      ],
      style: { up: "#up", down: "#down" },
    };
    expect(seriesLastValue(candle)).toBe(2.5);
    expect(seriesLastValue({
      id: "markers",
      title: "Markers",
      paneId: "main",
      kind: "markers",
      markers: [],
    })).toBeNull();
  });

  it("collects one label per visible series in a pane", () => {
    const labels = indicatorValueLabels(
      [scene(line()), scene(line({ id: "other", showLastValue: false }))],
      "main",
      "#up",
      "#down",
    );
    expect(labels).toEqual([{
      id: "indicator:line",
      value: 20,
      color: "#ff0000",
      title: "Line",
    }]);
    expect(lastBarValue(bars)).toBe(103);
  });
});
