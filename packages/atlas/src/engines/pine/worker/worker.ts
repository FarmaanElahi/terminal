import { PineEngine } from "../PineEngine.js";
import type { Bar } from "../../../core/types.js";
import type {
  BarRange,
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  FetchFootprint,
  FetchLowerTimeframe,
  FetchSeries,
  FootprintBar as HostFootprintBar,
  LowerTimeframeSeries,
} from "../../../core/ports/ScriptingEngine.js";
import type { Timeframe } from "../../../core/types.js";
import type { PineWorkerIn, PineWorkerOut } from "./protocol.js";
import type { FootprintBar } from "../footprints.js";
import type { PineLibraryImport, PineLibraryResolver } from "../libraries.js";

export interface PineWorkerScope {
  postMessage(message: PineWorkerOut): void;
  addEventListener(type: "message", listener: (event: { data: PineWorkerIn }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: PineWorkerIn }) => void): void;
  onmessage?: ((event: { data: PineWorkerIn }) => void) | null;
}

export function installPineWorker(scope: PineWorkerScope): () => void {
  const sessions = new Map<number, { session: ExecutionSession; request: ExecutionRequest }>();
  const fetches = new Map<number, { resolve: (bars: readonly Bar[]) => void; reject: (error: Error) => void }>();
  const footprintFetches = new Map<number, { resolve: (bars: FootprintBar[]) => void; reject: (error: Error) => void }>();
  const lowerTimeframeFetches = new Map<number, { resolve: (series: LowerTimeframeSeries) => void; reject: (error: Error) => void }>();
  const hostFootprintFetches = new Map<number, { resolve: (bars: readonly HostFootprintBar[]) => void; reject: (error: Error) => void }>();
  const imports = new Map<number, { resolve: (source: string | null) => void; reject: (error: Error) => void }>();
  const fetchSeries = (sessionId: number): FetchSeries =>
    async (symbol: string, timeframe: Timeframe, range: BarRange) => {
      const requestId = ++fetchId;
      return new Promise<readonly Bar[]>((resolve, reject) => {
        fetches.set(requestId, { resolve, reject });
        scope.postMessage({ kind: "fetchSeries", sessionId, requestId, symbol, timeframe: String(timeframe), range });
      });
    };
  const fetchFootprints = (sessionId: number) =>
    async (symbol: string, timeframe: string, range: { from?: number; to?: number; limit?: number }) => {
      const requestId = ++fetchId;
      return new Promise<FootprintBar[]>((resolve, reject) => {
        footprintFetches.set(requestId, { resolve, reject });
        scope.postMessage({ kind: "fetchFootprints", sessionId, requestId, symbol, timeframe, range });
      });
    };
  const fetchLowerTimeframe = (sessionId: number): FetchLowerTimeframe =>
    async (symbol: string, timeframe: string, range: BarRange) => {
      const requestId = ++fetchId;
      return new Promise<LowerTimeframeSeries>((resolve, reject) => {
        lowerTimeframeFetches.set(requestId, { resolve, reject });
        scope.postMessage({ kind: "fetchLowerTimeframe", sessionId, requestId, symbol, timeframe, range });
      });
    };
  const fetchHostFootprint = (sessionId: number): FetchFootprint =>
    async (symbol: string, timeframe: string, range: BarRange) => {
      const requestId = ++fetchId;
      return new Promise<readonly HostFootprintBar[]>((resolve, reject) => {
        hostFootprintFetches.set(requestId, { resolve, reject });
        scope.postMessage({ kind: "fetchHostFootprint", sessionId, requestId, symbol, timeframe, range });
      });
    };
  const resolveImport: PineLibraryResolver = (path: string, info: PineLibraryImport) =>
    new Promise<string | null>((resolve, reject) => {
      const requestId = ++fetchId;
      imports.set(requestId, { resolve, reject });
      scope.postMessage({ kind: "resolveImport", requestId, path, info });
    });
  let fetchId = 0;

  const onMessage = (event: { data: PineWorkerIn }): void => {
    const message = event.data;
    if (message.kind === "prepare") {
      const prepEngine = new PineEngine({
        sourceResolver: async () => ({
          source: message.source,
          ...(message.libraries ? { libraries: message.libraries } : {}),
          ...(message.reference.revision !== undefined ? { revision: message.reference.revision } : {}),
        }),
        ...(message.importResolver ? { importResolver: resolveImport } : {}),
      });
      void prepEngine.prepare(message.reference, message.instanceId).then((prepared) => {
        scope.postMessage({ kind: "prepared", requestId: message.requestId, prepared });
      }, (error: unknown) => {
        scope.postMessage({ kind: "prepared", requestId: message.requestId, error: error instanceof Error ? error.message : String(error) });
      });
      return;
    }
    if (message.kind === "context") {
      const session = sessions.get(message.sessionId);
      if (!session?.session.getContext) {
        scope.postMessage({ kind: "contextResult", requestId: message.requestId, snapshot: null });
        return;
      }
      void session.session.getContext(message.select).then(
        (snapshot) => scope.postMessage({ kind: "contextResult", requestId: message.requestId, snapshot }),
        (error: unknown) => scope.postMessage({ kind: "contextResult", requestId: message.requestId, error: error instanceof Error ? error.message : String(error) }),
      );
      return;
    }
    if (message.kind === "resolveImportResult") {
      const pending = imports.get(message.requestId);
      if (!pending) return;
      imports.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.source ?? null);
      return;
    }
    if (message.kind === "fetchLowerTimeframeResult") {
      const pending = lowerTimeframeFetches.get(message.requestId);
      if (!pending) return;
      lowerTimeframeFetches.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else if (message.series) pending.resolve(message.series);
      else pending.reject(new Error("No lower-timeframe series"));
      return;
    }
    if (message.kind === "fetchHostFootprintResult") {
      const pending = hostFootprintFetches.get(message.requestId);
      if (!pending) return;
      hostFootprintFetches.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.bars ?? []);
      return;
    }
    if (message.kind === "fetchFootprintsResult") {
      const pending = footprintFetches.get(message.requestId);
      if (!pending) return;
      footprintFetches.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.bars ?? []);
      return;
    }
    if (message.kind === "fetchSeriesResult") {
      const pending = fetches.get(message.requestId);
      if (!pending) return;
      fetches.delete(message.requestId);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.bars ?? []);
      return;
    }
    if (message.kind === "stop") {
      sessions.get(message.sessionId)?.session.stop();
      sessions.delete(message.sessionId);
      return;
    }
    const session = sessions.get(message.sessionId);
    if (!session) return;
    if (message.kind === "update") session.session.update(message.inputs, message.props);
    else if (message.kind === "setVisibleRange") session.session.setVisibleRange(message.range);
    else if (message.kind === "notifyBars") {
      (session.request as { bars: readonly Bar[] }).bars = message.bars;
      session.session.notifyBars(message.reason);
    } else if (message.kind === "bars") {
      if (message.restart) {
        (session.request as { bars: readonly Bar[] }).bars = message.bars;
      } else {
        const bars = [...session.request.bars];
        for (const bar of message.bars) {
          const last = bars[bars.length - 1];
          if (last && bar.t === last.t) bars[bars.length - 1] = bar;
          else if (!last || bar.t > last.t) bars.push(bar);
        }
        (session.request as { bars: readonly Bar[] }).bars = bars;
      }
      session.session.notifyBars(message.restart ? "complete" : undefined);
    }
  };

  const run = (message: Extract<PineWorkerIn, { kind: "execute" }>): void => {
    const handlers: ExecutionHandlers = {
      onOutput: (output, meta) => scope.postMessage({ kind: "draft", sessionId: message.sessionId, output, meta }),
      onWarning: (warning) => scope.postMessage({ kind: "warning", sessionId: message.sessionId, warning }),
      onAlert: (alert) => scope.postMessage({ kind: "alert", sessionId: message.sessionId, alert }),
      onError: (error) => scope.postMessage({ kind: "error", sessionId: message.sessionId, message: error.message }),
      onDone: () => scope.postMessage({ kind: "done", sessionId: message.sessionId }),
    };
    const request: ExecutionRequest = {
      prepared: message.prepared,
      market: {
        symbol: message.market.symbol,
        timeframe: message.market.timeframe as Timeframe,
        ...(message.market.symbolInfo ? { symbolInfo: message.market.symbolInfo as never } : {}),
      },
      bars: message.bars,
      inputs: message.inputs,
      ...(message.props ? { props: message.props } : {}),
      ...(message.visibleRange ? { visibleRange: message.visibleRange } : {}),
      mode: message.mode,
      ...(message.historyState ? { historyState: message.historyState } : {}),
      ...(message.canFetch ? { fetchSeries: fetchSeries(message.sessionId) } : {}),
      ...(message.canFetchLowerTimeframe ? { fetchLowerTimeframe: fetchLowerTimeframe(message.sessionId) } : {}),
      ...(message.canFetchHostFootprint ? { fetchFootprint: fetchHostFootprint(message.sessionId) } : {}),
    };
    const engine = new PineEngine({
      sourceResolver: async () => ({ source: "" }),
      ...(message.streamIntervalMs != null ? { streamIntervalMs: message.streamIntervalMs } : {}),
      ...(message.canFetchFootprints ? { footprints: fetchFootprints(message.sessionId) } : {}),
    });
    const session = engine.execute(request, handlers);
    sessions.set(message.sessionId, { session, request });
  };

  scope.addEventListener("message", (event) => {
    if (event.data.kind === "execute") run(event.data);
    else onMessage(event);
  });
  return () => undefined;
}
