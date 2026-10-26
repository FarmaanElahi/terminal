import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { StudyWorkerRequest, StudyWorkerResponse, WorkerLike } from "../../src/core/study-engine.js";
import { evaluateStudyWorkerRequest } from "../../src/core/study-worker-runtime.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";
import type { StudyOutputDraft } from "../../src/core/study-model/types.js";

const bars: Bar[] = Array.from({ length: 24 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return { loadBars: async (request) => ({ bars, requestId: request.requestId }) };
}

interface WorkerHarness {
  worker: WorkerLike;
  requests: StudyWorkerRequest[];
  latest(): StudyWorkerRequest;
  respond(request: StudyWorkerRequest, response: StudyWorkerResponse): void;
  terminated(): boolean;
}

function harness(options: { auto?: boolean; failPost?: boolean } = {}): WorkerHarness {
  const requests: StudyWorkerRequest[] = [];
  let listener: ((event: { data: StudyWorkerResponse }) => void) | null = null;
  let terminated = false;
  const worker: WorkerLike = {
    postMessage(message) {
      if (options.failPost) throw new Error("worker offline");
      requests.push(message);
      if (options.auto) {
        queueMicrotask(() => listener?.({ data: evaluateStudyWorkerRequest(message) }));
      }
    },
    addEventListener: (_type, next) => {
      listener = next;
    },
    terminate: () => {
      terminated = true;
    },
  };
  return {
    worker,
    requests,
    latest: () => {
      const request = requests.at(-1);
      if (!request) throw new Error("no worker request");
      return request;
    },
    respond: (request, response) => listener?.({ data: response }),
    terminated: () => terminated,
  };
}

function workerDraft(value: number): StudyOutputDraft {
  return {
    contractVersion: "atlas.study-output/1",
    meta: { title: "SMA", overlay: true, legend: true },
    barSpace: {
      startIndex: 0,
      endIndex: bars.length - 1,
      startTime: bars[0]!.t,
      endTime: bars[bars.length - 1]!.t,
      intervalMs: bars[1]!.t - bars[0]!.t,
      chartBarCount: bars.length,
      completeness: "complete",
    },
    series: [{
      id: "sma",
      key: "sma",
      title: "SMA",
      pane: "price",
      scale: "auto",
      family: "value",
      render: "line",
      points: bars.map((bar) => ({ time: bar.t, value })),
      style: { color: "#2962ff", width: 1.5, lineStyle: "solid" },
    }],
    markers: [],
    overlays: [],
    drawings: [],
    barColors: [],
    trades: [],
    profiles: [],
  };
}

function workerResponse(request: StudyWorkerRequest, value: number): StudyWorkerResponse {
  return {
    requestId: request.requestId,
    outputDraft: workerDraft(value),
    durationMs: 2,
    warning: null,
  };
}

async function readyChart(worker?: WorkerLike): Promise<AtlasChart> {
  const chart = new AtlasChart(createHost(), {
    feed: feed(),
    symbol: "NVDA",
    timeframe: "1D",
    ...(worker ? { studyWorker: worker } : {}),
  });
  await chart.whenReady();
  flushAnimationFrames();
  return chart;
}

beforeEach(() => {
  installFakeDom();
});

describe("AtlasChart study worker wiring", () => {
  it("keeps the main series synchronous and applies study results asynchronously", async () => {
    const fake = harness();
    const chart = await readyChart(fake.worker);
    expect(chart.getState().status.bars).toBe(bars.length);

    const id = chart.addStudy("sma", { length: 3 });
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(fake.latest().context.symbol.name).toBe("NVIDIA Corp.");
    expect(chart.getStudyEvaluations()).toHaveLength(0);

    const request = fake.latest();
    fake.respond(request, workerResponse(request, 11));
    await vi.waitFor(() => expect(chart.getStudyEvaluations()).toHaveLength(1));

    const evaluation = chart.getStudyEvaluations()[0]!;
    expect(evaluation.instance.id).toBe(id);
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).sma?.values[0]).toBe(11);
    chart.destroy();
  });

  it("drops a stale worker response and applies the latest request", async () => {
    const fake = harness();
    const chart = await readyChart(fake.worker);
    const id = chart.addStudy("sma", { length: 3 });
    const stale = fake.latest();

    chart.updateStudy(id, { length: 5 });
    const latest = fake.latest();
    expect(latest.requestId).not.toBe(stale.requestId);

    fake.respond(stale, workerResponse(stale, 111));
    fake.respond(latest, workerResponse(latest, 222));
    await vi.waitFor(() => expect(chart.getStudyEvaluations()).toHaveLength(1));

    const values = seriesMap(chart.getStudyEvaluations()[0]).sma?.values ?? [];
    expect(values[0]).toBe(222);
    chart.destroy();
  });

  it("surfaces worker evaluation errors without replacing the series", async () => {
    const fake = harness();
    const chart = await readyChart(fake.worker);
    const id = chart.addStudy("sma", { length: 3 });
    const request = fake.latest();

    fake.respond(request, {
      requestId: request.requestId,
      error: { studyId: id, code: "calculate", message: "boom" },
      warning: null,
    });
    await vi.waitFor(() => expect(chart.getStudyEvaluations()[0]?.error?.message).toBe("boom"));
    expect(chart.getState().status.bars).toBe(bars.length);
    chart.destroy();
  });

  it("surfaces a typed error when the worker cannot accept a request", async () => {
    const fake = harness({ failPost: true });
    const chart = await readyChart(fake.worker);
    chart.addStudy("sma", { length: 3 });

    await vi.waitFor(() => expect(chart.getStudyEvaluations()[0]?.error?.code).toBe("calculate"));
    expect(chart.getStudyEvaluations()[0]?.error?.message).toBe("worker offline");
    chart.destroy();
  });

  it("matches the native study result through the real worker runtime", async () => {
    const native = await readyChart();
    native.addStudy("sma", { length: 3 });
    const expected = seriesMap(native.getStudyEvaluations()[0]).sma?.values;

    const fake = harness({ auto: true });
    const workerChart = await readyChart(fake.worker);
    workerChart.addStudy("sma", { length: 3 });
    await vi.waitFor(() => expect(workerChart.getStudyEvaluations()).toHaveLength(1));

    expect(seriesMap(workerChart.getStudyEvaluations()[0]).sma?.values).toEqual(expected);
    native.destroy();
    workerChart.destroy();
  });

  it("terminates the worker and ignores a pending result after destroy", async () => {
    const fake = harness();
    const chart = await readyChart(fake.worker);
    chart.addStudy("sma", { length: 3 });
    const request = fake.latest();

    chart.destroy();
    expect(fake.terminated()).toBe(true);
    fake.respond(request, workerResponse(request, 42));
    await Promise.resolve();
    expect(chart.getStudyEvaluations()).toHaveLength(0);
  });
});
