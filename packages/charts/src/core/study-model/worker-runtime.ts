import type {
  BarRange,
  EngineContextSnapshot,
  ExecutionHandlers,
  ExecutionRequest,
  ExecutionSession,
  FetchFootprint,
  FetchLowerTimeframe,
  FetchSeries,
  FootprintBar,
  Inputs,
  LowerTimeframeSeries,
  ScriptingEngine,
} from "../script-engine.js";
import type { Bar, Timeframe } from "../types.js";
import type { AlertEvent, StudyDiagnostic, StudyOutputDraft, StudyWarning } from "./types.js";
import type { StudyWorkerIn, StudyWorkerOut } from "./worker.js";
import { STUDY_WORKER_PROTOCOL_VERSION } from "./worker.js";

export interface StudySessionWorkerScope {
  postMessage(message: StudyWorkerOut): void;
  addEventListener(type: "message", listener: (event: { data: StudyWorkerIn }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: StudyWorkerIn }) => void): void;
}

export interface StudySessionWorkerRuntimeOptions {
  gateway?: { series?: boolean; lowerTimeframe?: boolean; footprint?: boolean };
  dataTimeoutMs?: number;
  engineVersion?: string;
}

interface SessionEntry {
  session: ExecutionSession;
  request: ExecutionRequest;
  bars: readonly Bar[];
  generation: number;
  runId: string;
  dataRevision: string;
  outputSequence: number;
  stopped: boolean;
}

interface PendingData {
  sessionId: string;
  resolve: (value: readonly Bar[] | LowerTimeframeSeries | readonly FootprintBar[]) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Worker-side installer for the study session protocol. The worker never
 * fetches; all secondary data requests round-trip through the main thread.
 */
export function installStudyWorker(
  scope: StudySessionWorkerScope,
  engine: ScriptingEngine,
  options: StudySessionWorkerRuntimeOptions = {},
): () => void {
  const sessions = new Map<string, SessionEntry>();
  const dataRequests = new Map<number, PendingData>();
  let dataId = 0;

  const requestData = (
    sessionId: string,
    kindOf: "series" | "lowerTimeframe" | "footprint",
    symbol: string,
    timeframe: string,
    range: BarRange,
  ): Promise<readonly Bar[] | LowerTimeframeSeries | readonly FootprintBar[]> =>
    new Promise((resolve, reject) => {
      const reqId = ++dataId;
      const timer = setTimeout(() => {
        dataRequests.delete(reqId);
        reject(new Error(`Worker ${kindOf} data request timed out`));
      }, Math.max(1, options.dataTimeoutMs ?? 10_000));
      dataRequests.set(reqId, { sessionId, resolve, reject, timer });
      scope.postMessage({
        kind: "dataRequest",
        sessionId,
        reqId,
        kindOf,
        symbol,
        timeframe,
        range,
      });
    });

  const onMessage = (event: { data: StudyWorkerIn }): void => {
    const message = event.data;
    if (message.kind === "hello") {
      scope.postMessage({
        kind: "helloAck",
        protocolVersion: STUDY_WORKER_PROTOCOL_VERSION,
        contractVersion: "atlas.study-output/1",
        engineLanguage: engine.language,
        ...(options.engineVersion !== undefined ? { engineVersion: options.engineVersion } : {}),
        tokenSerializable: true,
        gateway: {
          series: options.gateway?.series === true,
          lowerTimeframe: options.gateway?.lowerTimeframe === true,
          footprint: options.gateway?.footprint === true,
        },
      });
      return;
    }
    if (message.kind === "prepare") {
      void engine.prepare(message.reference, message.instanceId).then(
        (prepared) => scope.postMessage({ kind: "prepared", reqId: message.reqId, prepared }),
        (error: unknown) => scope.postMessage({
          kind: "prepared",
          reqId: message.reqId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    if (message.kind === "dataResult") {
      const pending = dataRequests.get(message.reqId);
      if (!pending || pending.sessionId !== message.sessionId) return;
      dataRequests.delete(message.reqId);
      clearTimeout(pending.timer);
      if (message.error) {
        pending.reject(new Error(message.error));
        return;
      }
      if (message.bars !== undefined) pending.resolve(message.bars);
      else if (message.lowerTimeframe !== undefined) pending.resolve(message.lowerTimeframe);
      else pending.resolve(message.footprint ?? []);
      return;
    }
    if (message.kind === "execute") {
      const bars = message.bars;
      const entryRunId = message.runId;
      const fetchSeries: FetchSeries = async (symbol, timeframe, range) =>
        requestData(message.sessionId, "series", symbol, String(timeframe), range) as Promise<readonly Bar[]>;
      const fetchLowerTimeframe: FetchLowerTimeframe = async (symbol, timeframe, range) =>
        requestData(message.sessionId, "lowerTimeframe", symbol, timeframe, range) as Promise<LowerTimeframeSeries>;
      const fetchFootprint: FetchFootprint = async (symbol, timeframe, range) =>
        requestData(message.sessionId, "footprint", symbol, timeframe, range) as Promise<readonly FootprintBar[]>;
      let entry: SessionEntry;
      const handlers: ExecutionHandlers = {
        onOutput: (output) => {
          if (entry.stopped) return;
          entry.outputSequence += 1;
          let cloned: StudyOutputDraft;
          try {
            cloned = structuredClone(output);
          } catch {
            scope.postMessage({
              kind: "error",
              sessionId: message.sessionId,
              runId: `${entry.runId}:${entry.outputSequence}`,
              code: "non-serializable",
              message: "Study output draft is not structured-cloneable",
            });
            return;
          }
          scope.postMessage({
            kind: "output",
            sessionId: message.sessionId,
            generation: entry.generation,
            runId: `${entry.runId}:${entry.outputSequence}`,
            dataRevision: entry.dataRevision,
            output: cloned,
          });
        },
        onAlert: (alert) => {
          if (entry.stopped) return;
          scope.postMessage({
            kind: "alert",
            sessionId: message.sessionId,
            runId: `${entry.runId}:${entry.outputSequence}`,
            alert: {
              id: alert.id,
              ...(alert.title !== undefined ? { title: alert.title } : {}),
              message: alert.message,
              time: alert.time,
              barIndex: alert.barIndex,
              cause: "live",
            },
          });
        },
        onWarning: (warning) => {
          if (entry.stopped) return;
          const mapped: StudyWarning = {
            message: warning.message,
            ...(warning.method !== undefined ? { method: warning.method } : {}),
            barIndex: warning.bar,
            ...(entry.bars[warning.bar] !== undefined ? { time: entry.bars[warning.bar]!.t } : {}),
          };
          scope.postMessage({ kind: "warning", sessionId: message.sessionId, warning: mapped });
        },
        onError: (error) => {
          if (entry.stopped) return;
          scope.postMessage({
            kind: "error",
            sessionId: message.sessionId,
            runId: `${entry.runId}:${entry.outputSequence}`,
            message: error.message,
          });
        },
        onDone: () => {
          if (entry.stopped) return;
          scope.postMessage({
            kind: "done",
            sessionId: message.sessionId,
            runId: `${entry.runId}:${entry.outputSequence}`,
          });
        },
      };
      const request: ExecutionRequest = {
        prepared: message.prepared,
        market: {
          symbol: message.market.symbol,
          timeframe: message.market.timeframe as Timeframe,
          ...(message.market.symbolInfo ? { symbolInfo: message.market.symbolInfo as never } : {}),
          ...(message.market.chartStyle ? { chartStyle: message.market.chartStyle as never } : {}),
        },
        bars,
        getBars: () => entry.bars,
        ...(message.canFetchSeries ? { fetchSeries } : {}),
        ...(message.canFetchLowerTimeframe ? { fetchLowerTimeframe } : {}),
        ...(message.canFetchFootprint ? { fetchFootprint } : {}),
        inputs: message.inputs,
        ...(message.props ? { props: message.props } : {}),
        ...(message.visibleRange ? { visibleRange: message.visibleRange } : {}),
        mode: message.mode,
        ...(message.historyState ? { historyState: message.historyState } : {}),
      };
      entry = {
        session: null as unknown as ExecutionSession,
        request,
        bars,
        generation: message.generation,
        runId: entryRunId,
        dataRevision: message.dataRevision,
        outputSequence: 0,
        stopped: false,
      };
      try {
        entry.session = engine.execute(request, handlers);
      } catch (error) {
        scope.postMessage({
          kind: "error",
          sessionId: message.sessionId,
          message: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      sessions.set(message.sessionId, entry);
      return;
    }

    const entry = sessions.get(message.sessionId);
    if (!entry || entry.stopped) return;
    if (message.kind === "update") {
      if (message.dataRevision !== undefined) entry.dataRevision = message.dataRevision;
      entry.session.update(message.inputs, message.props);
      return;
    }
    if (message.kind === "setVisibleRange") {
      if (message.dataRevision !== undefined) entry.dataRevision = message.dataRevision;
      entry.session.setVisibleRange(message.range);
      return;
    }
    if (message.kind === "notifyBars") {
      if (message.dataRevision !== undefined) entry.dataRevision = message.dataRevision;
      if (message.bars !== undefined) entry.bars = message.bars;
      entry.session.notifyBars(message.reason);
      return;
    }
    if (message.kind === "getContext") {
      if (!entry.session.getContext) {
        scope.postMessage({
          kind: "contextResult",
          sessionId: message.sessionId,
          reqId: message.reqId,
          snapshot: null,
        });
        return;
      }
      void entry.session.getContext(message.select).then(
        (snapshot) => {
          let cloned: EngineContextSnapshot | null = null;
          if (snapshot !== null) {
            try {
              cloned = structuredClone(snapshot);
            } catch {
              scope.postMessage({
                kind: "error",
                sessionId: message.sessionId,
                code: "non-serializable",
                message: "Engine context snapshot is not structured-cloneable",
              });
              scope.postMessage({
                kind: "contextResult",
                sessionId: message.sessionId,
                reqId: message.reqId,
                snapshot: null,
              });
              return;
            }
          }
          scope.postMessage({
            kind: "contextResult",
            sessionId: message.sessionId,
            reqId: message.reqId,
            snapshot: cloned,
          });
        },
        () => scope.postMessage({
          kind: "contextResult",
          sessionId: message.sessionId,
          reqId: message.reqId,
          snapshot: null,
        }),
      );
      return;
    }
    if (message.kind === "stop") {
      entry.stopped = true;
      entry.session.stop();
      sessions.delete(message.sessionId);
      for (const [reqId, pending] of dataRequests) {
        if (pending.sessionId !== message.sessionId) continue;
        clearTimeout(pending.timer);
        pending.reject(new Error("Study worker session stopped"));
        dataRequests.delete(reqId);
      }
    }
  };

  scope.addEventListener("message", onMessage);
  return () => {
    for (const entry of sessions.values()) {
      entry.stopped = true;
      entry.session.stop();
    }
    sessions.clear();
    for (const pending of dataRequests.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Study worker stopped"));
    }
    dataRequests.clear();
    scope.removeEventListener?.("message", onMessage);
  };
}
