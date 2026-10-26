import { describe, expect, it, vi } from "vitest";

import type {
  EngineContextSnapshot,
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  PreparedScript,
  ScriptingEngine,
} from "../../src/core/script-engine.js";
import {
  StudyWorkerSession,
  installStudyWorker,
} from "../../src/core/study-model/index.js";
import type { StudySessionWorkerScope } from "../../src/core/study-model/index.js";
import type {
  StudyWorkerIn,
  StudyWorkerLike,
  StudyWorkerOut,
} from "../../src/core/study-model/index.js";
import type { StudyDiagnostic, StudyRun } from "../../src/core/study-model/index.js";
import {
  fakeMarket,
  fakePrepared,
  mixedBars,
  mixedDraftFixture,
} from "../helpers/study-model-session-fixture.js";

class FakeWorker implements StudyWorkerLike {
  readonly messages: StudyWorkerIn[] = [];
  private readonly listeners = new Set<(event: { data: StudyWorkerOut }) => void>();

  get listenerCount(): number {
    return this.listeners.size;
  }

  postMessage(message: StudyWorkerIn): void {
    this.messages.push(message);
  }

  addEventListener(_type: "message", listener: (event: { data: StudyWorkerOut }) => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "message", listener: (event: { data: StudyWorkerOut }) => void): void {
    this.listeners.delete(listener);
  }

  emit(message: StudyWorkerOut): void {
    for (const listener of this.listeners) listener({ data: message });
  }

  last<T extends StudyWorkerIn["kind"]>(kind: T): Extract<StudyWorkerIn, { kind: T }> | undefined {
    return [...this.messages].reverse().find(
      (message): message is Extract<StudyWorkerIn, { kind: T }> => message.kind === kind,
    );
  }
}

class GatewayWorkerEngine implements ScriptingEngine {
  readonly language = "fake";
  readonly capabilities = { streaming: true, visibleRange: true, inputs: true, props: true };
  fetchCalls = 0;
  badContext = false;

  async prepare(): Promise<PreparedScript> {
    return fakePrepared;
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    let stopped = false;
    void (async () => {
      const bars = await request.fetchSeries?.("SPY", "1D", { limit: 2 }) ?? [];
      this.fetchCalls += 1;
      if (stopped) return;
      const draft = mixedDraftFixture();
      const first = draft.series[0] as unknown as { points: Array<{ value: number | null }> };
      if (first.points[0]) first.points[0].value = bars.length;
      handlers.onOutput?.(draft);
      handlers.onDone?.();
    })();
    return {
      stop: () => { stopped = true; },
      update: () => {},
      setVisibleRange: () => {},
      notifyBars: () => {},
      getContext: async () => this.badContext
        ? { ...contextSnapshot, variables: { bad: () => undefined } }
        : contextSnapshot,
    };
  }
}

class NonSerializableWorkerEngine implements ScriptingEngine {
  readonly language = "fake";
  readonly capabilities = { streaming: false, visibleRange: false, inputs: false };

  async prepare(): Promise<PreparedScript> {
    return fakePrepared;
  }

  execute(_request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    const draft = mixedDraftFixture();
    (draft.series[0] as unknown as { style: { color: unknown } }).style.color = () => "not cloneable";
    handlers.onOutput?.(draft);
    return {
      stop: () => {},
      update: () => {},
      setVisibleRange: () => {},
      notifyBars: () => {},
    };
  }
}

class LocalWorker implements StudyWorkerLike {
  private mainListener: ((event: { data: StudyWorkerOut }) => void) | null = null;
  private workerListener: ((event: { data: StudyWorkerIn }) => void) | null = null;

  constructor(engine: ScriptingEngine) {
    const scope: StudySessionWorkerScope = {
      postMessage: (message) => queueMicrotask(() => this.mainListener?.({ data: message })),
      addEventListener: (_type, listener) => { this.workerListener = listener; },
    };
    installStudyWorker(scope, engine, {
      gateway: { series: true, lowerTimeframe: true, footprint: true },
    });
  }

  postMessage(message: StudyWorkerIn): void {
    queueMicrotask(() => this.workerListener?.({ data: message }));
  }

  addEventListener(_type: "message", listener: (event: { data: StudyWorkerOut }) => void): void {
    this.mainListener = listener;
  }
}

const contextSnapshot: EngineContextSnapshot = {
  language: "fake",
  phase: "idle",
  barIndex: 0,
  meta: fakePrepared.meta,
  plots: {},
  variables: { value: 1 },
  warnings: [],
};

function makeSession(
  worker: FakeWorker,
  overrides: Partial<ConstructorParameters<typeof StudyWorkerSession>[0]> = {},
): {
  session: StudyWorkerSession;
  runs: StudyRun[];
  diagnostics: StudyDiagnostic[];
  fetchSeries: ReturnType<typeof vi.fn>;
  revision: { value: string };
} {
  const runs: StudyRun[] = [];
  const diagnostics: StudyDiagnostic[] = [];
  const revision = { value: "data-1" };
  const fetchSeries = vi.fn(async () => mixedBars());
  const session = new StudyWorkerSession({
    worker,
    sessionId: "session-1",
    generation: 2,
    instanceId: "study-worker-1",
    prepared: fakePrepared,
    market: { symbol: fakeMarket.symbol, timeframe: fakeMarket.timeframe, symbolInfo: fakeMarket.symbolInfo },
    getBars: mixedBars,
    inputs: {},
    mode: "static",
    dataRevision: () => revision.value,
    fetchSeries,
    onRun: (run) => runs.push(run),
    onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    ...overrides,
  });
  return { session, runs, diagnostics, fetchSeries, revision };
}

function output(
  runId: string,
  overrides: Partial<Extract<StudyWorkerOut, { kind: "output" }>> = {},
): Extract<StudyWorkerOut, { kind: "output" }> {
  return {
    kind: "output",
    sessionId: "session-1",
    generation: 2,
    runId,
    dataRevision: "data-1",
    output: mixedDraftFixture(),
    ...overrides,
  };
}

describe("study worker session", () => {
  it("round-trips execute/output/alerts/warnings and stamps a run", () => {
    const worker = new FakeWorker();
    const { session, runs, diagnostics } = makeSession(worker);
    session.start();
    expect(worker.last("hello")).toBeDefined();
    const execute = worker.last("execute");
    expect(execute?.prepared).toEqual(fakePrepared);
    expect(execute?.bars).toHaveLength(4);
    expect(execute?.generation).toBe(2);
    expect(execute?.canFetchSeries).toBe(true);

    worker.emit({
      kind: "alert",
      sessionId: "session-1",
      runId: "worker-run-1",
      alert: {
        id: "worker-alert",
        message: "triggered",
        time: mixedBars()[1]!.t,
        barIndex: 1,
        cause: "live",
      },
    });
    worker.emit({
      kind: "warning",
      sessionId: "session-1",
      warning: { message: "worker warning", barIndex: 0 },
    });
    worker.emit(output("worker-run-1"));

    expect(runs).toHaveLength(1);
    expect(diagnostics).toHaveLength(0);
    expect(runs[0]?.output.revision).toEqual({
      runId: "study-worker-1:0",
      sequence: 0,
      dataRevision: "data-1",
    });
    expect(runs[0]?.alerts[0]?.id).toBe("worker-alert");
    expect(runs[0]?.warnings[0]?.message).toBe("worker warning");
    expect(runs[0]?.output.barSpace.chartBarCount).toBe(4);

    session.stop();
  });

  it("rejects stale generations, duplicate run ids, old revisions, and post-stop output", () => {
    const worker = new FakeWorker();
    const { session, runs, diagnostics, revision } = makeSession(worker);
    session.start();
    worker.emit(output("run-1", { generation: 1 }));
    expect(runs).toHaveLength(0);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-generation")).toBe(true);

    worker.emit(output("run-2"));
    expect(runs).toHaveLength(1);
    worker.emit(output("run-2"));
    expect(runs).toHaveLength(1);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-run")).toBe(true);

    revision.value = "data-2";
    worker.emit(output("run-3", { dataRevision: "data-1" }));
    expect(runs).toHaveLength(1);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-data-revision")).toBe(true);

    session.stop();
    worker.emit(output("run-4"));
    expect(runs).toHaveLength(1);
  });

  it("round-trips contexts as isolated copies and executes host data requests", async () => {
    const worker = new FakeWorker();
    const { session, fetchSeries } = makeSession(worker);
    session.start();

    const pending = session.getContext(["variables"]);
    const contextRequest = worker.last("getContext");
    expect(contextRequest).toBeDefined();
    worker.emit({
      kind: "contextResult",
      sessionId: "session-1",
      reqId: contextRequest!.reqId,
      snapshot: contextSnapshot,
    });
    const snapshot = await pending;
    expect(snapshot?.variables.value).toBe(1);
    snapshot!.variables.value = 99;
    const second = session.getContext(["variables"]);
    const secondRequest = worker.last("getContext");
    worker.emit({
      kind: "contextResult",
      sessionId: "session-1",
      reqId: secondRequest!.reqId,
      snapshot: contextSnapshot,
    });
    expect((await second)?.variables.value).toBe(1);

    worker.emit({
      kind: "dataRequest",
      sessionId: "session-1",
      reqId: 41,
      kindOf: "series",
      symbol: "SPY",
      timeframe: "1D",
      range: { limit: 2 },
    });
    await vi.waitFor(() => {
      expect(worker.messages.some(
        (message) => message.kind === "dataResult" && message.reqId === 41,
      )).toBe(true);
    });
    expect(fetchSeries).toHaveBeenCalledWith("SPY", "1D", { limit: 2 });
    const dataResult = worker.messages.find(
      (message): message is Extract<StudyWorkerIn, { kind: "dataResult" }> =>
        message.kind === "dataResult" && message.reqId === 41,
    );
    expect(dataResult?.bars).toHaveLength(4);
    session.stop();
  });

  it("tracks update, viewport, and notify causes and worker errors", () => {
    const worker = new FakeWorker();
    const { session, runs, diagnostics } = makeSession(worker);
    session.start();
    worker.emit(output("initial"));
    session.notifyBars("complete");
    worker.emit(output("backfill", { dataRevision: "data-1" }));
    expect(runs.at(-1)?.cause).toBe("backfill");
    session.update({ length: 5 });
    worker.emit(output("inputs"));
    expect(runs.at(-1)?.cause).toBe("inputs");
    session.setVisibleRange({ left: 1, right: 2 });
    worker.emit(output("viewport"));
    expect(runs.at(-1)?.cause).toBe("viewport");

    worker.emit({
      kind: "error",
      sessionId: "session-1",
      message: "worker failed",
      code: "worker-failure",
    });
    expect(session.status).toBe("error");
    expect(diagnostics.some((diagnostic) => diagnostic.code === "worker-failure")).toBe(true);
    session.stop();
  });

  it("isolates sessions sharing one worker and removes listeners on stop", () => {
    const worker = new FakeWorker();
    const first = makeSession(worker);
    const second = makeSession(worker, {
      sessionId: "session-2",
      instanceId: "study-worker-2",
    });
    first.session.start();
    second.session.start();
    worker.emit({
      kind: "alert",
      sessionId: "session-1",
      runId: "a",
      alert: { id: "a-alert", message: "a", time: mixedBars()[0]!.t, barIndex: 0 },
    });
    worker.emit(output("session-2-output", { sessionId: "session-2" }));
    expect(second.runs).toHaveLength(1);
    expect(second.runs[0]?.alerts).toHaveLength(0);
    worker.emit({
      kind: "error",
      sessionId: "session-1",
      message: "only first",
      code: "first-only",
    });
    expect(second.session.status).not.toBe("error");
    first.session.stop();
    expect(worker.listenerCount).toBe(1);
    worker.emit(output("session-2-later", { sessionId: "session-2" }));
    expect(second.runs).toHaveLength(2);
    expect(first.diagnostics.some((diagnostic) => diagnostic.code === "stale-session")).toBe(false);
    second.session.stop();
    expect(worker.listenerCount).toBe(0);
  });

  it("rejects stale markets, infers appends, and preserves run metadata", () => {
    const worker = new FakeWorker();
    let market = { symbol: "NVDA", timeframe: "1D" };
    let bars = mixedBars();
    const runs: StudyRun[] = [];
    const diagnostics: StudyDiagnostic[] = [];
    const session = new StudyWorkerSession({
      worker,
      sessionId: "session-meta",
      generation: 4,
      instanceId: "study-meta",
      prepared: fakePrepared,
      market: { symbol: "NVDA", timeframe: "1D" },
      getMarket: () => market,
      getBars: () => bars,
      inputs: {},
      mode: "static",
      dataRevision: () => "data-1",
      definitionVersion: "7",
      sourceHash: "source-7",
      onRun: (run) => runs.push(run),
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    session.start();
    worker.emit({
      kind: "output",
      sessionId: "session-meta",
      generation: 4,
      runId: "meta-1",
      dataRevision: "data-1",
      output: mixedDraftFixture(),
    });
    expect(runs[0]?.definitionVersion).toBe("7");
    expect(runs[0]?.sourceHash).toBe("source-7");
    bars = [...bars, { ...bars[bars.length - 1]!, t: bars[bars.length - 1]!.t + 60_000 }];
    session.notifyBars();
    worker.emit({
      kind: "output",
      sessionId: "session-meta",
      generation: 4,
      runId: "meta-2",
      dataRevision: "data-1",
      output: mixedDraftFixture(),
    });
    expect(runs[1]?.cause).toBe("append");
    market = { symbol: "AAPL", timeframe: "1D" };
    worker.emit({
      kind: "output",
      sessionId: "session-meta",
      generation: 4,
      runId: "meta-3",
      dataRevision: "data-1",
      output: mixedDraftFixture(),
    });
    expect(runs).toHaveLength(2);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-market")).toBe(true);
    session.stop();
  });

  it("surfaces helloAck protocol failures", () => {
    const worker = new FakeWorker();
    const onError = vi.fn();
    const { session, diagnostics } = makeSession(worker, { onError });
    session.start();
    worker.emit({
      kind: "helloAck",
      protocolVersion: "atlas.study-worker/999",
      contractVersion: "atlas.study-output/1",
      engineLanguage: "fake",
      tokenSerializable: true,
      gateway: { series: true, lowerTimeframe: true, footprint: true },
    });
    expect(diagnostics.some((diagnostic) => diagnostic.code === "protocol-mismatch")).toBe(true);
    expect(session.status).toBe("error");
    expect(onError).toHaveBeenCalled();
    session.stop();
  });

  it("does not answer a worker data request after stop", async () => {
    const worker = new FakeWorker();
    let release: (bars: ReturnType<typeof mixedBars>) => void = () => {};
    const fetchSeries = vi.fn(() => new Promise<ReturnType<typeof mixedBars>>((resolve) => {
      release = resolve;
    }));
    const { session } = makeSession(worker, { fetchSeries });
    session.start();
    worker.emit({
      kind: "dataRequest",
      sessionId: "session-1",
      reqId: 77,
      kindOf: "series",
      symbol: "SPY",
      timeframe: "1D",
      range: { limit: 2 },
    });
    await Promise.resolve();
    session.stop();
    release(mixedBars());
    await Promise.resolve();
    expect(worker.messages.some(
      (message) => message.kind === "dataResult" && message.reqId === 77,
    )).toBe(false);
  });

  it("turns non-serializable worker output into an isolated error", async () => {
    const worker = new LocalWorker(new NonSerializableWorkerEngine());
    const runs: StudyRun[] = [];
    const diagnostics: StudyDiagnostic[] = [];
    const session = new StudyWorkerSession({
      worker,
      sessionId: "session-nonserializable",
      generation: 5,
      instanceId: "study-nonserializable",
      prepared: fakePrepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: fakeMarket.symbolInfo },
      getBars: mixedBars,
      inputs: {},
      mode: "static",
      dataRevision: () => "data-1",
      onRun: (run) => runs.push(run),
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    session.start();
    await vi.waitFor(() => {
      expect(diagnostics.some((diagnostic) => diagnostic.code === "non-serializable")).toBe(true);
    });
    expect(runs).toHaveLength(0);
    session.stop();
  });

  it("contains non-serializable worker context snapshots", async () => {
    const engine = new GatewayWorkerEngine();
    engine.badContext = true;
    const worker = new LocalWorker(engine);
    const diagnostics: StudyDiagnostic[] = [];
    const session = new StudyWorkerSession({
      worker,
      sessionId: "session-context",
      generation: 6,
      instanceId: "study-context",
      prepared: fakePrepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: fakeMarket.symbolInfo },
      getBars: mixedBars,
      inputs: {},
      mode: "static",
      dataRevision: () => "data-1",
      onRun: () => {},
      onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    session.start();
    const snapshot = await session.getContext(["variables"]);
    expect(snapshot).toBeNull();
    await vi.waitFor(() => {
      expect(diagnostics.some((diagnostic) => diagnostic.code === "non-serializable")).toBe(true);
    });
    session.stop();
  });

  it("round-trips the worker prepare handshake", async () => {
    const engine = new GatewayWorkerEngine();
    const state: { listener: ((event: { data: StudyWorkerIn }) => void) | null } = {
      listener: null,
    };
    const messages: StudyWorkerOut[] = [];
    const cleanup = installStudyWorker({
      postMessage: (message) => messages.push(message),
      addEventListener: (_type, next) => { state.listener = next; },
    }, engine);
    if (!state.listener) throw new Error("worker listener was not installed");
    state.listener({ data: {
      kind: "prepare",
      reqId: 9,
      reference: { engine: "fake", scriptId: "fake" },
      instanceId: "prepared-1",
    } });
    await vi.waitFor(() => {
      expect(messages.some((message) => message.kind === "prepared")).toBe(true);
    });
    const prepared = messages.find(
      (message): message is Extract<StudyWorkerOut, { kind: "prepared" }> =>
        message.kind === "prepared",
    );
    expect(prepared?.prepared).toEqual(fakePrepared);
    cleanup();
  });

  it("round-trips through the worker runtime, including a host data request", async () => {
    const engine = new GatewayWorkerEngine();
    const worker = new LocalWorker(engine);
    const runs: StudyRun[] = [];
    const fetchSeries = vi.fn(async () => mixedBars());
    const session = new StudyWorkerSession({
      worker,
      sessionId: "session-runtime",
      generation: 3,
      instanceId: "study-runtime",
      prepared: fakePrepared,
      market: { symbol: "NVDA", timeframe: "1D", symbolInfo: fakeMarket.symbolInfo },
      getBars: mixedBars,
      inputs: {},
      mode: "static",
      dataRevision: () => "data-1",
      fetchSeries,
      onRun: (run) => runs.push(run),
    });
    session.start();
    await vi.waitFor(() => {
      expect(runs).toHaveLength(1);
    }, { timeout: 2_000, interval: 10 });
    expect(engine.fetchCalls).toBe(1);
    expect(fetchSeries).toHaveBeenCalledWith("SPY", "1D", { limit: 2 });
    const first = runs[0]!.output.series[0] as unknown as { points: Array<{ value: number | null }> };
    expect(first.points[0]?.value).toBe(mixedBars().length);
    session.stop();
  });
});
