import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { compileJavaScriptStudy } from "../../src/core/javascript-study.js";
import { SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { StudyRegistry } from "../../src/core/study-definitions.js";
import { evaluateStudyWorkerRequest } from "../../src/core/study-worker-runtime.js";
import type {
  StudyWorkerRequest,
  StudyWorkerResponse,
  WorkerLike,
} from "../../src/core/study-engine.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 24 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index + 0.5,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return { loadBars: async (request) => ({ bars, requestId: request.requestId }) };
}

const spec = {
  id: "custom-js-line",
  name: "Custom JavaScript Line",
  shortName: "JS LINE",
  category: "custom" as const,
  inputs: [],
  plots: [{ id: "line", title: "Line", type: "line" as const, color: "series" }],
  pane: "main" as const,
  scale: "price" as const,
  warmup: 0,
  source: `
    return {
      plots: {
        line: { values: context.bars.map((bar) => bar.c - bar.o) },
      },
    };
  `,
};

function workerHarness(): {
  worker: WorkerLike;
  requests: StudyWorkerRequest[];
} {
  const requests: StudyWorkerRequest[] = [];
  let listener: ((event: { data: StudyWorkerResponse }) => void) | null = null;
  const worker: WorkerLike = {
    postMessage: (message) => {
      requests.push(message);
      const response = evaluateStudyWorkerRequest(message);
      queueMicrotask(() => listener?.({ data: response }));
    },
    addEventListener: (_type, next) => {
      listener = next;
    },
  };
  return { worker, requests };
}

beforeEach(() => {
  installFakeDom();
});

describe("JavaScript study runtime", () => {
  it("compiles a source body into a native study definition", () => {
    const definition = compileJavaScriptStudy(spec);
    const evaluation = new StudyEngine({ registry: new StudyRegistry([definition]) }).evaluateOne(
      { id: "js-1", type: spec.id, inputs: {} },
      {
        bars,
        symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
        timeframe: "1D",
        session: SESSION_INFO,
        visible: { from: 0, to: bars.length - 1 },
      },
    );
    expect(definition.source).toBe(spec.source);
    expect(evaluation.result.plots.line?.values).toHaveLength(bars.length);
  });

  it("registers a custom study on one chart without polluting another", async () => {
    const chart = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    const other = new AtlasChart(createHost(), { feed: feed(), symbol: "NVDA", timeframe: "1D" });
    await chart.whenReady();
    await other.whenReady();

    chart.registerJavaScriptStudy(spec);
    const id = chart.addStudy(spec.id);
    expect(chart.getStudyEvaluations().find((item) => item.instance.id === id)?.result.plots.line?.values[0]).toBe(0.5);
    expect(chart.getStudyCatalog().some((item) => item.id === spec.id)).toBe(true);
    expect(chart.getCapabilities().customStudies).toBe(true);
    expect(other.getStudyCatalog().some((item) => item.id === spec.id)).toBe(false);
    expect(other.getCapabilities().customStudies).toBe(false);
    chart.destroy();
    other.destroy();
  });

  it("evaluates source-backed studies in a worker when configured", async () => {
    const fake = workerHarness();
    const chart = new AtlasChart(createHost(), {
      feed: feed(),
      symbol: "NVDA",
      timeframe: "1D",
      studyWorker: fake.worker,
    });
    await chart.whenReady();
    chart.registerJavaScriptStudy(spec);
    const id = chart.addStudy(spec.id);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.source).toContain("bar.c - bar.o");
    expect(fake.requests[0]?.definition?.id).toBe(spec.id);
    await vi.waitFor(() => {
      expect(chart.getStudyEvaluations().find((item) => item.instance.id === id)?.result.plots.line?.values[0]).toBe(0.5);
    });
    flushAnimationFrames();
    chart.destroy();
  });
});
