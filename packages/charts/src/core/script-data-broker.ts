/** Chart-owned gateway adapter for engine secondary-series requests. */

import type { Bar, Timeframe } from "./types.js";
import type { FootprintBar, LowerTimeframeSeries } from "./script-engine.js";
import { StudyDataGateway } from "./study-model/data/gateway.js";
import type {
  SeriesField,
  StudyDataGatewayOptions,
  StudyDataPrefetchOptions,
  StudyDataRequirement,
  StudyDataTraceEntry,
  StudySeriesRequest,
} from "./study-model/data/gateway.js";

export interface ScriptSeriesQuery {
  symbol: string;
  timeframe: Timeframe;
  from?: number;
  to?: number;
  limit?: number;
  session?: string;
  adjustments?: "raw" | "split" | "dividend";
  provider?: string;
  fields?: readonly SeriesField[];
  signal?: AbortSignal;
  /** Host execution-run identity for independent budgets. */
  runId?: string;
}

export interface ScriptDataBrokerOptions extends StudyDataGatewayOptions {
  /** Optional non-OHLCV loader. The default chart adapter serves raw bars. */
  loadLowerTimeframe?: (query: ScriptSeriesQuery) => Promise<LowerTimeframeSeries>;
  /** Optional order-flow loader. Never synthesized from OHLCV. */
  loadFootprint?: (query: ScriptSeriesQuery) => Promise<readonly FootprintBar[]>;
}

/**
 * The engine only sees resolved bars. This broker owns deduplication,
 * revisioned snapshots, tail bypass, request budgets, cancellation and trace
 * records; it does not align or aggregate data.
 */
export class ScriptDataBroker {
  private readonly gateway: StudyDataGateway;

  constructor(
    loader: (query: ScriptSeriesQuery) => Promise<readonly Bar[]>,
    options: ScriptDataBrokerOptions = {},
  ) {
    const {
      loadLowerTimeframe,
      loadFootprint,
      ...gatewayOptions
    } = options;
    this.gateway = new StudyDataGateway(
      {
        loadSeries: (request) => loader(fromRequest(request)),
        ...(loadLowerTimeframe
          ? { loadLowerTimeframe: (request) => loadLowerTimeframe(fromRequest(request)) }
          : {}),
        ...(loadFootprint
          ? { loadFootprint: (request) => loadFootprint(fromRequest(request)) }
          : {}),
      },
      gatewayOptions,
    );
  }

  get revision(): number {
    return this.gateway.revision;
  }

  get trace(): readonly StudyDataTraceEntry[] {
    return this.gateway.trace;
  }

  load(query: ScriptSeriesQuery): Promise<readonly Bar[]> {
    return this.gateway.fetchSeries(toRequest(query));
  }

  loadRequest(request: StudySeriesRequest): Promise<readonly Bar[]> {
    return this.gateway.fetchSeries(request);
  }

  peek(request: StudySeriesRequest): readonly Bar[] | undefined {
    return this.gateway.peekSeries(request);
  }

  loadLowerTimeframe(query: ScriptSeriesQuery): Promise<LowerTimeframeSeries> {
    return this.gateway.fetchLowerTimeframe(toRequest(query));
  }

  loadFootprint(query: ScriptSeriesQuery): Promise<readonly FootprintBar[]> {
    return this.gateway.fetchFootprint(toRequest(query));
  }

  prefetch(
    requirements: readonly StudyDataRequirement[],
    options: StudyDataPrefetchOptions = {},
  ): Promise<readonly StudyDataTraceEntry[]> {
    return this.gateway.prefetch(requirements, options);
  }

  beginRun(runId = "default"): void {
    this.gateway.beginRun(runId);
  }

  resetBudget(runId = "default"): void {
    this.gateway.resetBudget(runId);
  }

  markPrefetch(): void {
    this.gateway.markPrefetch();
  }

  markLazy(): void {
    this.gateway.markLazy();
  }

  drainTrace(): StudyDataTraceEntry[] {
    return this.gateway.drainTrace();
  }

  cancelAll(reason?: string): void {
    this.gateway.cancelAll(reason);
  }

  /** Drop snapshots without aborting the current trace or in-flight work. */
  invalidateCache(): void {
    this.gateway.invalidateCache();
  }

  clear(): void {
    this.gateway.clear();
  }
}

function toRequest(query: ScriptSeriesQuery): StudySeriesRequest {
  return {
    ...(query.provider !== undefined ? { provider: query.provider } : {}),
    symbol: query.symbol,
    timeframe: query.timeframe,
    range: {
      ...(query.from !== undefined ? { from: query.from } : {}),
      ...(query.to !== undefined ? { to: query.to } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
      ...(query.session !== undefined ? { session: query.session } : {}),
      ...(query.adjustments !== undefined ? { adjustments: query.adjustments } : {}),
    },
    ...(query.fields !== undefined ? { fields: query.fields } : {}),
    ...(query.signal !== undefined ? { signal: query.signal } : {}),
    ...(query.runId !== undefined ? { runId: query.runId } : {}),
  };
}

function fromRequest(request: StudySeriesRequest): ScriptSeriesQuery {
  return {
    symbol: request.symbol,
    timeframe: request.timeframe,
    ...(request.range.from !== undefined ? { from: request.range.from } : {}),
    ...(request.range.to !== undefined ? { to: request.range.to } : {}),
    ...(request.range.limit !== undefined ? { limit: request.range.limit } : {}),
    ...(request.range.session !== undefined ? { session: request.range.session } : {}),
    ...(request.range.adjustments !== undefined ? { adjustments: request.range.adjustments } : {}),
    ...(request.provider !== undefined ? { provider: request.provider } : {}),
    ...(request.fields !== undefined ? { fields: request.fields } : {}),
    ...(request.signal !== undefined ? { signal: request.signal } : {}),
    ...(request.runId !== undefined ? { runId: request.runId } : {}),
  };
}
