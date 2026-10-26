import { describe, expect, it, vi } from "vitest";

import type {
  ContextSelect,
  EngineContextSnapshot,
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  PreparedScript,
  ScriptingEngine,
} from "../../src/core/script-engine.js";
import {
  StudySessionHost,
  buildStudyRenderScene,
} from "../../src/core/study-model/index.js";
import type { StudyDiagnostic, StudyOutputDraft, StudyRun } from "../../src/core/study-model/index.js";
import type { Bar } from "../../src/core/types.js";
import {
  fakeMarket,
  fakePrepared,
  mixedBars,
  mixedDraftFixture,
} from "../helpers/study-model-session-fixture.js";

class FakeSessionEngine implements ScriptingEngine {
  readonly language = "fake";
  readonly capabilities = { streaming: true, visibleRange: true, inputs: true, props: true };
  autoEmit = true;
  doneOnEmit = true;
  emitOnNotify = true;
  throwOnExecute = false;
  output: StudyOutputDraft = mixedDraftFixture();
  handlers: ExecutionHandlers | null = null;
  request: ExecutionRequest | null = null;
  readonly context: EngineContextSnapshot = {
    language: "fake",
    phase: "idle",
    barIndex: 0,
    meta: fakePrepared.meta,
    plots: {},
    variables: { value: 1 },
    warnings: [],
  };

  async prepare(): Promise<PreparedScript> {
    return fakePrepared;
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    this.request = request;
    this.handlers = handlers;
    if (this.throwOnExecute) throw new Error("parse failed");
    if (request.historyState !== "backfill" && this.autoEmit) this.emit();
    return {
      stop: vi.fn(),
      update: vi.fn(),
      setVisibleRange: vi.fn(),
      notifyBars: (reason?: "backfill" | "complete") => {
        if (this.emitOnNotify && (reason === "complete" || reason === undefined)) this.emit();
      },
      getContext: async (_select?: ContextSelect) => this.context,
    };
  }

  emit(): void {
    const handlers = this.handlers;
    if (!handlers) return;
    const bars = mixedBars();
    handlers.onAlert?.({
      id: "alert-1",
      message: "condition met",
      title: "Alert",
      time: bars[1]!.t,
      barIndex: 1,
    });
    handlers.onWarning?.({ message: "warning", bar: 0, method: "test" });
    handlers.onOutput?.(structuredClone(this.output));
    if (this.autoEmit && this.doneOnEmit) handlers.onDone?.();
  }
}

function session(
  engine: FakeSessionEngine,
  overrides: Partial<ConstructorParameters<typeof StudySessionHost>[0]> = {},
): {
  host: StudySessionHost;
  runs: StudyRun[];
  diagnostics: StudyDiagnostic[];
  done: ReturnType<typeof vi.fn>;
  bars: Bar[];
} {
  const runs: StudyRun[] = [];
  const diagnostics: StudyDiagnostic[] = [];
  const done = vi.fn();
  const bars = mixedBars();
  const host = new StudySessionHost({
    engine,
    prepared: fakePrepared,
    instanceId: "study-session-1",
    getBars: () => bars,
    getMarket: () => fakeMarket,
    dataRevision: () => "data-1",
    dataTrace: () => [{
      id: "data-1",
      kind: "series",
      symbol: "SPY",
      timeframe: "1D",
      mode: "lazy",
      status: "ready",
      barCount: 4,
    }],
    strategy: () => ({
      strategy: {
        position: 1,
        avgPrice: 100,
        equity: 1_000,
        openPnl: 2,
        netPnl: 2,
        grossProfit: 2,
        grossLoss: 0,
        wins: 1,
        losses: 0,
        even: 0,
        maxDrawdown: 0,
        maxRunup: 2,
        initialCapital: 1_000,
      },
      trades: [],
    }),
    onRun: (run) => runs.push(run),
    onDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    onDone: done,
    ...overrides,
  });
  return { host, runs, diagnostics, done, bars };
}

describe("study session host", () => {
  it("assembles a validated run, sidecars, and a renderable output", () => {
    const engine = new FakeSessionEngine();
    const { host, runs, diagnostics, done } = session(engine);
    host.start();

    expect(done).toHaveBeenCalledTimes(1);
    expect(runs).toHaveLength(1);
    expect(diagnostics).toHaveLength(0);
    const run = runs[0]!;
    expect(run.instanceId).toBe("study-session-1");
    expect(run.sequence).toBe(0);
    expect(run.cause).toBe("initial");
    expect(run.mode).toBe("static");
    expect(run.dataRevision).toBe("data-1");
    expect(run.output.revision).toEqual({
      runId: "study-session-1:0",
      sequence: 0,
      dataRevision: "data-1",
    });
    expect(run.output.barSpace.startIndex).toBe(0);
    expect(run.output.barSpace.endIndex).toBe(3);
    expect(run.output.barSpace.chartBarCount).toBe(4);
    expect(run.alerts).toHaveLength(1);
    expect(run.alerts[0]).toMatchObject({ id: "alert-1", barIndex: 1, cause: "live" });
    expect(run.warnings[0]).toMatchObject({ message: "warning", barIndex: 0 });
    expect(run.dataTrace?.[0]?.id).toBe("data-1");
    expect(run.strategy?.equity).toBe(1_000);
    expect(run.engine?.language).toBe("fake");
    expect(run.durationMs).toBeGreaterThanOrEqual(0);

    const scene = buildStudyRenderScene(run.output, {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    });
    expect(scene.layers.length).toBeGreaterThan(10);
  });

  it("defers a backfill session until complete and labels the run backfill", () => {
    const engine = new FakeSessionEngine();
    engine.autoEmit = false;
    const { host, runs } = session(engine, { historyState: "backfill" });
    host.start();
    expect(runs).toHaveLength(0);
    host.notifyBars("complete");
    expect(runs).toHaveLength(1);
    expect(runs[0]?.cause).toBe("backfill");
    expect(runs[0]?.output.barSpace.completeness).toBe("complete");
  });

  it("ignores output after stop and labels tick runs", () => {
    const engine = new FakeSessionEngine();
    engine.autoEmit = false;
    const { host, runs, diagnostics } = session(engine);
    host.start();
    engine.emit();
    expect(runs).toHaveLength(1);
    const point = (engine.output.series[0] as unknown as { points: Array<{ value: number | null }> }).points[0];
    if (point) point.value = 999;
    host.notifyBars();
    expect(runs).toHaveLength(2);
    expect(runs[1]?.cause).toBe("tick");
    expect((runs[1]?.output.series[0] as unknown as { points: Array<{ value: number | null }> }).points[0]?.value).toBe(999);

    host.stop();
    engine.emit();
    expect(runs).toHaveLength(2);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-session")).toBe(true);
    expect(host.status).toBe("stopped");
  });

  it("rejects output produced for an older data revision", () => {
    const engine = new FakeSessionEngine();
    engine.autoEmit = false;
    let revision = "data-1";
    const { host, runs, diagnostics } = session(engine, { dataRevision: () => revision });
    host.start();
    revision = "data-2";
    engine.emit();
    expect(runs).toHaveLength(0);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "stale-data-revision")).toBe(true);
  });

  it("rejects invalid drafts instead of publishing them", () => {
    const engine = new FakeSessionEngine();
    engine.autoEmit = false;
    const first = engine.output.series[0] as unknown as { points: Array<{ time: number }> };
    const second = engine.output.series[1] as unknown as { points: Array<{ time: number }> };
    if (first.points[1] && second.points[0]) {
      first.points[1].time = second.points[0].time;
    }
    const { host, runs, diagnostics } = session(engine);
    host.start();
    engine.emit();
    expect(runs).toHaveLength(0);
    expect(diagnostics.some((diagnostic) => diagnostic.code === "duplicate-time")).toBe(true);
  });

  it("keeps live sessions running across repeated emissions", () => {
    const engine = new FakeSessionEngine();
    engine.doneOnEmit = false;
    const { host, runs } = session(engine, { mode: "live" });
    host.start();
    expect(runs).toHaveLength(1);
    expect(host.status).toBe("running");
    engine.emit();
    expect(runs).toHaveLength(2);
    expect(host.status).toBe("running");
    host.stop();
    expect(host.status).toBe("stopped");
  });

  it("re-runs a non-streaming engine on a live bar and reports engine errors", () => {
    const engine = new FakeSessionEngine();
    engine.capabilities.streaming = false;
    engine.autoEmit = false;
    const { host, runs, diagnostics } = session(engine, { mode: "live" });
    host.start();
    expect(runs).toHaveLength(0);
    host.notifyBars();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.cause).toBe("tick");
    host.stop();

    const failing = new FakeSessionEngine();
    failing.throwOnExecute = true;
    const failed = session(failing);
    failed.host.start();
    expect(failed.runs).toHaveLength(0);
    expect(failed.diagnostics.some((diagnostic) => diagnostic.code === "engine-error")).toBe(true);
    expect(failed.host.status).toBe("error");
  });

  it("returns context snapshots as isolated copies", async () => {
    const engine = new FakeSessionEngine();
    const { host } = session(engine);
    host.start();
    const first = await host.getContext(["variables"]);
    expect(first).not.toBeNull();
    first!.variables.value = 99;
    const second = await host.getContext(["variables"]);
    expect(second?.variables.value).toBe(1);
    host.stop();
    await expect(host.getContext()).resolves.toBeNull();
  });
});
