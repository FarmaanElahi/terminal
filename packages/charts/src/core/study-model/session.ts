import type { Bar } from "../types.js";
import type {
  ContextSelect,
  EngineAlert,
  EngineContextSnapshot,
  EngineWarning,
  ExecutionHandlers,
  ExecutionMarket,
  ExecutionMode,
  ExecutionSession,
  ExecutionRequest,
  FetchFootprint,
  FetchLowerTimeframe,
  FetchSeries,
  Inputs,
  PreparedScript,
  ScriptingEngine,
  VisibleBarRange,
} from "../script-engine.js";
import type {
  AlertEvent,
  DataRequestRecord,
  EngineRunInfo,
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

export type StudySessionStatus = "idle" | "running" | "stopped" | "error";

export interface StudySessionHostOptions {
  engine: ScriptingEngine;
  prepared: PreparedScript;
  instanceId: string;
  getBars: () => readonly Bar[];
  getMarket: () => ExecutionMarket;
  getVisibleRange?: () => VisibleBarRange | undefined;
  fetchSeries?: FetchSeries;
  fetchLowerTimeframe?: FetchLowerTimeframe;
  fetchFootprint?: FetchFootprint;
  dataRevision: () => string | number;
  inputs?: Inputs;
  props?: Inputs;
  mode?: ExecutionMode;
  historyState?: "backfill" | "complete";
  cause?: RunCause;
  definitionVersion?: string;
  sourceHash?: string;
  limits?: StudyLimits;
  engineVersion?: string;
  runtimeVersion?: string;
  runId?: (sequence: number) => string;
  strategy?: () => { strategy?: StrategyState; trades?: readonly StrategyTrade[] } | undefined;
  dataTrace?: () => readonly DataRequestRecord[] | undefined;
  onRun: (run: StudyRun) => void;
  onDiagnostic?: (diagnostic: StudyDiagnostic) => void;
  onError?: (error: Error) => void;
  onDone?: () => void;
}

/** Shared control surface for in-process and worker-backed sessions. */
export interface StudySessionControl {
  readonly status: StudySessionStatus;
  start(): void;
  stop(): void;
  update(inputs: Inputs, props?: Inputs, cause?: RunCause): void;
  setVisibleRange(range: VisibleBarRange): void;
  notifyBars(reason?: "backfill" | "complete", cause?: RunCause): void;
  getContext(select?: ContextSelect): Promise<EngineContextSnapshot | null>;
}

/**
 * Host driver for one engine instance. It owns run identity, staleness,
 * alerts/warnings, validation, and conversion to `StudyRun`; the engine owns
 * execution and state.
 */
export class StudySessionHost implements StudySessionControl {
  private readonly options: StudySessionHostOptions;
  private readonly marketKey: string;
  private _status: StudySessionStatus = "idle";
  private session: ExecutionSession | null = null;
  private stopped = false;
  private started = false;
  private sequence = 0;
  private cause: RunCause;
  private runStartedAt = Date.now();
  private runDataRevision: string;
  private pendingAlerts: AlertEvent[] = [];
  private pendingWarnings: StudyWarning[] = [];
  private pendingDiagnostics: StudyDiagnostic[] = [];
  private readonly alertIds = new Set<string>();
  private lastBars: readonly Bar[];
  private lastRun: StudyRun | null = null;

  constructor(options: StudySessionHostOptions) {
    this.options = options;
    this.cause = options.cause ?? "initial";
    this.marketKey = marketKey(options.getMarket());
    this.runDataRevision = String(options.dataRevision());
    this.lastBars = options.getBars();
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
    this.beginRun(this.cause);
    const bars = this.options.getBars();
    this.lastBars = bars;
    const handlers: ExecutionHandlers = {
      onOutput: (output) => this.publish(output),
      onAlert: (alert) => this.recordAlert(alert),
      onWarning: (warning) => this.recordWarning(warning),
      onError: (error) => this.recordError(error),
      onDone: () => {
        if (this.stopped) return;
        this._status = "idle";
        this.options.onDone?.();
      },
    };
    const request: ExecutionRequest = {
      prepared: this.options.prepared,
      market: this.options.getMarket(),
      bars,
      getBars: this.options.getBars,
      ...(this.options.fetchSeries ? { fetchSeries: this.options.fetchSeries } : {}),
      ...(this.options.fetchLowerTimeframe
        ? { fetchLowerTimeframe: this.options.fetchLowerTimeframe }
        : {}),
      ...(this.options.fetchFootprint ? { fetchFootprint: this.options.fetchFootprint } : {}),
      inputs: this.options.inputs ?? {},
      ...(this.options.props ? { props: this.options.props } : {}),
      ...(this.options.getVisibleRange?.()
        ? { visibleRange: this.options.getVisibleRange() }
        : {}),
      mode: this.options.mode ?? "static",
      ...(this.options.historyState ? { historyState: this.options.historyState } : {}),
    };
    try {
      this.session = this.options.engine.execute(request, handlers);
    } catch (error) {
      this.recordError(error instanceof Error ? error : new Error(String(error)));
      this._status = "error";
    }
  }

  update(inputs: Inputs, props?: Inputs, cause: RunCause = "inputs"): void {
    if (this.stopped || !this.session) return;
    this.beginRun(cause);
    this.session.update(inputs, props);
  }

  setVisibleRange(range: VisibleBarRange): void {
    if (this.stopped || !this.session) return;
    this.beginRun("viewport");
    this.session.setVisibleRange(range);
  }

  notifyBars(reason?: "backfill" | "complete", cause?: RunCause): void {
    if (this.stopped || !this.session) return;
    const bars = this.options.getBars();
    const inferred = reason === "complete" || reason === "backfill"
      ? "backfill" as const
      : cause ?? inferRunCause(this.lastBars, bars);
    this.beginRun(inferred);
    this.lastBars = bars;
    this.session.notifyBars(reason);
  }

  async getContext(select?: ContextSelect): Promise<EngineContextSnapshot | null> {
    if (this.stopped || !this.session?.getContext) return null;
    const snapshot = await this.session.getContext(select);
    if (snapshot === null || this.stopped) return null;
    try {
      return structuredClone(snapshot);
    } catch {
      this.diagnostic({
        scope: "study",
        severity: "error",
        code: "non-serializable",
        message: "Engine context snapshot is not structured-cloneable",
      });
      return null;
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this._status = "stopped";
    this.session?.stop();
    this.session = null;
  }

  private beginRun(cause: RunCause): void {
    this.cause = cause;
    this.runStartedAt = Date.now();
    this.runDataRevision = String(this.options.dataRevision());
  }

  private publish(draft: StudyOutputDraft): void {
    if (this.stopped) {
      this.diagnostic({
        scope: "study",
        severity: "warning",
        code: "stale-session",
        message: "Ignored output from a stopped study session",
      });
      return;
    }
    if (marketKey(this.options.getMarket()) !== this.marketKey) {
      this.reject("stale-market", "Ignored output from a replaced market session");
      return;
    }
    const currentRevision = String(this.options.dataRevision());
    if (currentRevision !== this.runDataRevision) {
      this.reject("stale-data-revision", "Ignored output produced for an older data revision");
      return;
    }

    const bars = this.options.getBars();
    const sequence = this.sequence;
    const runId = this.options.runId?.(sequence) ?? `${this.options.instanceId}:${sequence}`;
    const strategy = this.options.strategy?.();
    const assembled = assembleStudyRun(draft, {
      instanceId: this.options.instanceId,
      runId,
      sequence,
      cause: this.cause,
      mode: this.options.mode ?? "static",
      dataRevision: currentRevision,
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
      for (const diagnostic of assembled.diagnostics) this.diagnostic(diagnostic);
      this.clearPending();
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

  private recordAlert(alert: EngineAlert): void {
    if (this.stopped || this.alertIds.has(alert.id)) return;
    this.alertIds.add(alert.id);
    this.pendingAlerts.push({
      id: alert.id,
      ...(alert.title !== undefined ? { title: alert.title } : {}),
      message: alert.message,
      time: alert.time,
      barIndex: alert.barIndex,
      cause: "live",
    });
  }

  private recordWarning(warning: EngineWarning): void {
    if (this.stopped) return;
    const time = this.options.getBars()[warning.bar]?.t;
    this.pendingWarnings.push({
      ...(warning.method !== undefined ? { method: warning.method } : {}),
      message: warning.message,
      barIndex: warning.bar,
      ...(time !== undefined ? { time } : {}),
    });
  }

  private recordError(error: Error): void {
    this._status = this.stopped ? "stopped" : "error";
    const diagnostic: StudyDiagnostic = {
      scope: "study",
      severity: "error",
      code: "engine-error",
      message: error.message,
    };
    this.pendingDiagnostics.push(diagnostic);
    this.options.onDiagnostic?.(diagnostic);
    this.options.onError?.(error);
  }

  private reject(code: string, message: string): void {
    this.diagnostic({ scope: "study", severity: "warning", code, message });
    this.clearPending();
  }

  private diagnostic(diagnostic: StudyDiagnostic): void {
    this.options.onDiagnostic?.(diagnostic);
  }

  private clearPending(): void {
    this.pendingAlerts = [];
    this.pendingWarnings = [];
    this.pendingDiagnostics = [];
  }
}

function marketKey(market: ExecutionMarket): string {
  return `${market.symbol}|${String(market.timeframe)}`;
}

export function inferRunCause(previous: readonly Bar[], current: readonly Bar[]): RunCause {
  if (previous.length === 0 || current.length === 0) return "initial";
  if (current[0]!.t < previous[0]!.t) return "backfill";
  if (current.length > previous.length) return "append";
  if (current.length < previous.length) return "correction";
  const previousLast = previous[previous.length - 1]!;
  const currentLast = current[current.length - 1]!;
  if (currentLast.t !== previousLast.t) return "correction";
  return "tick";
}
