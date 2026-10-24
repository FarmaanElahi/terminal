import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { toHeikinAshi } from "../../src/core/chart-types.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

function makeBars(count = 60): Bar[] {
  const bars: Bar[] = [];
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    const open = price;
    const change = index % 7 === 0 ? -4 : 6;
    const close = open + change;
    bars.push({
      t: Date.UTC(2024, 0, 1 + index),
      o: open,
      h: Math.max(open, close) + 1,
      l: Math.min(open, close) - 1,
      c: close,
      v: 1_000 + index,
    });
    price = close;
  }
  return bars;
}

function sma(values: readonly (number | null)[], length: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  let count = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value == null) {
      out.push(null);
      continue;
    }
    sum += value;
    count += 1;
    if (index >= length) {
      const dropped = values[index - length];
      if (dropped != null) {
        sum -= dropped;
        count -= 1;
      }
    }
    out.push(index >= length - 1 ? sum / count : null);
  }
  return out;
}

function feedFor(bars: readonly Bar[]): ChartFeed {
  return {
    snapshot: () => bars as Bar[],
    load: async () => bars as Bar[],
  };
}

beforeEach(() => {
  installFakeDom();
});

describe("prepared series, study source, and legend", () => {
  it("evaluates HA studies on display bars and reports display legend values", async () => {
    const bars = makeBars();
    const chart = new AtlasChart(createHost(), {
      feed: feedFor(bars),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    chart.addStudy("sma", { length: 3 });

    const sourceEvaluation = chart.getStudyEvaluations()[0];
    const sourceValues = sourceEvaluation?.result.plots.sma?.values ?? [];
    const sourceSma = sma(bars.map((bar) => bar.c), 3);
    expect(sourceValues[sourceValues.length - 1]).toBeCloseTo(sourceSma[sourceSma.length - 1] ?? 0);

    const sourceRevision = chart.preparedSeries.revision;
    chart.setChartType("heikin-ashi");

    const prepared = chart.preparedSeries;
    const haBars = toHeikinAshi(bars);
    expect(prepared.studySource).toBe("display");
    expect(prepared.revision).toBeGreaterThan(sourceRevision);

    const evaluation = chart.getStudyEvaluations()[0];
    const values = evaluation?.result.plots.sma?.values ?? [];
    expect(values).toHaveLength(haBars.length);
    const expected = sma(haBars.map((bar) => bar.c), 3);
    expect(values[values.length - 1]).toBeCloseTo(expected[expected.length - 1] ?? 0);
    expect(values[values.length - 1]).not.toBeCloseTo(sourceSma[sourceSma.length - 1] ?? -1);

    const legend = chart.getState().legend;
    expect(legend).not.toBeNull();
    if (!legend) throw new Error("expected a legend payload");
    const displayBar = prepared.bars[legend.displayIndex];
    const sourceBar = chart.getBars()[legend.sourceIndex];
    expect(legend.bar.c).toBeCloseTo(displayBar?.c ?? 0);
    expect(legend.sourceBar?.c).toBeCloseTo(sourceBar?.c ?? 0);
    expect(legend.index).toBe(legend.displayIndex);
    expect(legend.total).toBe(prepared.bars.length);
    expect(legend.bar.c).not.toBeCloseTo(legend.sourceBar?.c ?? -1);

    chart.destroy();
  });

  it("evaluates Renko studies on brick closes and keeps the source bar separate", async () => {
    const bars = makeBars();
    const chart = new AtlasChart(createHost(), {
      feed: feedFor(bars),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    chart.addStudy("sma", { length: 3 });
    chart.setChartType("renko");
    chart.setChartTypeOptions({ renkoBrickSize: 3 });

    const prepared = chart.preparedSeries;
    expect(prepared.studySource).toBe("display");
    expect(prepared.bars.length).toBeGreaterThan(0);
    const values = chart.getStudyEvaluations()[0]?.result.plots.sma?.values ?? [];
    const expected = sma(prepared.bars.map((bar) => bar.c), 3);
    expect(values).toHaveLength(prepared.bars.length);
    expect(values[values.length - 1]).toBeCloseTo(expected[expected.length - 1] ?? 0);

    const legend = chart.getState().legend;
    if (!legend) throw new Error("expected a legend payload");
    expect(legend.index).toBe(legend.displayIndex);
    expect(legend.sourceIndex).toBeGreaterThanOrEqual(0);
    expect(legend.bar.o).toBeCloseTo(prepared.bars[legend.displayIndex]?.o ?? 0);
    expect(legend.sourceBar?.t).toBe(bars[legend.sourceIndex]?.t);

    chart.destroy();
  });

  it("re-evaluates studies and revises the prepared series on type and option changes", async () => {
    const bars = makeBars();
    const chart = new AtlasChart(createHost(), {
      feed: feedFor(bars),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    chart.addStudy("sma", { length: 3 });

    const candleRevision = chart.preparedSeries.revision;
    const candleValue = chart.getStudyEvaluations()[0]?.result.plots.sma?.values.at(-1);
    chart.setChartType("renko");
    const renkoRevision = chart.preparedSeries.revision;
    const renkoLength = chart.preparedSeries.bars.length;
    const renkoValue = chart.getStudyEvaluations()[0]?.result.plots.sma?.values.at(-1);
    expect(renkoRevision).toBeGreaterThan(candleRevision);
    expect(renkoValue).not.toBe(candleValue);

    chart.setChartTypeOptions({ renkoBrickSize: 20 });
    expect(chart.preparedSeries.revision).toBeGreaterThan(renkoRevision);
    expect(chart.preparedSeries.bars.length).not.toBe(renkoLength);
    expect(chart.getStudyEvaluations()[0]?.result.plots.sma?.values.at(-1)).not.toBe(renkoValue);

    const beforeCandle = chart.preparedSeries.revision;
    chart.setChartType("candle");
    expect(chart.preparedSeries.revision).toBeGreaterThan(beforeCandle);
    expect(chart.preparedSeries.studySource).toBe("source");

    chart.destroy();
  });

  it("keeps normal source studies and legend values unchanged", async () => {
    const bars = makeBars();
    const chart = new AtlasChart(createHost(), {
      feed: feedFor(bars),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    chart.addStudy("sma", { length: 5 });

    const prepared = chart.preparedSeries;
    expect(prepared.studySource).toBe("source");
    const values = chart.getStudyEvaluations()[0]?.result.plots.sma?.values ?? [];
    const expected = sma(bars.map((bar) => bar.c), 5);
    expect(values).toHaveLength(bars.length);
    expect(values[values.length - 1]).toBeCloseTo(expected[expected.length - 1] ?? 0);

    const legend = chart.getState().legend;
    if (!legend) throw new Error("expected a legend payload");
    expect(legend.index).toBe(legend.sourceIndex);
    expect(legend.total).toBe(bars.length);
    expect(legend.bar.c).toBeCloseTo(bars[legend.index]?.c ?? 0);
    expect(legend.sourceBar?.c).toBeCloseTo(legend.bar.c);

    chart.destroy();
  });

  it("maps duplicate sequence timestamps to distinct, deterministic display bars", async () => {
    const bars = makeBars();
    const chart = new AtlasChart(createHost(), {
      feed: feedFor(bars),
      symbol: "NVDA",
      timeframe: "1D",
    });
    await chart.whenReady();
    chart.setChartType("renko");
    chart.setChartTypeOptions({ renkoBrickSize: 2 });

    const prepared = chart.preparedSeries;
    let duplicate = -1;
    for (let index = 1; index < prepared.bars.length; index += 1) {
      if (prepared.sourceIndexAt(index) === prepared.sourceIndexAt(index - 1)) {
        duplicate = index - 1;
        break;
      }
    }
    expect(duplicate).toBeGreaterThanOrEqual(0);

    const first = prepared.displayIdentityAt(duplicate);
    const second = prepared.displayIdentityAt(duplicate + 1);
    expect(first.time).toBe(second.time);
    expect(first.occurrence).toBe(0);
    expect(second.occurrence).toBe(1);
    expect(first.displayIndex).not.toBe(second.displayIndex);

    expect(chart.getIndexForTime(first.time)).toBe(duplicate);
    expect(prepared.displayIndexForTime(first.time, 1)).toBe(duplicate + 1);

    chart.setCrosshairAt(duplicate);
    const firstLegend = chart.getState().legend;
    chart.setCrosshairAt(duplicate + 1);
    const secondLegend = chart.getState().legend;
    if (!firstLegend || !secondLegend) throw new Error("expected legend payloads");
    expect(firstLegend.displayIndex).toBe(duplicate);
    expect(secondLegend.displayIndex).toBe(duplicate + 1);
    expect(firstLegend.bar.c).not.toBe(secondLegend.bar.c);

    chart.destroy();
  });


  it("prefers the v1 loadBars contract and passes request identity", async () => {
    const bars = makeBars(40);
    const requests: Array<{ requestId: number; firstDataRequest: boolean; hasSignal: boolean }> = [];
    const chart = new AtlasChart(createHost(), {
      symbol: "NVDA",
      timeframe: "1D",
      feed: {
        load: async () => {
          throw new Error("legacy load must not be used when loadBars exists");
        },
        loadBars: async (request) => {
          requests.push({
            requestId: request.requestId,
            firstDataRequest: request.firstDataRequest,
            hasSignal: request.signal instanceof AbortSignal,
          });
          return { bars, requestId: request.requestId };
        },
      },
    });
    await chart.whenReady();
    expect(chart.getBars()).toHaveLength(bars.length);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.requestId).toBeGreaterThan(0);
    expect(requests[0]?.firstDataRequest).toBe(true);
    expect(requests[0]?.hasSignal).toBe(true);
    chart.destroy();
  });
  it("subscribes to live bars and merges or appends updates", async () => {
    const bars = makeBars(40);
    let onBar: ((bar: (typeof bars)[number]) => void) | null = null;
    let unsubscribed = 0;
    const chart = new AtlasChart(createHost(), {
      symbol: "NVDA",
      timeframe: "1D",
      feed: {
        loadBars: async (request) => ({ bars, requestId: request.requestId }),
        subscribeBars: (subscription) => {
          onBar = subscription.onBar;
          return () => {
            unsubscribed += 1;
          };
        },
      },
    });
    await chart.whenReady();
    const deliver = onBar as ((bar: (typeof bars)[number]) => void) | null;
    expect(deliver).not.toBeNull();
    if (!deliver) throw new Error("missing subscription");
    const last = bars[bars.length - 1];
    if (!last) throw new Error("missing bar");
    deliver({ ...last, c: last.c + 1 });
    expect(chart.getBars().at(-1)?.c).toBe(last.c + 1);
    const next = { ...last, t: last.t + 86_400_000, o: last.c, h: last.c + 1, l: last.c - 1, c: last.c + 0.5, v: 1 };
    deliver(next);
    expect(chart.getBars()).toHaveLength(bars.length + 1);
    expect(chart.getBars().at(-1)?.t).toBe(next.t);
    chart.destroy();
    expect(unsubscribed).toBe(1);
  });

  it("backfills older bars when the viewport reaches the left edge", async () => {
    const bars = makeBars(200);
    const older = Array.from({ length: 50 }, (_, index) => {
      const base = bars[0];
      if (!base) throw new Error("missing bar");
      return {
        ...base,
        t: base.t - (50 - index) * 86_400_000,
        o: base.o,
        h: base.h,
        l: base.l,
        c: base.c,
        v: base.v,
      };
    });
    const requests: Array<{ firstDataRequest: boolean; to?: number; countBack?: number }> = [];
    const chart = new AtlasChart(createHost(), {
      symbol: "NVDA",
      timeframe: "1D",
      feed: {
        loadBars: async (request) => {
          requests.push({ firstDataRequest: request.firstDataRequest, to: request.to, countBack: request.countBack });
          return request.firstDataRequest ? { bars, requestId: request.requestId } : { bars: older, requestId: request.requestId };
        },
      },
    });
    await chart.whenReady();
    expect(chart.getBars()).toHaveLength(200);
    chart.setViewport({ firstBar: 0 });
    chart.invalidateEvent({ type: "viewport" });
    await vi.waitFor(() => expect(chart.getBars()).toHaveLength(250));
    expect(requests.at(-1)).toMatchObject({ firstDataRequest: false, countBack: expect.any(Number) });
    expect(requests.at(-1)?.to).toBe(Number(bars[0]?.t) - 1);
    expect(chart.getBars()[0]?.t).toBe(older[0]?.t);
    chart.destroy();
  });

  it("cancels an in-flight backfill on destroy", async () => {
    const bars = makeBars(200);
    const requests: number[] = [];
    const cancelBars = vi.fn();
    const chart = new AtlasChart(createHost(), {
      symbol: "NVDA",
      timeframe: "1D",
      feed: {
        cancelBars,
        loadBars: async (request) => {
          requests.push(request.requestId);
          if (request.firstDataRequest) return { bars, requestId: request.requestId };
          return await new Promise<never>(() => undefined);
        },
      },
    });
    await chart.whenReady();
    chart.setViewport({ firstBar: 0 });
    chart.invalidateEvent({ type: "viewport" });
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const backfillId = requests[1];
    if (backfillId == null) throw new Error("missing backfill request");
    chart.destroy();
    expect(cancelBars).toHaveBeenCalledWith(backfillId);
  });

});
