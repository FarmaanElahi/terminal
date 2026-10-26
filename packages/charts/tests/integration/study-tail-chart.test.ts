import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

function bars(length: number): Bar[] {
  return Array.from({ length }, (_, index) => {
    const close = 100 + index;
    return {
      t: Date.UTC(2024, 0, 1) + index * 86_400_000,
      o: close - 1,
      h: close + 1,
      l: close - 2,
      c: close,
      v: 1_000,
    };
  });
}

function feed(values: readonly Bar[]): ChartFeed {
  return { loadBars: async (request) => ({ bars: values, requestId: request.requestId }) };
}

beforeEach(() => {
  installFakeDom();
});

describe("AtlasChart incremental study tail", () => {
  it("updates an appended and replaced last bar without changing the series", async () => {
    const source = bars(30);
    const chart = new AtlasChart(createHost(), {
      feed: feed(source),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    const id = chart.addStudy("sma", { length: 3 });
    const initial = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(seriesMap(initial).sma?.values).toHaveLength(30);

    const appended = { ...source[source.length - 1]!, t: source[source.length - 1]!.t + 86_400_000, c: 140, o: 139, h: 141, l: 138 };
    chart.pushBar(appended);
    const afterAppend = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(seriesMap(afterAppend).sma?.values).toHaveLength(31);
    expect(seriesMap(afterAppend).sma?.values[30]).toBeCloseTo((128 + 129 + 140) / 3, 8);

    const replaced = { ...appended, c: 150, o: 149, h: 151, l: 148 };
    chart.pushBar(replaced);
    const afterReplace = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    expect(seriesMap(afterReplace).sma?.values).toHaveLength(31);
    expect(seriesMap(afterReplace).sma?.values[30]).toBeCloseTo((128 + 129 + 150) / 3, 8);
    expect(chart.getBars()).toHaveLength(31);
    chart.destroy();
  });
});
