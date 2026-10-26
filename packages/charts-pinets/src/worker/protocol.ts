import type {
  Bar,
  ContextSelect,
  EngineContextSnapshot,
  ExecutionMode,
  Inputs,
  PreparedScript,
  StudyOutputDraft,
  VisibleBarRange,
  BarRange,
  EngineWarning,
  EngineAlert,
  LowerTimeframeSeries,
  FootprintBar as HostFootprintBar,
} from "@terminal/charts/core";
import type { FootprintBar } from "../footprints.js";
import type { PineLibraryImport } from "../pine/libraries.js";

export interface PineWorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: PineWorkerOut }) => void): void;
  terminate?(): void;
}

export type PineWorkerIn =
  | {
      kind: "prepare";
      requestId: number;
      source: string;
      libraries?: Record<string, string>;
      reference: PreparedScript["reference"];
      instanceId: string;
      importResolver?: true;
    }
  | {
      kind: "execute";
      sessionId: number;
      prepared: PreparedScript;
      bars: readonly Bar[];
      market: { symbol: string; timeframe: string; symbolInfo?: unknown; chartStyle?: string };
      inputs: Inputs;
      props?: Inputs;
      visibleRange?: VisibleBarRange;
      mode: ExecutionMode;
      historyState?: "backfill" | "complete";
      streamIntervalMs?: number;
      canFetch: boolean;
      canFetchFootprints: boolean;
      canFetchLowerTimeframe: boolean;
      canFetchHostFootprint: boolean;
    }
  | { kind: "update"; sessionId: number; inputs: Inputs; props?: Inputs }
  | { kind: "setVisibleRange"; sessionId: number; range: VisibleBarRange }
  | { kind: "notifyBars"; sessionId: number; bars: readonly Bar[]; reason?: "backfill" | "complete" }
  | { kind: "bars"; sessionId: number; bars: readonly Bar[]; restart?: boolean }
  | { kind: "stop"; sessionId: number }
  | { kind: "context"; sessionId: number; requestId: number; select?: ContextSelect }
  | { kind: "fetchSeriesResult"; requestId: number; bars?: readonly Bar[]; error?: string }
  | { kind: "fetchFootprintsResult"; requestId: number; bars?: FootprintBar[]; error?: string }
  | { kind: "fetchLowerTimeframeResult"; requestId: number; series?: LowerTimeframeSeries; error?: string }
  | { kind: "fetchHostFootprintResult"; requestId: number; bars?: readonly HostFootprintBar[]; error?: string }
  | { kind: "resolveImportResult"; requestId: number; source?: string | null; error?: string };

export type PineWorkerOut =
  | { kind: "prepared"; requestId: number; prepared?: PreparedScript; error?: string }
  | { kind: "resolveImport"; requestId: number; path: string; info: PineLibraryImport }
  | { kind: "draft"; sessionId: number; output: StudyOutputDraft }
  | { kind: "warning"; sessionId: number; warning: EngineWarning }
  | { kind: "alert"; sessionId: number; alert: EngineAlert }
  | { kind: "error"; sessionId: number; message: string }
  | { kind: "done"; sessionId: number }
  | { kind: "contextResult"; requestId: number; snapshot?: EngineContextSnapshot | null; error?: string }
  | { kind: "fetchFootprints"; sessionId: number; requestId: number; symbol: string; timeframe: string; range: { from?: number; to?: number; limit?: number } }
  | {
      kind: "fetchLowerTimeframe";
      sessionId: number;
      requestId: number;
      symbol: string;
      timeframe: string;
      range: BarRange;
    }
  | {
      kind: "fetchHostFootprint";
      sessionId: number;
      requestId: number;
      symbol: string;
      timeframe: string;
      range: BarRange;
    }
  | {
      kind: "fetchSeries";
      sessionId: number;
      requestId: number;
      symbol: string;
      timeframe: string;
      range: BarRange;
    };
