/** Port: a scripting language runtime supplied by the host. */

import type { Bar, Timeframe } from "../types.js";

export interface PreparedScript {
  id: string;
  language: string;
  source: string;
  title?: string;
}

export interface ScriptExecutionRequest {
  script: PreparedScript;
  symbol: string;
  timeframe: Timeframe;
  bars: readonly Bar[];
}

export interface ScriptExecutionHandlers {
  onResult?(result: unknown): void;
  onError?(error: Error): void;
}

export interface ScriptExecutionSession {
  readonly id: string;
  stop(): void;
}

export interface ScriptingEngine {
  /** Registry key, e.g. "pine". */
  readonly language: string;
  /** Resolve source and metadata. No market data. */
  prepare(source: string, instanceId?: string): Promise<PreparedScript>;
  /** Start execution; results stream through the handlers. */
  execute(
    request: ScriptExecutionRequest,
    handlers: ScriptExecutionHandlers,
  ): ScriptExecutionSession;
}
