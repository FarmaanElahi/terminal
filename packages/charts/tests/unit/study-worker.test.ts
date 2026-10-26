import { afterEach, describe, expect, it, vi } from "vitest";

import type { AtlasChartOptions } from "../../src/chart.js";
import { MockFeed, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { StudyEngine, StudyWorkerClient } from "../../src/core/study-engine.js";
import { evaluateStudyWorkerRequest, installStudyWorkerRuntime } from "../../src/core/study-worker-runtime.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyContext, StudyInstance } from "../../src/core/study-types.js";
import type { StudyOutputDraft } from "../../src/core/study-model/types.js";
import type { StudyWorkerRequest, StudyWorkerResponse, WorkerLike } from "../../src/core/study-engine.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = new MockFeed({ count: 80, delay: 0 }).barsFor("NVDA", "1D");
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? {
    symbol: "NVDA",
    name: "NVIDIA",
    exchange: "NASDAQ",
    currency: "USD",
    type: "equity",
  },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};

function fakeWorker(): {
  worker: WorkerLike;
  requests: StudyWorkerRequest[];
  respond: (response: StudyWorkerResponse) => void;
} {
  const requests: StudyWorkerRequest[] = [];
  let listener: ((event: { data: StudyWorkerResponse }) => void) | null = null;
  return {
    worker: {
      postMessage: (message) => requests.push(message),
      addEventListener: (_type, next) => {
        listener = next;
      },
    },
    requests,
    respond: (response) => listener?.({ data: response }),
  };
}

function instance(id = "sma-1"): StudyInstance {
  return { ...studyRegistry.create("sma", { length: 3 }), id };
}

afterEach(() => {
  vi.useRealTimers();
});
function draftValues(draft: StudyOutputDraft | undefined, key: string): (number | null)[] {
  const series = draft?.series.find((item) => item.family === "value" && item.key === key);
  return series?.family === "value" ? series.points.map((point) => point.value) : [];
}

function draft(value: number): StudyOutputDraft {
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

describe("study worker client", () => {
  it("round-trips a worker evaluation and generation-scoped request id", async () => {
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker);
    const secondary = new Map([["compare:SPY", bars.slice(0, 3)]]);
    const pending = client.execute(instance(), { ...context, secondary });
    expect(fake.requests).toHaveLength(1);
    const request = fake.requests[0]!;
    expect(request.studyId).toBe("sma-1");
    expect(request.context.secondary?.["compare:SPY"]).toHaveLength(3);
    expect(request.context.symbol.symbol).toBe("NVDA");
    expect(request.context.timeframe).toBe("1D");
    fake.respond({
      requestId: request.requestId,
      outputDraft: draft(12),
      durationMs: 4,
      warning: null,
    });
    const evaluation = await pending;
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).sma?.values).toHaveLength(bars.length);
    expect(evaluation.durationMs).toBe(4);
  });

  it("times out, cancels, and rejects superseded work", async () => {
    vi.useFakeTimers();
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker, new StudyEngine(), { timeoutMs: 25 });
    const target = instance();
    const first = client.execute(target, context);
    const second = client.execute(target, context);
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]?.requestId).not.toBe(fake.requests[0]?.requestId);
    await vi.advanceTimersByTimeAsync(30);
    const timedOut = await second;
    expect(timedOut.error?.code).toBe("timeout");
  });

  it("cancels by instance and supports an abort signal", async () => {
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker);
    const target = instance("sma-2");
    const pending = client.execute(target, context);
    expect(client.cancel(target.id)).toBe(true);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const controller = new AbortController();
    const aborted = client.execute(target, context, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
  });

  it("uses the native engine when no worker is supplied", async () => {
    const client = new StudyWorkerClient(null);
    const evaluation = await client.execute(instance(), context);
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).sma?.values.length).toBe(bars.length);
  });
});

describe("study worker runtime", () => {
  function request(type = "sma", id = "worker-sma"): import("../../src/core/study-engine.js").StudyWorkerRequest {
    const { secondary: _secondary, ...plain } = context;
    void _secondary;
    return {
      requestId: "request-1",
      studyId: id,
      type,
      inputs: { length: 3 },
      context: { ...plain, bars: [...bars], revision: "fixture" },
    };
  }

  it("evaluates and normalizes a request through the native engine", () => {
    const response = evaluateStudyWorkerRequest(request());
    expect(response.error).toBeUndefined();
    expect(draftValues(response.outputDraft, "sma")).toHaveLength(bars.length);
    expect(response.durationMs).toBeGreaterThanOrEqual(0);
    expect(response.warning).toBeNull();
  });

  it("evaluates a secondary-series study inside the worker", () => {
    const secondary = bars.map((bar) => ({ ...bar, c: bar.c + 10 }));
    const response = evaluateStudyWorkerRequest({
      requestId: "compare-request",
      studyId: "compare-worker",
      type: "compare",
      inputs: { symbol: "SPY" },
      context: {
        ...context,
        bars: [...bars],
        secondary: { "compare:SPY": secondary },
        revision: "compare-fixture",
      },
    });
    expect(response.error).toBeUndefined();
    expect(draftValues(response.outputDraft, "compare")[0]).toBe(secondary[0]!.c);
  });

  it("returns a typed error for an unknown study", () => {
    const response = evaluateStudyWorkerRequest(request("missing-study"));
    expect(response.error?.code).toBe("not-found");
    expect(response.outputDraft).toBeUndefined();
  });

  it("installs the message loop on a worker scope", () => {
    const responses: import("../../src/core/study-engine.js").StudyWorkerResponse[] = [];
    const listener: {
      current: ((event: { data: import("../../src/core/study-engine.js").StudyWorkerRequest }) => void) | null;
    } = { current: null };
    const scope = {
      postMessage: (message: import("../../src/core/study-engine.js").StudyWorkerResponse) => responses.push(message),
      addEventListener: (_type: "message", next: typeof listener.current) => {
        listener.current = next;
      },
      removeEventListener: () => {
        listener.current = null;
      },
    };
    const dispose = installStudyWorkerRuntime(scope);
    listener.current?.({ data: request() });
    expect(responses).toHaveLength(1);
    expect(responses[0]?.requestId).toBe("request-1");
    dispose();
    expect(listener.current).toBeNull();
  });
});

describe("study worker API typing", () => {
  it("accepts a browser Worker in AtlasChartOptions", () => {
    const options: AtlasChartOptions = { studyWorker: null as unknown as Worker };
    expect(options.studyWorker).toBeDefined();
  });
});

describe("study worker client", () => {
  it("round-trips a worker evaluation and generation-scoped request id", async () => {
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker);
    const secondary = new Map([["compare:SPY", bars.slice(0, 3)]]);
    const pending = client.execute(instance(), { ...context, secondary });
    expect(fake.requests).toHaveLength(1);
    const request = fake.requests[0]!;
    expect(request.studyId).toBe("sma-1");
    expect(request.context.secondary?.["compare:SPY"]).toHaveLength(3);
    expect(request.context.symbol.symbol).toBe("NVDA");
    expect(request.context.timeframe).toBe("1D");
    fake.respond({
      requestId: request.requestId,
      outputDraft: draft(12),
      durationMs: 4,
      warning: null,
    });
    const evaluation = await pending;
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).sma?.values).toHaveLength(bars.length);
    expect(evaluation.durationMs).toBe(4);
  });

  it("times out, cancels, and rejects superseded work", async () => {
    vi.useFakeTimers();
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker, new StudyEngine(), { timeoutMs: 25 });
    const target = instance();
    const first = client.execute(target, context);
    const second = client.execute(target, context);
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1]?.requestId).not.toBe(fake.requests[0]?.requestId);
    await vi.advanceTimersByTimeAsync(30);
    const timedOut = await second;
    expect(timedOut.error?.code).toBe("timeout");
  });

  it("cancels by instance and supports an abort signal", async () => {
    const fake = fakeWorker();
    const client = new StudyWorkerClient(fake.worker);
    const target = instance("sma-2");
    const pending = client.execute(target, context);
    expect(client.cancel(target.id)).toBe(true);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });

    const controller = new AbortController();
    const aborted = client.execute(target, context, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
  });

  it("uses the native engine when no worker is supplied", async () => {
    const client = new StudyWorkerClient(null);
    const evaluation = await client.execute(instance(), context);
    expect(evaluation.error).toBeNull();
    expect(seriesMap(evaluation).sma?.values.length).toBe(bars.length);
  });
});

describe("study worker runtime", () => {
  function request(type = "sma", id = "worker-sma"): import("../../src/core/study-engine.js").StudyWorkerRequest {
    const { secondary: _secondary, ...plain } = context;
    void _secondary;
    return {
      requestId: "request-1",
      studyId: id,
      type,
      inputs: { length: 3 },
      context: { ...plain, bars: [...bars], revision: "fixture" },
    };
  }

  it("evaluates and normalizes a request through the native engine", () => {
    const response = evaluateStudyWorkerRequest(request());
    expect(response.error).toBeUndefined();
    expect(draftValues(response.outputDraft, "sma")).toHaveLength(bars.length);
    expect(response.durationMs).toBeGreaterThanOrEqual(0);
    expect(response.warning).toBeNull();
  });

  it("evaluates a secondary-series study inside the worker", () => {
    const secondary = bars.map((bar) => ({ ...bar, c: bar.c + 10 }));
    const response = evaluateStudyWorkerRequest({
      requestId: "compare-request",
      studyId: "compare-worker",
      type: "compare",
      inputs: { symbol: "SPY" },
      context: {
        ...context,
        bars: [...bars],
        secondary: { "compare:SPY": secondary },
        revision: "compare-fixture",
      },
    });
    expect(response.error).toBeUndefined();
    expect(draftValues(response.outputDraft, "compare")[0]).toBe(secondary[0]!.c);
  });

  it("returns a typed error for an unknown study", () => {
    const response = evaluateStudyWorkerRequest(request("missing-study"));
    expect(response.error?.code).toBe("not-found");
    expect(response.outputDraft).toBeUndefined();
  });

  it("installs the message loop on a worker scope", () => {
    const responses: import("../../src/core/study-engine.js").StudyWorkerResponse[] = [];
    const listener: {
      current: ((event: { data: import("../../src/core/study-engine.js").StudyWorkerRequest }) => void) | null;
    } = { current: null };
    const scope = {
      postMessage: (message: import("../../src/core/study-engine.js").StudyWorkerResponse) => responses.push(message),
      addEventListener: (_type: "message", next: typeof listener.current) => {
        listener.current = next;
      },
      removeEventListener: () => {
        listener.current = null;
      },
    };
    const dispose = installStudyWorkerRuntime(scope);
    listener.current?.({ data: request() });
    expect(responses).toHaveLength(1);
    expect(responses[0]?.requestId).toBe("request-1");
    dispose();
    expect(listener.current).toBeNull();
  });
});

describe("study worker API typing", () => {
  it("accepts a browser Worker in AtlasChartOptions", () => {
    const options: AtlasChartOptions = { studyWorker: null as unknown as Worker };
    expect(options.studyWorker).toBeDefined();
  });
});
