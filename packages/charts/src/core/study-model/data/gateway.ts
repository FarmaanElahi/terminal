import { formatTimeframe, timeframeAmount, timeframeEquals, timeframeStepMs, timeframeUnit } from "../../timeframe.js";
import type { Bar, Timeframe } from "../../types.js";
import type {
  BarRange,
  FootprintBar,
  LowerTimeframeSeries,
} from "../../script-engine.js";
import type { DataRequestRecord } from "../types.js";
import { alignmentSummary } from "./alignment.js";

export type SeriesField = "open" | "high" | "low" | "close" | "volume";

export type StudyDataRange = BarRange;

export interface StudySeriesRequest {
  provider?: string;
  symbol: string;
  timeframe: Timeframe;
  range: StudyDataRange;
  fields?: readonly SeriesField[];
  purpose?: string;
  signal?: AbortSignal;
  /**
   * Trace attribution. Prefetch requests resolve before execution; lazy
   * requests happen while the engine is running.
   */
  mode?: "prefetch" | "lazy";
  /** Compact alignment policy summary, not the whole policy object. */
  alignment?: string;
  computationTimeframe?: string;
  waitForClose?: boolean;
  /** Host execution-run identity for independent budgets. */
  runId?: string;
  /** Internal trace attribution for one prefetch batch. */
  traceGroup?: string;
}

export interface StudyDataRequirement {
  /** Stable declaration key used for prefetch and diagnostics. */
  key: string;
  kind?: "series" | "lowerTimeframe" | "footprint";
  provider?: string;
  symbol: string;
  /** `"chart"` means the primary chart series and is never refetched. */
  timeframe: Timeframe | "chart";
  fields?: readonly SeriesField[];
  /** Number of secondary bars needed before the primary window. */
  lookback?: number;
  /** Study warmup bars that must precede the primary window. */
  warmup?: number;
  from?: number;
  to?: number;
  session?: string;
  adjustments?: "raw" | "split" | "dividend";
  missing?: "strict" | "na" | "hold";
  alignment?: Parameters<typeof alignmentSummary>[0];
  purpose?: string;
}

export interface StudyDataGatewayLoader {
  loadSeries(request: StudySeriesRequest): Promise<readonly Bar[]>;
  loadLowerTimeframe?(request: StudySeriesRequest): Promise<LowerTimeframeSeries>;
  loadFootprint?(request: StudySeriesRequest): Promise<readonly FootprintBar[]>;
}

export interface StudyDataGatewayOptions {
  /** Total cached entries across series, LTF and footprint. */
  maxEntries?: number;
  maxConcurrent?: number;
  timeoutMs?: number;
  maxLtfBars?: number;
  maxFootprintBars?: number;
  maxRequestsPerRun?: number;
  maxBytes?: number;
  /** Maximum retained run-budget records; oldest idle records are pruned. */
  maxRunBudgets?: number;
  /**
   * Latest instant known to be closed. Snapshots are cached only when their
   * upper bound and every returned bar close at or before this time. A host
   * with no closing knowledge can return `undefined`; open data is never
   * cached as closed history.
   */
  closedThrough?: () => number | undefined;
}

export interface StudyDataPrefetchOptions {
  primarySymbol?: string;
  primaryTimeframe?: Timeframe;
  primaryBars?: readonly Bar[];
  from?: number;
  to?: number;
  /** Extra foreign bars before the requested lookback. */
  extraBars?: number;
  /** Host execution-run identity for independent budgets. */
  runId?: string;
  /** Calendar allowance for weekends/holidays when converting bar lookback. */
  calendarSlackMs?: number;
}

export type StudyDataErrorCode =
  | "unavailable"
  | "budget"
  | "timeout"
  | "aborted"
  | "provider"
  | "invalid";

export class StudyDataError extends Error {
  constructor(
    readonly code: StudyDataErrorCode,
    message: string,
    readonly requestKey?: string,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = "StudyDataError";
  }
}

/**
 * Plain, serializable trace entry. It is assignable to `DataRequestRecord`, so
 * a host can place it in `StudyRun.dataTrace` without a second mapping path.
 */
export interface StudyDataTraceEntry extends DataRequestRecord {
  range?: StudyDataRange;
  fields?: readonly SeriesField[];
}

interface CacheEntry<T> {
  value: T;
  revision: string;
  bytes: number;
  lastUsed: number;
}

interface Inflight<T> {
  promise: Promise<T>;
  controller: AbortController;
  waiters: number;
  token: number;
  runs: Set<string>;
}

interface RunBudget {
  loads: number;
  chargedLoads: Set<string>;
  ltfBars: number;
  footprintBars: number;
  chargedLtf: Set<string>;
  chargedFootprint: Set<string>;
}

interface QueueWaiter {
  signal?: AbortSignal;
  resolve: () => void;
  cancel: (reason: string) => void;
}

interface ResolvedOptions {
  maxEntries: number;
  maxConcurrent: number;
  timeoutMs: number;
  maxLtfBars: number;
  maxFootprintBars: number;
  maxRequestsPerRun: number;
  maxBytes: number;
  maxRunBudgets: number;
  closedThrough?: () => number | undefined;
}

type TraceKind = "series" | "lowerTimeframe" | "footprint";

export class StudyDataGateway {
  private readonly loader: StudyDataGatewayLoader;
  private readonly options: ResolvedOptions;

  private readonly cache = new Map<string, CacheEntry<readonly Bar[]>>();
  /** Latest resolved secondary snapshot, including non-cacheable tails. */
  private readonly latestSeries = new Map<string, readonly Bar[]>();
  private readonly ltfCache = new Map<string, CacheEntry<LowerTimeframeSeries>>();
  private readonly footprintCache = new Map<string, CacheEntry<readonly FootprintBar[]>>();
  private readonly inflight = new Map<string, Inflight<unknown>>();
  private readonly traceEntries: StudyDataTraceEntry[] = [];
  private readonly prefetchBatches = new Map<string, StudyDataTraceEntry[]>();
  private readonly queue: QueueWaiter[] = [];
  private readonly runBudgets = new Map<string, RunBudget>();
  private readonly signatures = new Map<string, string>();
  private readonly revisions = new Map<string, string>();

  private activeLoads = 0;
  private accessOrdinal = 0;
  private requestOrdinal = 0;
  private loadOrdinal = 0;
  private prefetchOrdinal = 0;
  private _revision = 0;
  private traceMode: "prefetch" | "lazy" = "lazy";

  constructor(loader: StudyDataGatewayLoader, options: StudyDataGatewayOptions = {}) {
    this.loader = loader;
    this.options = {
      maxEntries: Math.max(1, options.maxEntries ?? 128),
      maxConcurrent: Math.max(1, options.maxConcurrent ?? 4),
      timeoutMs: Math.max(0, options.timeoutMs ?? 10_000),
      maxLtfBars: Math.max(1, options.maxLtfBars ?? 200_000),
      maxFootprintBars: Math.max(1, options.maxFootprintBars ?? 50_000),
      maxRequestsPerRun: Math.max(1, options.maxRequestsPerRun ?? 64),
      maxBytes: Math.max(1, options.maxBytes ?? 64 * 1024 * 1024),
      maxRunBudgets: Math.max(1, options.maxRunBudgets ?? 256),
      ...(options.closedThrough !== undefined ? { closedThrough: options.closedThrough } : {}),
    };
  }

  get revision(): number {
    return this._revision;
  }

  get trace(): readonly StudyDataTraceEntry[] {
    return this.traceEntries;
  }

  /** Start a new request-budget and trace window. */
  beginRun(runId = "default"): void {
    this.resetBudget(runId);
    this.traceEntries.length = 0;
    this.prefetchBatches.clear();
    this.traceMode = "lazy";
  }

  /** Reset one execution run's budgets, preserving the shared trace. */
  resetBudget(runId = "default"): void {
    this.runBudgets.delete(runId);
  }

  /** Mark subsequent requests as prefetch until reset or a request overrides. */
  markPrefetch(): void {
    this.traceMode = "prefetch";
  }

  markLazy(): void {
    this.traceMode = "lazy";
  }

  /** Move and clear the current trace. Used when assembling one run. */
  drainTrace(): StudyDataTraceEntry[] {
    return this.traceEntries.splice(0, this.traceEntries.length);
  }

  /**
   * Resolve declarative requirements before execution. This seeds the raw
   * cache; a miss during execution remains a normal lazy request.
   */
  async prefetch(
    requirements: readonly StudyDataRequirement[],
    options: StudyDataPrefetchOptions = {},
  ): Promise<readonly StudyDataTraceEntry[]> {
    const group = `prefetch-${++this.prefetchOrdinal}`;
    const batch: StudyDataTraceEntry[] = [];
    this.prefetchBatches.set(group, batch);
    await Promise.all(requirements.map(async (requirement) => {
      const request = planRequirement(requirement, options);
      if (request === null) return;
      request.mode = "prefetch";
      request.traceGroup = group;
      request.runId = options.runId ?? `prefetch:${group}`;
      try {
        if (requirement.kind === "lowerTimeframe") await this.fetchLowerTimeframe(request);
        else if (requirement.kind === "footprint") await this.fetchFootprint(request);
        else await this.fetchSeries(request);
      } catch {
        // The trace entry carries the typed error. Prefetch is an
        // optimization; execution still falls back to a lazy request.
      }
    }));
    this.prefetchBatches.delete(group);
    return batch;
  }

  /** Synchronous read for host run assembly after a prefetch/load. */
  peekSeries(request: StudySeriesRequest): readonly Bar[] | undefined {
    const key = seriesKey(request);
    return this.latestSeries.get(key) ?? this.cache.get(key)?.value;
  }

  async fetchSeries(request: StudySeriesRequest): Promise<readonly Bar[]> {
    const key = seriesKey(request);
    const trace = this.startTrace("series", request);
    this.throwIfAborted(request, trace);
    this.throwIfInvalidLimit(request, trace);
    if (request.range.limit === 0) {
      this.finishTrace(trace, "ready", `data-${this._revision}`, 0);
      return [];
    }
    const tail = isTailRequest(request.range);
    if (!tail && this.canReadCache(request)) {
      const cached = this.cache.get(key);
      if (cached !== undefined) {
        this.touch(cached);
        this.latestSeries.set(key, cached.value);
        this.finishTrace(trace, "ready", cached.revision, cached.value.length);
        return cached.value;
      }
    }

    try {
      const runId = request.runId ?? "default";
      const existing = this.inflight.get(key);
      let token: number;
      if (existing === undefined) {
        const reservation = this.reserveLoad(runId);
        if ("error" in reservation) throw reservation.error;
        token = reservation.token;
      } else {
        const joinError = this.chargeLoad(runId, existing.token);
        if (joinError) throw joinError;
        token = existing.token;
      }
      const loaded = await this.loadDeduped(key, request, (next) => this.loader.loadSeries(next), runId, token);
      const bars = selectBarRange(loaded.value, request.range);
      this.latestSeries.set(key, bars);
      const revision = this.commitData(key, dataSignature(bars));
      if (!tail && this.canCacheBars(request, bars)) {
        this.put(this.cache, key, bars, bars.length * 48, revision);
      }
      this.finishTrace(trace, "ready", revision, bars.length);
      return bars;
    } catch (error) {
      const typed = this.asError(error, key);
      this.failTrace(trace, typed);
      throw typed;
    }
  }

  async fetchLowerTimeframe(request: StudySeriesRequest): Promise<LowerTimeframeSeries> {
    const key = `ltf:${seriesKey(request)}`;
    const trace = this.startTrace("lowerTimeframe", request);
    this.throwIfAborted(request, trace);
    this.throwIfInvalidLimit(request, trace);
    if (request.range.limit === 0) {
      this.finishTrace(trace, "ready", `data-${this._revision}`, 0);
      return {
        symbol: request.symbol,
        timeframe: formatTimeframe(request.timeframe),
        bars: [],
        buckets: [],
      };
    }
    if (this.loader.loadLowerTimeframe === undefined) {
      const error = new StudyDataError("unavailable", "Lower-timeframe data is unavailable", key);
      this.failTrace(trace, error);
      throw error;
    }
    const tail = isTailRequest(request.range);
    if (!tail && this.canReadCache(request)) {
      const cached = this.ltfCache.get(key);
      if (cached !== undefined) {
        const chargeError = this.chargeLtf(`cache:${key}`, cached.value.bars.length, request.runId);
        if (chargeError !== null) {
          this.failTrace(trace, chargeError);
          throw chargeError;
        }
        this.touch(cached);
        this.finishTrace(trace, "ready", cached.revision, cached.value.bars.length);
        return cached.value;
      }
    }

    try {
      const runId = request.runId ?? "default";
      const existing = this.inflight.get(key);
      let token: number;
      if (existing === undefined) {
        const reservation = this.reserveLoad(runId);
        if ("error" in reservation) throw reservation.error;
        token = reservation.token;
      } else {
        const joinError = this.chargeLoad(runId, existing.token);
        if (joinError) throw joinError;
        token = existing.token;
      }
      const loaded = await this.loadDeduped(key, request, (next) => this.loader.loadLowerTimeframe!(next), runId, token);
      const value = selectLowerTimeframeRange(loaded.value, request.range);
      const chargeError = this.chargeLtf(`load:${loaded.token}`, value.bars.length, request.runId);
      if (chargeError !== null) throw chargeError;
      const revision = this.commitData(key, dataSignature(value.bars, value.buckets));
      if (!tail && this.canCacheBars(request, value.bars)) {
        this.put(
          this.ltfCache,
          key,
          value,
          value.bars.length * 64 + (value.buckets?.length ?? 0) * 32,
          revision,
        );
        this.budget(request.runId).chargedLtf.add(`cache:${key}`);
      }
      this.finishTrace(trace, "ready", revision, value.bars.length);
      return value;
    } catch (error) {
      const typed = this.asError(error, key);
      this.failTrace(trace, typed);
      throw typed;
    }
  }

  async fetchFootprint(request: StudySeriesRequest): Promise<readonly FootprintBar[]> {
    const key = `fp:${seriesKey(request)}`;
    const trace = this.startTrace("footprint", request);
    this.throwIfAborted(request, trace);
    this.throwIfInvalidLimit(request, trace);
    if (request.range.limit === 0) {
      this.finishTrace(trace, "ready", `data-${this._revision}`, 0);
      return [];
    }
    if (this.loader.loadFootprint === undefined) {
      const error = new StudyDataError("unavailable", "Footprint data is unavailable", key);
      this.failTrace(trace, error);
      throw error;
    }
    const tail = isTailRequest(request.range);
    if (!tail && this.canReadCache(request)) {
      const cached = this.footprintCache.get(key);
      if (cached !== undefined) {
        const chargeError = this.chargeFootprint(`cache:${key}`, cached.value.length, request.runId);
        if (chargeError !== null) {
          this.failTrace(trace, chargeError);
          throw chargeError;
        }
        this.touch(cached);
        this.finishTrace(trace, "ready", cached.revision, cached.value.length);
        return cached.value;
      }
    }

    try {
      const runId = request.runId ?? "default";
      const existing = this.inflight.get(key);
      let token: number;
      if (existing === undefined) {
        const reservation = this.reserveLoad(runId);
        if ("error" in reservation) throw reservation.error;
        token = reservation.token;
      } else {
        const joinError = this.chargeLoad(runId, existing.token);
        if (joinError) throw joinError;
        token = existing.token;
      }
      const loaded = await this.loadDeduped(key, request, (next) => this.loader.loadFootprint!(next), runId, token);
      const value = selectFootprintRange(loaded.value, request.range);
      const chargeError = this.chargeFootprint(`load:${loaded.token}`, value.length, request.runId);
      if (chargeError !== null) throw chargeError;
      const revision = this.commitData(key, footprintSignature(value));
      if (!tail && this.canCacheBars(request, value.map((bar) => ({
        t: bar.time, o: 0, h: 0, l: 0, c: 0, v: bar.totalVolume ?? 0,
      })))) {
        this.put(this.footprintCache, key, value, footprintBytes(value), revision);
        this.budget(request.runId).chargedFootprint.add(`cache:${key}`);
      }
      this.finishTrace(trace, "ready", revision, value.length);
      return value;
    } catch (error) {
      const typed = this.asError(error, key);
      this.failTrace(trace, typed);
      throw typed;
    }
  }

  /** Abort in-flight and queued requests; cached snapshots stay valid. */
  cancelAll(reason = "Data requests cancelled"): void {
    for (const entry of this.inflight.values()) entry.controller.abort();
    for (const waiter of this.queue.splice(0, this.queue.length)) {
      waiter.cancel(reason);
    }
  }

  /**
   * Drop every cached snapshot while preserving the current trace and leaving
   * in-flight requests to settle. Use `clear()` when cancellation is required.
   */
  invalidateCache(): void {
    this.cache.clear();
    this.latestSeries.clear();
    this.ltfCache.clear();
    this.footprintCache.clear();
    this.signatures.clear();
    this.revisions.clear();
    this._revision += 1;
  }

  /** Invalidate every cached snapshot and cancel outstanding requests. */
  clear(): void {
    this.cancelAll("Data gateway cleared");
    this.inflight.clear();
    this.runBudgets.clear();
    this.traceEntries.length = 0;
    this.prefetchBatches.clear();
    this.invalidateCache();
  }

  invalidate(): void {
    this.clear();
  }

  private throwIfAborted(request: StudySeriesRequest, trace: StudyDataTraceEntry): void {
    if (!request.signal?.aborted) return;
    const error = new StudyDataError("aborted", "Data request aborted");
    this.failTrace(trace, error);
    throw error;
  }

  private throwIfInvalidLimit(request: StudySeriesRequest, trace: StudyDataTraceEntry): void {
    const limit = request.range.limit;
    if (limit === undefined || (Number.isInteger(limit) && limit >= 0)) return;
    const error = new StudyDataError("invalid", "Data range limit must be a non-negative integer");
    this.failTrace(trace, error);
    throw error;
  }

  private budget(runId = "default"): RunBudget {
    let budget = this.runBudgets.get(runId);
    if (budget === undefined) {
      budget = {
        loads: 0,
        chargedLoads: new Set(),
        ltfBars: 0,
        footprintBars: 0,
        chargedLtf: new Set(),
        chargedFootprint: new Set(),
      };
      this.runBudgets.set(runId, budget);
      while (this.runBudgets.size > this.options.maxRunBudgets) {
        let pruned = false;
        for (const id of this.runBudgets.keys()) {
          if (id === runId) continue;
          const active = [...this.inflight.values()].some((entry) => entry.runs.has(id));
          if (!active) {
            this.runBudgets.delete(id);
            pruned = true;
            break;
          }
        }
        if (!pruned) break;
      }
    }
    return budget;
  }

  private chargeLtf(key: string, bars: number, runId?: string): StudyDataError | null {
    const budget = this.budget(runId);
    if (budget.chargedLtf.has(key)) return null;
    if (budget.ltfBars + bars > this.options.maxLtfBars) {
      return new StudyDataError("budget", "Lower-timeframe run budget exceeded", key);
    }
    budget.chargedLtf.add(key);
    budget.ltfBars += bars;
    return null;
  }

  private chargeFootprint(key: string, bars: number, runId?: string): StudyDataError | null {
    const budget = this.budget(runId);
    if (budget.chargedFootprint.has(key)) return null;
    if (budget.footprintBars + bars > this.options.maxFootprintBars) {
      return new StudyDataError("budget", "Footprint run budget exceeded", key);
    }
    budget.chargedFootprint.add(key);
    budget.footprintBars += bars;
    return null;
  }

  /**
   * Read snapshots only when the host has asserted a closed boundary and the
   * request's exclusive upper bound falls inside it. Open-ended and limit-only
   * requests are always live and never read a closed snapshot.
   */
  private canReadCache(request: StudySeriesRequest): boolean {
    const closedThrough = this.options.closedThrough?.();
    if (closedThrough === undefined) return false;
    if (request.range.to === undefined) return false;
    return request.range.to <= closedThrough;
  }

  /** Cache only raw bars whose entire interval is inside the closed boundary. */
  private canCacheBars(request: StudySeriesRequest, bars: readonly Bar[]): boolean {
    if (!this.canReadCache(request)) return false;
    const step = timeframeStepMs(request.timeframe);
    if (step === null) return false;
    const closedThrough = this.options.closedThrough?.();
    if (closedThrough === undefined) return false;
    return bars.every((bar) => bar.t + step <= closedThrough);
  }

  /**
   * Charge new loads, not cache hits. Shared in-flight loads are charged once;
   * later tail reloads with the same key are charged again.
   */
  /**
   * Reserve a new load slot and token synchronously, before provider work.
   * Failed loads still consume the reservation.
   */
  private reserveLoad(runId?: string): { token: number } | { error: StudyDataError } {
    const budget = this.budget(runId);
    if (budget.loads >= this.options.maxRequestsPerRun) {
      return { error: new StudyDataError("budget", "Data request budget exceeded") };
    }
    const token = ++this.loadOrdinal;
    budget.loads += 1;
    budget.chargedLoads.add(`load:${token}`);
    return { token };
  }

  /** Charge a joining run once for an already-reserved load token. */
  private chargeLoad(runId: string, token: number): StudyDataError | null {
    const budget = this.budget(runId);
    const key = `load:${token}`;
    if (budget.chargedLoads.has(key)) return null;
    if (budget.loads >= this.options.maxRequestsPerRun) {
      return new StudyDataError("budget", "Data request budget exceeded", key);
    }
    budget.chargedLoads.add(key);
    budget.loads += 1;
    return null;
  }

  private loadDeduped<T>(
    key: string,
    request: StudySeriesRequest,
    load: (request: StudySeriesRequest) => Promise<T>,
    runId: string,
    reservedToken?: number,
  ): Promise<{ value: T; token: number }> {
    const existing = this.inflight.get(key) as Inflight<T> | undefined;
    if (existing !== undefined) {
      existing.runs.add(runId);
      return this.awaitInflight(existing, request.signal).then((value) => ({
        value,
        token: existing.token,
      }));
    }

    const controller = new AbortController();
    const entry: Inflight<T> = {
      promise: Promise.resolve() as unknown as Promise<T>,
      controller,
      waiters: 0,
      token: reservedToken ?? ++this.loadOrdinal,
      runs: new Set([runId]),
    };
    this.inflight.set(key, entry as Inflight<unknown>);
    const internalRequest: StudySeriesRequest = { ...request, signal: controller.signal };
    entry.promise = this.startLoad(internalRequest, controller, load);
    void entry.promise.then(
      () => this.removeInflight(key, entry),
      () => this.removeInflight(key, entry),
    );
    return this.awaitInflight(entry, request.signal).then((value) => ({
      value,
      token: entry.token,
    }));
  }

  private startLoad<T>(
    request: StudySeriesRequest,
    controller: AbortController,
    load: (request: StudySeriesRequest) => Promise<T>,
  ): Promise<T> {
    let acquired = false;
    const deadline = this.options.timeoutMs > 0 ? Date.now() + this.options.timeoutMs : null;
    if (this.activeLoads < this.options.maxConcurrent) {
      this.activeLoads += 1;
      acquired = true;
    }

    const execute = (): Promise<T> => {
      try {
        return load(request);
      } catch (error) {
        return Promise.reject(error);
      }
    };

    if (acquired) {
      return this.withTimeout(execute(), controller, request.symbol).finally(() => {
        this.release();
      });
    }

    const result = this.acquire(controller.signal).then(() => {
      acquired = true;
      if (deadline !== null && Date.now() >= deadline) {
        throw new StudyDataError(
          "timeout",
          `Data request timed out: ${request.symbol}`,
          request.symbol,
        );
      }
      return execute();
    });
    return this.withTimeout(result, controller, request.symbol).finally(() => {
      if (acquired) this.release();
    });
  }

  private awaitInflight<T>(entry: Inflight<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      if (entry.waiters === 0) entry.controller.abort();
      return Promise.reject(new StudyDataError("aborted", "Data request aborted"));
    }
    entry.waiters += 1;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = (): void => {
        signal?.removeEventListener("abort", onAbort);
      };
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        entry.waiters = Math.max(0, entry.waiters - 1);
        cleanup();
        fn();
      };
      const onAbort = (): void => {
        if (settled) return;
        if (entry.waiters <= 1) entry.controller.abort();
        finish(() => reject(new StudyDataError("aborted", "Data request aborted")));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      entry.promise.then(
        (value) => finish(() => resolve(value)),
        (error: unknown) => finish(() => reject(error)),
      );
    });
  }

  private withTimeout<T>(
    promise: Promise<T>,
    controller: AbortController,
    label: string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        controller.signal.removeEventListener("abort", onAbort);
        fn();
      };
      if (this.options.timeoutMs > 0) {
        timer = setTimeout(() => {
          finish(() => reject(new StudyDataError("timeout", `Data request timed out: ${label}`, label)));
          controller.abort();
        }, this.options.timeoutMs);
      }
      const onAbort = (): void => {
        finish(() => reject(new StudyDataError("aborted", "Data request aborted", label)));
      };
      controller.signal.addEventListener("abort", onAbort, { once: true });
      promise.then(
        (value) => finish(() => resolve(value)),
        (error: unknown) => finish(() => reject(error)),
      );
    });
  }

  private acquire(signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.reject(new StudyDataError("aborted", "Data request aborted"));
    }
    return new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        signal.removeEventListener("abort", onAbort);
      };
      const cancel = (reason: string): void => {
        const index = this.queue.indexOf(waiter);
        if (index >= 0) this.queue.splice(index, 1);
        cleanup();
        reject(new StudyDataError("aborted", reason));
      };
      const waiter: QueueWaiter = {
        signal,
        resolve: () => {
          this.activeLoads += 1;
          cleanup();
          resolve();
        },
        cancel,
      };
      const onAbort = (): void => {
        cancel("Data request aborted");
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.queue.push(waiter);
    });
  }

  private release(): void {
    this.activeLoads = Math.max(0, this.activeLoads - 1);
    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next.signal?.aborted) {
        next.cancel("Data request aborted");
        continue;
      }
      next.resolve();
      return;
    }
  }

  private removeInflight<T>(key: string, entry: Inflight<T>): void {
    if (this.inflight.get(key) === (entry as Inflight<unknown>)) {
      this.inflight.delete(key);
    }
  }

  private commitData(key: string, signature: string): string {
    const previous = this.signatures.get(key);
    let revision = this.revisions.get(key);
    if (revision === undefined || previous !== signature) {
      this._revision += 1;
      revision = `data-${this._revision}`;
      this.signatures.set(key, signature);
      this.revisions.set(key, revision);
      this.trimRevisionMaps();
    }
    return revision;
  }

  private trimRevisionMaps(): void {
    if (this.revisions.size <= 1_024) return;
    const excess = this.revisions.size - 1_024;
    const keys = this.revisions.keys();
    for (let index = 0; index < excess; index += 1) {
      const next = keys.next();
      if (next.done) break;
      this.revisions.delete(next.value);
      this.signatures.delete(next.value);
    }
  }

  private put<T>(
    cache: Map<string, CacheEntry<T>>,
    key: string,
    value: T,
    bytes: number,
    revision: string,
  ): void {
    if (bytes > this.options.maxBytes) return;
    if (!this.makeRoomFor(bytes, cache, key)) return;
    cache.set(key, {
      value,
      revision,
      bytes,
      lastUsed: ++this.accessOrdinal,
    });
    this.enforceEntryLimit();
  }

  /**
   * Evict least-recently-used entries across every cache class until the
   * incoming replacement fits under the byte cap. Returns false when even an
   * empty cache cannot hold the incoming value.
   */
  private makeRoomFor<T>(
    bytes: number,
    cache: Map<string, CacheEntry<T>>,
    key: string,
  ): boolean {
    let total = this.totalBytes() - (cache.get(key)?.bytes ?? 0);
    while (total + bytes > this.options.maxBytes) {
      let oldestKey: string | null = null;
      let oldestUsed = Infinity;
      let oldestCache: Map<string, CacheEntry<unknown>> | null = null;
      for (const entries of [this.cache, this.ltfCache, this.footprintCache] as const) {
        for (const [entryKey, entry] of entries) {
          if (entries === cache && entryKey === key) continue;
          if (entry.lastUsed < oldestUsed) {
            oldestUsed = entry.lastUsed;
            oldestKey = entryKey;
            oldestCache = entries as unknown as Map<string, CacheEntry<unknown>>;
          }
        }
      }
      if (oldestKey === null || oldestCache === null) return false;
      const evicted = oldestCache.get(oldestKey);
      if (evicted === undefined) return false;
      total -= evicted.bytes;
      oldestCache.delete(oldestKey);
    }
    return true;
  }

  private touch<T>(entry: CacheEntry<T>): void {
    entry.lastUsed = ++this.accessOrdinal;
  }

  private totalBytes(): number {
    let total = 0;
    for (const entry of this.cache.values()) total += entry.bytes;
    for (const entry of this.ltfCache.values()) total += entry.bytes;
    for (const entry of this.footprintCache.values()) total += entry.bytes;
    return total;
  }

  private enforceEntryLimit(): void {
    while (this.entryCount() > this.options.maxEntries) {
      let oldestKey: string | null = null;
      let oldestUsed = Infinity;
      let oldestCache: Map<string, CacheEntry<unknown>> | null = null;
      for (const [cache, entries] of [
        [this.cache, this.cache],
        [this.ltfCache, this.ltfCache],
        [this.footprintCache, this.footprintCache],
      ] as const) {
        for (const [key, entry] of entries) {
          if (entry.lastUsed < oldestUsed) {
            oldestUsed = entry.lastUsed;
            oldestKey = key;
            oldestCache = cache as unknown as Map<string, CacheEntry<unknown>>;
          }
        }
      }
      if (oldestKey === null || oldestCache === null) break;
      oldestCache.delete(oldestKey);
    }
  }

  private entryCount(): number {
    return this.cache.size + this.ltfCache.size + this.footprintCache.size;
  }

  private startTrace(kind: TraceKind, request: StudySeriesRequest): StudyDataTraceEntry {
    const entry: StudyDataTraceEntry = {
      id: `data-${++this.requestOrdinal}`,
      kind,
      status: "pending",
      mode: request.mode ?? this.traceMode,
      symbol: request.symbol,
      timeframe: formatTimeframe(request.timeframe),
      range: { ...request.range },
      ...(request.range.session !== undefined ? { session: request.range.session } : {}),
      ...(request.range.adjustments !== undefined ? { adjustments: request.range.adjustments } : {}),
      ...(request.fields !== undefined ? { fields: [...request.fields] } : {}),
      ...(request.purpose !== undefined ? { purpose: request.purpose } : {}),
      ...(request.alignment !== undefined ? { alignment: request.alignment } : {}),
      ...(request.computationTimeframe !== undefined
        ? { computationTimeframe: request.computationTimeframe }
        : {}),
      ...(request.waitForClose !== undefined ? { waitForClose: request.waitForClose } : {}),
    };
    this.traceEntries.push(entry);
    if (request.traceGroup !== undefined) {
      const batch = this.prefetchBatches.get(request.traceGroup);
      if (batch !== undefined) batch.push(entry);
    }
    return entry;
  }

  private finishTrace(
    entry: StudyDataTraceEntry,
    status: "ready" | "partial",
    revision: string,
    barCount: number,
  ): void {
    entry.status = status;
    entry.revision = revision;
    entry.barCount = barCount;
  }

  private failTrace(entry: StudyDataTraceEntry, error: StudyDataError): void {
    entry.status = "error";
    entry.barCount = 0;
    entry.error = error.message;
  }

  private asError(error: unknown, key: string): StudyDataError {
    if (error instanceof StudyDataError) return error;
    return new StudyDataError(
      "provider",
      error instanceof Error ? error.message : String(error),
      key,
      error,
    );
  }
}

/** Canonical request key. Field order never changes the key. */
export function seriesKey(request: StudySeriesRequest): string {
  return JSON.stringify([
    request.provider?.trim() ?? "",
    request.symbol.trim(),
    formatTimeframe(request.timeframe),
    request.range.from ?? null,
    request.range.to ?? null,
    request.range.limit ?? null,
    request.range.session ?? null,
    request.range.adjustments ?? null,
    request.fields ? [...request.fields].sort() : null,
  ]);
}

/**
 * Build prefetch requests from declarations. Primary/chart requests are
 * skipped: the engine always receives the canonical primary snapshot.
 */
export function planRequirement(
  requirement: StudyDataRequirement,
  options: StudyDataPrefetchOptions = {},
): StudySeriesRequest | null {
  const selectorsAreCanonical = requirement.provider === undefined
    && requirement.session === undefined
    && requirement.adjustments === undefined
    && requirement.fields === undefined;
  let timeframe: Timeframe;
  if (requirement.timeframe === "chart") {
    if (options.primaryTimeframe === undefined) return null;
    timeframe = options.primaryTimeframe;
  } else {
    timeframe = requirement.timeframe;
  }
  const symbol = requirement.symbol === "chart" || requirement.symbol.length === 0
    ? options.primarySymbol ?? requirement.symbol
    : requirement.symbol;
  if (
    options.primaryTimeframe !== undefined
    && options.primarySymbol !== undefined
    && symbol === options.primarySymbol
    && timeframeEquals(timeframe, options.primaryTimeframe)
    && selectorsAreCanonical
    && (requirement.kind === undefined || requirement.kind === "series")
  ) {
    return null;
  }

  const primaryBars = options.primaryBars ?? [];
  const primaryLast = primaryBars[primaryBars.length - 1];
  const primaryFirst = primaryBars[0];
  const primaryStep = primaryBars.length > 1 && primaryLast !== undefined && primaryFirst !== undefined
    ? Math.max(1, primaryLast.t - primaryBars[primaryBars.length - 2]!.t)
    : options.primaryTimeframe !== undefined
      ? planningStepMs(options.primaryTimeframe) ?? 0
      : 0;
  const step = planningStepMs(timeframe) ?? primaryStep;
  const monthPad = timeframeUnit(timeframe) === "M" ? step : 0;
  const calendarSlack = options.calendarSlackMs
    ?? (step >= 86_400_000 ? 7 * 86_400_000 : step >= 3_600_000 ? 2 * 86_400_000 : 0);
  const extraBars = Math.max(
    0,
    options.extraBars
      ?? (requirement.alignment?.completedOnly === false ? 0 : 1)
      + (requirement.alignment?.historySlackBars ?? 0),
  );
  const to = requirement.to
    ?? options.to
    ?? (primaryLast !== undefined ? primaryLast.t + (primaryStep || step) : undefined);
  const primarySpan = primaryFirst !== undefined && primaryLast !== undefined
    ? Math.max(0, primaryLast.t + (primaryStep || step) - primaryFirst.t)
    : 0;

  let from = requirement.from ?? options.from;
  let limit: number | undefined;
  const lookback = requirement.lookback ?? 0;
  const warmup = requirement.warmup ?? 0;
  if (primaryBars.length === 0 && requirement.lookback !== undefined) {
    limit = requirement.lookback + warmup + extraBars;
  }
  if (from === undefined && step > 0) {
    if (primaryFirst !== undefined) {
      const anchor = requirement.alignment?.historyAnchor ?? "first";
      from = anchor === "latest" && to !== undefined
        ? to - primarySpan - (lookback + warmup + extraBars) * step - calendarSlack - monthPad
        : primaryFirst.t - (lookback + warmup + extraBars) * step - calendarSlack - monthPad;
    } else if (to !== undefined) {
      from = to - (lookback + warmup + extraBars) * step - calendarSlack - monthPad;
    }
  }

  return {
    ...(requirement.provider !== undefined ? { provider: requirement.provider } : {}),
    symbol,
    timeframe,
    ...(options.runId !== undefined ? { runId: options.runId } : {}),
    range: {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(requirement.session !== undefined ? { session: requirement.session } : {}),
      ...(requirement.adjustments !== undefined ? { adjustments: requirement.adjustments } : {}),
    },
    ...(requirement.fields !== undefined ? { fields: requirement.fields } : {}),
    ...(requirement.purpose !== undefined ? { purpose: requirement.purpose } : { purpose: requirement.key }),
    mode: "prefetch",
    ...(requirement.alignment !== undefined
      ? { alignment: alignmentSummary(requirement.alignment) }
      : {}),
  };
}

/**
 * A live tail has a lower bound and no fixed upper bound. A bounded historical
 * window is cacheable even though it has a lower bound.
 */
function isTailRequest(range: StudyDataRange): boolean {
  return range.from !== undefined && range.to === undefined;
}

function planningStepMs(timeframe: Timeframe): number | null {
  const fixed = timeframeStepMs(timeframe);
  if (fixed !== null) return fixed;
  if (timeframeUnit(timeframe) === "M") {
    const amount = timeframeAmount(timeframe) ?? 1;
    return amount * 31 * 86_400_000;
  }
  return null;
}

function selectBarRange(bars: readonly Bar[], range: StudyDataRange): readonly Bar[] {
  let selected = bars;
  if (range.from !== undefined) selected = selected.filter((bar) => bar.t >= range.from!);
  if (range.to !== undefined) selected = selected.filter((bar) => bar.t < range.to!);
  const limit = validatedLimit(range.limit);
  if (limit !== null) selected = limit === 0 ? [] : selected.slice(-limit);
  return selected;
}

function selectLowerTimeframeRange(
  series: LowerTimeframeSeries,
  range: StudyDataRange,
): LowerTimeframeSeries {
  const bars = selectBarRange(series.bars, range);
  if (series.buckets === undefined) return { ...series, bars };
  const first = bars[0]?.t;
  const last = bars[bars.length - 1]?.t;
  return {
    ...series,
    bars,
    buckets: first === undefined || last === undefined
      ? []
      : series.buckets.filter((bucket) =>
        bucket.to > first
        && bucket.from <= last
        && (range.from === undefined || bucket.primaryTime >= range.from)
        && (range.to === undefined || bucket.primaryTime < range.to),
      ),
  };
}

function selectFootprintRange(
  bars: readonly FootprintBar[],
  range: StudyDataRange,
): readonly FootprintBar[] {
  let selected = bars;
  if (range.from !== undefined) selected = selected.filter((bar) => bar.time >= range.from!);
  if (range.to !== undefined) selected = selected.filter((bar) => bar.time < range.to!);
  const limit = validatedLimit(range.limit);
  if (limit !== null) selected = limit === 0 ? [] : selected.slice(-limit);
  return selected;
}

function validatedLimit(limit: number | undefined): number | null {
  if (limit === undefined) return null;
  if (!Number.isInteger(limit) || limit < 0) {
    throw new StudyDataError("invalid", "Data range limit must be a non-negative integer");
  }
  return limit;
}

function dataSignature(
  bars: readonly Bar[],
  buckets?: LowerTimeframeSeries["buckets"],
): string {
  let hash = 2166136261;
  for (const bar of bars) {
    hash = mixNumber(hash, bar.t);
    hash = mixNumber(hash, bar.o);
    hash = mixNumber(hash, bar.h);
    hash = mixNumber(hash, bar.l);
    hash = mixNumber(hash, bar.c);
    hash = mixNumber(hash, bar.v);
  }
  hash = mixToken(hash, buckets === undefined ? "b:u" : `b:${buckets.length}`);
  if (buckets !== undefined) {
    for (const bucket of buckets) {
      hash = mixNumber(hash, bucket.primaryTime);
      hash = mixNumber(hash, bucket.from);
      hash = mixNumber(hash, bucket.to);
    }
  }
  return `${bars.length}:${hash >>> 0}`;
}

function footprintBytes(bars: readonly FootprintBar[]): number {
  return bars.reduce((total, bar) => total + 32 + bar.levels.length * 24, 0);
}

function footprintSignature(bars: readonly FootprintBar[]): string {
  let hash = 2166136261;
  for (const bar of bars) {
    hash = mixToken(hash, "bar");
    hash = mixNumber(hash, bar.time);
    hash = mixOptionalNumber(hash, bar.totalVolume);
    hash = mixToken(hash, `levels:${bar.levels.length}`);
    for (const level of bar.levels) {
      hash = mixToken(hash, "level");
      hash = mixNumber(hash, level.price);
      hash = mixOptionalNumber(hash, level.bid);
      hash = mixOptionalNumber(hash, level.ask);
      hash = mixOptionalNumber(hash, level.volume);
    }
  }
  return `${bars.length}:${hash >>> 0}`;
}

function mixNumber(hash: number, value: number): number {
  return mixToken(hash, String(value));
}

function mixOptionalNumber(hash: number, value: number | undefined): number {
  if (value === undefined) return mixToken(hash, "u");
  return mixToken(hash, `n${value}`);
}

/** Delimited token so adjacent numeric fields cannot concatenate ambiguously. */
function mixToken(hash: number, text: string): number {
  hash ^= 0x1f;
  hash = Math.imul(hash, 16777619);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= 0x1e;
  return Math.imul(hash, 16777619);
}
