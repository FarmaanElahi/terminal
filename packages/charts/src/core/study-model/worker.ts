import type { Bar } from "../types.js";
import type {
  BarRange,
  ContextSelect,
  EngineContextSnapshot,
  FetchFootprint,
  FetchLowerTimeframe,
  FetchSeries,
  FootprintBar,
  Inputs,
  LowerTimeframeSeries,
  PreparedScript,
  VisibleBarRange,
} from "../script-engine.js";
import type {
  AlertEvent,
  DataRequestRecord,
  RunCause,
  StudyDiagnostic,
  StudyLimits,
  StudyOutputDraft,
  StudyRun,
  StudyWarning,
  StrategyState,
  StrategyTrade,
} from "./types.js";
import { assembleStudyRun } from "./assemble.js";
import type { StudySessionControl, StudySessionStatus } from "./session.js";
import { inferRunCause } from "./session.js";

export const STUDY_WORKER_PROTOCOL_VERSION = "atlas.study-worker/1";

export interface StudyWorkerLike {
  postMessage(message: StudyWorkerIn): void;
  addEventListener(type: "message", listener: (event: { data: StudyWorkerOut }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: StudyWorkerOut }) => void): void;
  terminate?(): void;
}

export type StudyWorkerIn =
  | {
      kind: "hello";
      protocolVersion: string;
      contractVersion: string;
      engineLanguage: string;
      engineVersion?: string;
      limits?: StudyLimits;
    }
  | {
      kind: "prepare";
      reqId: number;
      reference: { engine: string; scriptId: string; revision?: string };
      instanceId: string;
    }
  | {
      kind: "execute";
      sessionId: string;
      generation: number;
      prepared: PreparedScript;
      instanceId: string;
      runId: string;
      dataRevision: string;
      market: { symbol: string; timeframe: string; symbolInfo?: unknown; chartStyle?: string };
      bars: readonly Bar[];
      inputs: Inputs;
      props?: Inputs;
      visibleRange?: VisibleBarRange;
      mode: "static" | "live";
      historyState?: "backfill" | "complete";
      limits?: StudyLimits;
      canFetchSeries?: boolean;
      canFetchLowerTimeframe?: boolean;
      canFetchFootprint?: boolean;
    }
  | { kind: "update"; sessionId: string; inputs: Inputs; props?: Inputs; dataRevision?: string }
  | { kind: "setVisibleRange"; sessionId: string; range: VisibleBarRange; dataRevision?: string }
  | { kind: "notifyBars"; sessionId: string; reason?: "backfill" | "complete"; bars?: readonly Bar[]; dataRevision?: string }
  | { kind: "getContext"; sessionId: string; reqId: number; select?: ContextSelect }
  | { kind: "dataResult"; sessionId: string; reqId: number; revision?: string; bars?: readonly Bar[]; lowerTimeframe?: LowerTimeframeSeries; footprint?: readonly FootprintBar[]; error?: string }
  | { kind: "stop"; sessionId: string };

export type StudyWorkerOut =
  | {
      kind: "helloAck";
      protocolVersion: string;
      contractVersion: string;
      engineLanguage: string;
      engineVersion?: string;
      tokenSerializable: boolean;
      gateway: { series: boolean; lowerTimeframe: boolean; footprint: boolean };
      error?: string;
    }
  | { kind: "prepared"; reqId: number; prepared?: PreparedScript; error?: string }
  | { kind: "output"; sessionId: string; generation: number; runId: string; dataRevision: string; output: StudyOutputDraft }
  | { kind: "alert"; sessionId: string; runId: string; alert: AlertEvent }
  | { kind: "warning"; sessionId: string; warning: StudyWarning }
  | { kind: "error"; sessionId: string; runId?: string; message: string; code?: string }
  | { kind: "done"; sessionId: string; runId: string }
  | { kind: "reactsToViewport"; sessionId: string; value: boolean }
  | { kind: "contextResult"; sessionId: string; reqId: number; snapshot: EngineContextSnapshot | null }
  | {
      kind: "dataRequest";
      sessionId: string;
      reqId: number;
      kindOf: "series" | "lowerTimeframe" | "footprint";
      symbol: string;
      timeframe: string;
      range: BarRange;
      fields?: readonly string[];
      session?: string;
      adjustments?: "raw" | "split" | "dividend";
      alignment?: string;
      computationTimeframe?: string;
      waitForClose?: boolean;
    };

export interface StudyWorkerSessionOptions {
  worker: StudyWorkerLike;
  sessionId: string;
  generation: number;
  instanceId: string;
  prepared: PreparedScript;
  market: { symbol: string; timeframe: string; symbolInfo?: unknown; chartStyle?: string };
  getBars: () => readonly Bar[];
  inputs: Inputs;
  props?: Inputs;
  visibleRange?: VisibleBarRange;
  mode: "static" | "live";
  historyState?: "backfill" | "complete";
  cause?: RunCause;
  dataRevision: () => string | number;
  getMarket?: () => { symbol: string; timeframe: string };
  definitionVersion?: string;
  sourceHash?: string;
  limits?: StudyLimits;
  runId?: (sequence: number) => string;
  engineVersion?: string;
  runtimeVersion?: string;
  strategy?: () => { strategy?: StrategyState; trades?: readonly StrategyTrade[] } | undefined;
  dataTrace?: () => readonly DataRequestRecord[] | undefined;
  fetchSeries?: FetchSeries;
  fetchLowerTimeframe?: FetchLowerTimeframe;
  fetchFootprint?: FetchFootprint;
  contextTimeoutMs?: number;
  onRun: (run: StudyRun) => void;
  onDiagnostic?: (diagnostic: StudyDiagnostic) => void;
  onError?: (error: Error) => void;
  onDone?: () => void;
  onReactsToViewport?: (value: boolean) => void;
}

interface PendingContext {
  resolve: (snapshot: EngineContextSnapshot | null) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Host-side worker transport for the same study session contract. */
export class StudyWorkerSession implements StudySessionControl {
  private readonly options: StudyWorkerSessionOptions;
  private _status: StudySessionStatus = "idle";
  private stopped = false;
  private started = false;
  private sequence = 0;
  private cause: RunCause;
  private runStartedAt = Date.now();
  private pendingAlerts: AlertEvent[] = [];
  private pendingWarnings: StudyWarning[] = [];
  private pendingDiagnostics: StudyDiagnostic[] = [];
  private readonly alertIds = new Set<string>();
  private readonly workerRunIds = new Set<string>();
  private readonly marketKey: string;
  private lastBars: readonly Bar[];
  private readonly messageListener = (event: { data: StudyWorkerOut }): void => {
    this.onMessage(event.data);
  };
  private readonly contexts = new Map<number, PendingContext>();
  private requestId = 0;
  private lastRun: StudyRun | null = null;

  constructor(options: StudyWorkerSessionOptions) {
    this.options = options;
    this.cause = options.cause ?? "initial";
    this.marketKey = marketKey(options.market);
    this.lastBars = options.getBars();
    this.options.worker.addEventListener("message", this.messageListener);
  }

  get status(): StudySessionStatus {
    return this._status;
  }

  get latestRun(): StudyRun | null {
    return this.lastRun;
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    this._status = "running";
    this.lastBars = this.options.getBars();
    this.beginRun(this.cause);
    this.post({
      kind: "hello",
      protocolVersion: STUDY_WORKER_PROTOCOL_VERSION,
      contractVersion: "atlas.study-output/1",
      engineLanguage: this.options.prepared.language,
      ...(this.options.engineVersion !== undefined
        ? { engineVersion: this.options.engineVersion }
        : {}),
      ...(this.options.limits ? { limits: this.options.limits } : {}),
    });
    this.post({
      kind: "execute",
      sessionId: this.options.sessionId,
      generation: this.options.generation,
      prepared: this.options.prepared,
      instanceId: this.options.instanceId,
      runId: this.runIdFor(this.sequence),
      dataRevision: String(this.options.dataRevision()),
      market: this.options.market,
      bars: this.options.getBars(),
      inputs: this.options.inputs,
      ...(this.options.props ? { props: this.options.props } : {}),
      ...(this.options.visibleRange ? { visibleRange: this.options.visibleRange } : {}),
      mode: this.options.mode,
      ...(this.options.historyState ? { historyState: this.options.historyState } : {}),
      ...(this.options.limits ? { limits: this.options.limits } : {}),
      canFetchSeries: this.options.fetchSeries !== undefined,
      canFetchLowerTimeframe: this.options.fetchLowerTimeframe !== undefined,
      canFetchFootprint: this.options.fetchFootprint !== undefined,
    });
  }

  update(inputs: Inputs, props?: Inputs, cause: RunCause = "inputs"): void {
    if (this.stopped || !this.started) return;
    this.beginRun(cause);
    this.post({
      kind: "update",
      sessionId: this.options.sessionId,
      inputs,
      ...(props ? { props } : {}),
      dataRevision: String(this.options.dataRevision()),
    });
  }

  setVisibleRange(range: VisibleBarRange): void {
    if (this.stopped || !this.started) return;
    this.beginRun("viewport");
    this.post({
      kind: "setVisibleRange",
      sessionId: this.options.sessionId,
      range,
      dataRevision: String(this.options.dataRevision()),
    });
  }

  notifyBars(reason?: "backfill" | "complete", cause?: RunCause): void {
    if (this.stopped || !this.started) return;
    const bars = this.options.getBars();
    this.beginRun(
      reason === "backfill" || reason === "complete"
        ? "backfill"
        : cause ?? inferRunCause(this.lastBars, bars),
    );
    this.lastBars = bars;
    this.post({
      kind: "notifyBars",
      sessionId: this.options.sessionId,
      ...(reason ? { reason } : {}),
      bars,
      dataRevision: String(this.options.dataRevision()),
    });
  }

  async getContext(select?: ContextSelect): Promise<EngineContextSnapshot | null> {
    if (this.stopped || !this.started) return null;
    const reqId = ++this.requestId;
    return new Promise<EngineContextSnapshot | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.contexts.delete(reqId);
        reject(new Error("Study worker context request timed out"));
      }, Math.max(1, this.options.contextTimeoutMs ?? 5_000));
      this.contexts.set(reqId, { resolve, reject, timer });
      try {
        this.post({
          kind: "getContext",
          sessionId: this.options.sessionId,
          reqId,
          ...(select ? { select } : {}),
        });
      } catch (error) {
        clearTimeout(timer);
        this.contexts.delete(reqId);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this._status = "stopped";
    for (const pending of this.contexts.values()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.contexts.clear();
    this.options.worker.removeEventListener?.("message", this.messageListener);
    try {
      this.post({ kind: "stop", sessionId: this.options.sessionId });
    } catch {
      // A terminated worker is already stopped.
    }
  }

  private beginRun(cause: RunCause): void {
    this.cause = cause;
    this.runStartedAt = Date.now();
  }

  private onMessage(message: StudyWorkerOut): void {
    if (message.kind === "helloAck") {
      if (
        message.error !== undefined
        || message.protocolVersion !== STUDY_WORKER_PROTOCOL_VERSION
        || message.tokenSerializable !== true
      ) {
        this._status = "error";
        const text = message.error
          ?? (message.tokenSerializable !== true
            ? "Worker prepared token is not serializable"
            : `Unsupported worker protocol version: ${message.protocolVersion}`);
        const diagnostic: StudyDiagnostic = {
          scope: "worker",
          severity: "error",
          code: "protocol-mismatch",
          message: text,
        };
        this.pendingDiagnostics.push(diagnostic);
        this.options.onDiagnostic?.(diagnostic);
        this.options.onError?.(new Error(text));
      }
      return;
    }
    if (this.stopped) {
      if (message.kind === "output" && message.sessionId === this.options.sessionId) {
        this.options.onDiagnostic?.({
          scope: "worker",
          severity: "warning",
          code: "stale-session",
          message: "Ignored worker output from a stopped session",
        });
      }
      return;
    }
    if (message.kind === "output") {
      this.publish(message);
      return;
    }
    if (message.kind === "alert") {
      if (message.sessionId !== this.options.sessionId || this.alertIds.has(message.alert.id)) return;
      this.alertIds.add(message.alert.id);
      this.pendingAlerts.push(message.alert);
      return;
    }
    if (message.kind === "warning") {
      if (message.sessionId === this.options.sessionId) this.pendingWarnings.push(message.warning);
      return;
    }
    if (message.kind === "error") {
      if (message.sessionId !== this.options.sessionId) return;
      const error = new Error(message.message);
      this._status = "error";
      const diagnostic: StudyDiagnostic = {
        scope: "worker",
        severity: "error",
        code: message.code ?? "worker-error",
        message: message.message,
      };
      this.pendingDiagnostics.push(diagnostic);
      this.options.onDiagnostic?.(diagnostic);
      this.options.onError?.(error);
      return;
    }
    if (message.kind === "done") {
      if (message.sessionId !== this.options.sessionId) return;
      this._status = "idle";
      this.options.onDone?.();
      return;
    }
    if (message.kind === "reactsToViewport") {
      if (message.sessionId === this.options.sessionId) {
        this.options.onReactsToViewport?.(message.value);
      }
      return;
    }
    if (message.kind === "contextResult") {
      if (message.sessionId !== this.options.sessionId) return;
      const pending = this.contexts.get(message.reqId);
      if (!pending) return;
      this.contexts.delete(message.reqId);
      clearTimeout(pending.timer);
      pending.resolve(message.snapshot === null ? null : cloneSnapshot(message.snapshot, this.options.onDiagnostic));
      return;
    }
    if (message.kind === "dataRequest" && message.sessionId === this.options.sessionId) {
      this.resolveDataRequest(message);
    }
  }

  private publish(message: Extract<StudyWorkerOut, { kind: "output" }>): void {
    if (message.sessionId !== this.options.sessionId) return;
    if (
      message.generation !== this.options.generation
    ) {
      this.options.onDiagnostic?.({
        scope: "worker",
        severity: "warning",
        code: "stale-generation",
        message: "Ignored worker output from a stale generation",
      });
      return;
    }
    if (
      this.options.getMarket !== undefined
      && marketKey(this.options.getMarket()) !== this.marketKey
    ) {
      this.options.onDiagnostic?.({
        scope: "worker",
        severity: "warning",
        code: "stale-market",
        message: "Ignored worker output from a replaced market session",
      });
      return;
    }
    const dataRevision = String(this.options.dataRevision());
    if (message.dataRevision !== dataRevision) {
      this.options.onDiagnostic?.({
        scope: "worker",
        severity: "warning",
        code: "stale-data-revision",
        message: "Ignored worker output from an older data revision",
      });
      return;
    }
    if (!message.runId || this.workerRunIds.has(message.runId)) {
      this.options.onDiagnostic?.({
        scope: "worker",
        severity: "warning",
        code: "stale-run",
        message: "Ignored worker output with a missing or duplicate run id",
      });
      return;
    }
    this.workerRunIds.add(message.runId);

    const bars = this.options.getBars();
    const sequence = this.sequence;
    const runId = this.runIdFor(sequence);
    const strategy = this.options.strategy?.();
    const assembled = assembleStudyRun(message.output, {
      instanceId: this.options.instanceId,
      runId,
      sequence,
      cause: this.cause,
      mode: this.options.mode,
      dataRevision,
      barTimes: bars.map((bar) => bar.t),
      ...(this.options.definitionVersion !== undefined
        ? { definitionVersion: this.options.definitionVersion }
        : {}),
      ...(this.options.sourceHash !== undefined ? { sourceHash: this.options.sourceHash } : {}),
      ...(this.options.limits ? { limits: this.options.limits } : {}),
      startedAt: this.runStartedAt,
      durationMs: Date.now() - this.runStartedAt,
      alerts: this.pendingAlerts,
      warnings: this.pendingWarnings,
      diagnostics: this.pendingDiagnostics,
      ...(strategy?.strategy !== undefined ? { strategy: strategy.strategy } : {}),
      ...(strategy?.trades !== undefined ? { roundedTrades: strategy.trades } : {}),
      ...(this.options.dataTrace ? { dataTrace: this.options.dataTrace() ?? [] } : {}),
      engine: {
        language: this.options.prepared.language,
        ...(this.options.engineVersion !== undefined
          ? { engineVersion: this.options.engineVersion }
          : {}),
        ...(this.options.runtimeVersion !== undefined
          ? { runtimeVersion: this.options.runtimeVersion }
          : {}),
        computeMs: Date.now() - this.runStartedAt,
      },
    });

    if (assembled.run === null) {
      for (const diagnostic of assembled.diagnostics) this.options.onDiagnostic?.(diagnostic);
      this.pendingAlerts = [];
      this.pendingWarnings = [];
      this.pendingDiagnostics = [];
      return;
    }

    this.sequence += 1;
    this.lastRun = assembled.run;
    this.pendingAlerts = [];
    this.pendingWarnings = [];
    this.pendingDiagnostics = [];
    this._status = this.options.mode === "live" ? "running" : "idle";
    this.options.onRun(assembled.run);
  }

  private resolveDataRequest(message: Extract<StudyWorkerOut, { kind: "dataRequest" }>): void {
    const finish = (result: Partial<Extract<StudyWorkerIn, { kind: "dataResult" }>>): void => {
      if (this.stopped) return;
      try {
        this.post({
          kind: "dataResult",
          sessionId: this.options.sessionId,
          reqId: message.reqId,
          ...result,
        });
      } catch {
        // The worker is gone; there is no response path.
      }
    };
    try {
      if (message.kindOf === "series") {
        if (!this.options.fetchSeries) {
          finish({ error: "No series gateway" });
          return;
        }
        void this.options.fetchSeries(
          message.symbol,
          message.timeframe as never,
          message.range,
        ).then(
          (bars) => finish({ bars }),
          (error: unknown) => finish({ error: error instanceof Error ? error.message : String(error) }),
        );
        return;
      }
      if (message.kindOf === "lowerTimeframe") {
        if (!this.options.fetchLowerTimeframe) {
          finish({ error: "No lower-timeframe gateway" });
          return;
        }
        void this.options.fetchLowerTimeframe(
          message.symbol,
          message.timeframe,
          message.range,
        ).then(
          (lowerTimeframe) => finish({ lowerTimeframe }),
          (error: unknown) => finish({ error: error instanceof Error ? error.message : String(error) }),
        );
        return;
      }
      if (!this.options.fetchFootprint) {
        finish({ error: "No footprint gateway" });
        return;
      }
      void this.options.fetchFootprint(
        message.symbol,
        message.timeframe,
        message.range,
      ).then(
        (footprint) => finish({ footprint }),
        (error: unknown) => finish({ error: error instanceof Error ? error.message : String(error) }),
      );
    } catch (error) {
      finish({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  private post(message: StudyWorkerIn): void {
    this.options.worker.postMessage(message);
  }

  private runIdFor(sequence: number): string {
    return this.options.runId?.(sequence) ?? `${this.options.instanceId}:${sequence}`;
  }
}

function marketKey(market: { symbol: string; timeframe: string }): string {
  return `${market.symbol}|${market.timeframe}`;
}

function cloneSnapshot(
  snapshot: EngineContextSnapshot,
  onDiagnostic?: (diagnostic: StudyDiagnostic) => void,
): EngineContextSnapshot | null {
  try {
    return structuredClone(snapshot);
  } catch {
    onDiagnostic?.({
      scope: "worker",
      severity: "error",
      code: "non-serializable",
      message: "Worker context snapshot is not structured-cloneable",
    });
    return null;
  }
}
