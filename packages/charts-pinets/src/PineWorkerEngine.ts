import type {
  BarRange,
  EngineCapabilities,
  EngineContextSnapshot,
  EngineAlert,
  EngineWarning,
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  Inputs,
  PreparedScript,
  ContextSelect,
  ScriptReference,
  ScriptingEngine,
  VisibleBarRange,
} from "@terminal/charts/core";
import type { PineSourceResolver } from "./PineEngine.js";
import type { FootprintSource } from "./footprints.js";
import type { PineLibraryImport, PineLibraryResolver } from "./pine/libraries.js";
import type { PineWorkerIn, PineWorkerLike, PineWorkerOut } from "./worker/protocol.js";

export interface PineWorkerEngineOptions {
  sourceResolver: PineSourceResolver;
  /** Host-owned factory (recommended for custom builds, CSP, or tests). */
  createWorker?: () => PineWorkerLike;
  /** Convenience for a prebuilt browser worker module. */
  workerUrl?: string | URL;
  /** Optional host source resolver for Pine library imports. */
  importResolver?: PineLibraryResolver;
  /** Optional host order-flow source forwarded to worker sessions. */
  footprints?: FootprintSource;
  /** Live provider poll interval forwarded to the worker. Defaults to 1000 ms. */
  streamIntervalMs?: number;
}

interface SessionEntry {
  handlers: ExecutionHandlers;
  request: ExecutionRequest;
  mode: "static" | "live";
  lastSentTime: number;
  stopped: boolean;
}

export class PineWorkerEngine implements ScriptingEngine {
  readonly language = "pine";
  readonly capabilities: EngineCapabilities = {
    streaming: true,
    visibleRange: true,
    inputs: true,
    props: true,
  };

  private readonly worker: PineWorkerLike;
  private readonly prepares = new Map<number, { resolve: (p: PreparedScript) => void; reject: (error: Error) => void }>();
  private readonly sessions = new Map<number, SessionEntry>();
  private readonly contexts = new Map<number, { resolve: (snapshot: EngineContextSnapshot | null) => void; reject: (error: Error) => void }>();
  private readonly imports = new Map<number, { resolve: (source: string | null) => void; reject: (error: Error) => void }>();
  private requestId = 0;
  private sessionId = 0;

  constructor(private readonly options: PineWorkerEngineOptions) {
    const worker = options.createWorker
      ? options.createWorker()
      : options.workerUrl && typeof Worker !== "undefined"
        ? new Worker(options.workerUrl, { type: "module" }) as unknown as PineWorkerLike
        : null;
    if (!worker) {
      throw new Error("PineWorkerEngine requires createWorker() or workerUrl.");
    }
    this.worker = worker;
    this.worker.addEventListener("message", (event) => this.onMessage(event.data));
  }

  dispose(): void {
    for (const entry of this.sessions.values()) entry.handlers.onError?.(new Error("Pine worker disposed."));
    this.sessions.clear();
    this.contexts.clear();
    this.prepares.clear();
    this.imports.clear();
    this.worker.terminate?.();
  }

  async prepare(reference: ScriptReference, instanceId: string): Promise<PreparedScript> {
    const source = await this.options.sourceResolver(reference);
    const requestId = ++this.requestId;
    return new Promise<PreparedScript>((resolve, reject) => {
      this.prepares.set(requestId, { resolve, reject });
      this.post({
        kind: "prepare",
        requestId,
        source: source.source,
        ...(source.libraries ? { libraries: source.libraries } : {}),
        reference: { ...reference, ...(source.revision !== undefined ? { revision: source.revision } : {}) },
        instanceId,
        ...(this.options.importResolver ? { importResolver: true as const } : {}),
      });
    });
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    const sessionId = ++this.sessionId;
    const mode = request.mode === "live" ? "live" : "static";
    const bars = request.getBars?.() ?? request.bars;
    const entry: SessionEntry = {
      handlers,
      request,
      mode,
      lastSentTime: bars[bars.length - 1]?.t ?? 0,
      stopped: false,
    };
    this.sessions.set(sessionId, entry);
    this.post({
      kind: "execute",
      sessionId,
      prepared: request.prepared,
      bars,
      market: {
        symbol: request.market.symbol,
        timeframe: String(request.market.timeframe),
        ...(request.market.symbolInfo ? { symbolInfo: request.market.symbolInfo } : {}),
        ...(request.market.chartStyle ? { chartStyle: request.market.chartStyle } : {}),
      },
      inputs: { ...(request.inputs ?? {}) },
      ...(request.props ? { props: request.props } : {}),
      ...(request.visibleRange ? { visibleRange: request.visibleRange } : {}),
      mode: request.mode,
      ...(request.historyState ? { historyState: request.historyState } : {}),
      ...(this.options.streamIntervalMs != null ? { streamIntervalMs: this.options.streamIntervalMs } : {}),
      canFetch: !!request.fetchSeries,
      canFetchFootprints: !!this.options.footprints,
      canFetchLowerTimeframe: !!request.fetchLowerTimeframe,
      canFetchHostFootprint: !!request.fetchFootprint,
    });
    return {
      getContext: async (select?: ContextSelect): Promise<EngineContextSnapshot | null> => {
        if (entry.stopped) return null;
        const requestId = ++this.requestId;
        return new Promise<EngineContextSnapshot | null>((resolve, reject) => {
          this.contexts.set(requestId, { resolve, reject });
          this.post({ kind: "context", sessionId, requestId, ...(select ? { select } : {}) });
        });
      },
      stop: () => {
        entry.stopped = true;
        this.sessions.delete(sessionId);
        this.post({ kind: "stop", sessionId });
      },
      update: (inputs, props) => {
        if (entry.stopped) return;
        this.post({ kind: "update", sessionId, inputs, ...(props ? { props } : {}) });
      },
      setVisibleRange: (range) => {
        if (entry.stopped) return;
        this.post({ kind: "setVisibleRange", sessionId, range });
      },
      notifyBars: (reason) => {
        if (entry.stopped) return;
        if (entry.mode === "live") {
          const bars = entry.request.getBars?.() ?? entry.request.bars;
          if (reason === "backfill") return;
          if (reason === "complete") {
            this.post({ kind: "bars", sessionId, bars, restart: true });
            entry.lastSentTime = bars[bars.length - 1]?.t ?? 0;
            return;
          }
          const tail = bars.filter((bar) => bar.t >= entry.lastSentTime);
          if (tail.length === 0) return;
          this.post({ kind: "bars", sessionId, bars: tail });
          entry.lastSentTime = tail[tail.length - 1]!.t;
          return;
        }
        this.post({
          kind: "notifyBars",
          sessionId,
          bars: entry.request.getBars?.() ?? entry.request.bars,
          ...(reason ? { reason } : {}),
        });
      },
    };
  }

  private post(message: PineWorkerIn): void {
    this.worker.postMessage(message);
  }

  private onMessage(message: PineWorkerOut): void {
    if (message.kind === "prepared") {
      const pending = this.prepares.get(message.requestId);
      if (!pending) return;
      this.prepares.delete(message.requestId);
      if (message.prepared) pending.resolve(message.prepared);
      else pending.reject(new Error(message.error ?? "Pine worker prepare failed."));
      return;
    }
    if (message.kind === "contextResult") {
      const pending = this.contexts.get(message.requestId);
      if (!pending) return;
      this.contexts.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.snapshot ?? null);
      return;
    }
    if (message.kind === "resolveImport") {
      const resolver = this.options.importResolver;
      const finish = (source: string | null) => this.post({ kind: "resolveImportResult", requestId: message.requestId, source });
      const fail = (error: unknown) => this.post({
        kind: "resolveImportResult",
        requestId: message.requestId,
        error: error instanceof Error ? error.message : String(error),
      });
      if (!resolver) {
        finish(null);
        return;
      }
      if (typeof resolver === "function") {
        void Promise.resolve(resolver(message.path, message.info)).then((source) => finish(source ?? null), fail);
      } else {
        void Promise.resolve(resolver.resolve(message.path, message.info)).then((source) => finish(source ?? null), fail);
      }
      return;
    }
    if (message.kind === "fetchLowerTimeframe") {
      const entry = this.sessions.get(message.sessionId);
      const fetch = entry?.request.fetchLowerTimeframe;
      if (!fetch) {
        this.post({ kind: "fetchLowerTimeframeResult", requestId: message.requestId, error: "No fetchLowerTimeframe gateway" });
        return;
      }
      void fetch(message.symbol, message.timeframe, message.range).then(
        (series) => this.post({ kind: "fetchLowerTimeframeResult", requestId: message.requestId, series }),
        (error: unknown) => this.post({
          kind: "fetchLowerTimeframeResult",
          requestId: message.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    if (message.kind === "fetchHostFootprint") {
      const entry = this.sessions.get(message.sessionId);
      const fetch = entry?.request.fetchFootprint;
      if (!fetch) {
        this.post({ kind: "fetchHostFootprintResult", requestId: message.requestId, error: "No fetchFootprint gateway" });
        return;
      }
      void fetch(message.symbol, message.timeframe, message.range).then(
        (bars) => this.post({ kind: "fetchHostFootprintResult", requestId: message.requestId, bars }),
        (error: unknown) => this.post({
          kind: "fetchHostFootprintResult",
          requestId: message.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    if (message.kind === "fetchFootprints") {
      const source = this.options.footprints;
      if (!source) {
        this.post({ kind: "fetchFootprintsResult", requestId: message.requestId, error: "No footprint source" });
        return;
      }
      void source(message.symbol, message.timeframe, message.range).then(
        (bars) => this.post({ kind: "fetchFootprintsResult", requestId: message.requestId, bars }),
        (error: unknown) => this.post({
          kind: "fetchFootprintsResult",
          requestId: message.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    if (message.kind === "fetchSeries") {
      const entry = this.sessions.get(message.sessionId);
      const fetch = entry?.request.fetchSeries;
      if (!fetch) {
        this.post({ kind: "fetchSeriesResult", requestId: message.requestId, error: "No fetchSeries gateway" });
        return;
      }
      void fetch(message.symbol, message.timeframe as never, message.range as BarRange).then(
        (bars) => this.post({ kind: "fetchSeriesResult", requestId: message.requestId, bars }),
        (error: unknown) => this.post({
          kind: "fetchSeriesResult",
          requestId: message.requestId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    const entry = this.sessions.get(message.sessionId);
    if (!entry || entry.stopped) return;
    if (message.kind === "draft") entry.handlers.onOutput?.(message.output);
    else if (message.kind === "warning") entry.handlers.onWarning?.(message.warning as EngineWarning);
    else if (message.kind === "alert") entry.handlers.onAlert?.(message.alert as EngineAlert);
    else if (message.kind === "error") entry.handlers.onError?.(new Error(message.message));
    else if (message.kind === "done") entry.handlers.onDone?.();
  }
}
