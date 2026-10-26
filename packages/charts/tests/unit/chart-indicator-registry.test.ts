import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return { loadBars: async (request) => ({ bars, requestId: request.requestId }) };
}

beforeEach(() => {
  installFakeDom();
});

describe("chart indicator registry", () => {
  it("records native studies in the workspace registry", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("sma", { length: 10 });
    const record = chart.getIndicatorRecord(id);
    expect(record?.kind).toBe("native");
    if (record?.kind !== "native") throw new Error("expected native record");
    expect(record.descriptor?.id).toBe("sma");
    expect(record.instance.inputs.length).toBe(10);
    expect(chart.studyInstances).toEqual([record.instance]);
    expect(chart.getIndicatorRecords()).toEqual([record]);
    chart.destroy();
  });

  it("removes the record when the study is removed", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    const id = chart.addStudy("sma");
    chart.removeStudy(id);
    expect(chart.getIndicatorRecord(id)).toBeUndefined();
    expect(chart.studyInstances).toEqual([]);
    chart.destroy();
  });
});
