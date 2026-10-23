import type { AlertStudyInputs } from "./types.js";

/**
 * Data contracts shared by the local and server runtimes. They describe the
 * runtime's own feed and native-study seam; they contain no DOM, timers,
 * storage, network, or chart dependencies.
 */

export interface AlertBar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
  /** True when the bar will not change again. */
  closed?: boolean;
}

export interface AlertDataSource {
  load(symbol: string, timeframe: string): Promise<readonly AlertBar[]>;
  /** Optional live nudge; polling remains a fallback. */
  subscribe?(symbol: string, timeframe: string, listener: () => void): () => void;
}

export interface StudyPlotResolveRequest {
  symbol: string;
  timeframe: string;
  bars: readonly AlertBar[];
  studyType: string;
  studyName: string;
  plotId: string;
  inputs: AlertStudyInputs;
  inputsHash: string;
}

export type StudyPlotResolution =
  | { values: (number | null)[]; inputsHash: string }
  | { error: { code: "stale-inputs" | "invalid-inputs" | "unavailable"; message: string } };

/** Host-supplied native study evaluator. */
export interface StudyPlotResolver {
  resolve(
    request: StudyPlotResolveRequest,
  ): StudyPlotResolution | Promise<StudyPlotResolution>;
}
