/** Study evaluation, validation, graph ordering, and worker transport seam. */

import type { StudyConfigWarning, StudyContext, StudyDefinition, StudyError, StudyEvaluation, StudyInstance, StudyPlotResult, StudyRuntimeResult, StudyRuntime, StudyRuntimeInput } from "./study-types.js";
import { effectiveStudyConfig } from "./study-types.js";
import { StudyRegistry, nativeStudyRuntime, studyRegistry } from "./study-definitions.js";
import { formatTimeframe } from "./timeframe.js";
import type { Bar, SessionInfo, SymbolInfo, Timeframe, VisibleRange } from "./types.js";

function validateInputs(definition: StudyDefinition, instance: StudyInstance): string | null {
  for (const schema of definition.inputs) {
    const value = instance.inputs[schema.id];
    if (schema.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) return `${schema.label} must be a finite number`;
      if (schema.min != null && value < schema.min) return `${schema.label} must be at least ${schema.min}`;
      if (schema.max != null && value > schema.max) return `${schema.label} must be at most ${schema.max}`;
    }
    if (schema.type === "boolean" && typeof value !== "boolean") return `${schema.label} must be boolean`;
    if (schema.type === "enum" && schema.options && !schema.options.includes(String(value))) {
      return `${schema.label} must be one of ${schema.options.join(", ")}`;
    }
  }
  return null;
}

export interface StudyEngineOptions {
  registry?: StudyRegistry;
  runtime?: StudyRuntime;
  /** Maximum cached evaluations; LRU eviction. */
  cacheSize?: number;
}

interface StudyCacheEntry {
  key: string;
  evaluation: StudyEvaluation;
}

export interface StudyCacheStats {
  size: number;
  hits: number;
  misses: number;
  evictions: number;
}

interface LastStudyEvaluation {
  baseKey: string;
  barsLength: number;
  firstBar: Bar;
  secondLastBar: Bar | null;
  lastBar: Bar;
  evaluation: StudyEvaluation;
}

export class StudyEngine {
  readonly registry: StudyRegistry;
  readonly runtime: StudyRuntime;
  readonly cacheSize: number;
  private readonly _cache = new Map<string, StudyCacheEntry>();
  private readonly _last = new Map<string, LastStudyEvaluation>();
  private _hits = 0;
  private _misses = 0;
  private _evictions = 0;

  constructor(options: StudyEngineOptions = {}) {
    this.registry = options.registry ?? studyRegistry;
    this.runtime = options.runtime ?? nativeStudyRuntime;
    this.cacheSize = Math.max(0, options.cacheSize ?? 256);
  }

  evaluate(instances: readonly StudyInstance[], context: StudyContext, signal?: AbortSignal): StudyEvaluation[] {
    return instances.map((instance) => this.evaluateOne(instance, context, signal));
  }

  evaluateOne(instance: StudyInstance, context: StudyContext, signal?: AbortSignal): StudyEvaluation {
    const definition = this.registry.get(instance.type);
    if (!definition) {
      return {
        instance,
        definition: placeholderDefinition(instance.type),
        result: { plots: {} },
        error: { studyId: instance.id, code: "not-found", message: `Unknown study type ${instance.type}` },
        warning: null,
        durationMs: 0,
      };
    }
    const defaults: Record<string, StudyInstance["inputs"][string]> = {};
    for (const schema of definition.inputs) defaults[schema.id] = schema.default;
    const inputs = { ...defaults, ...instance.inputs };
    const normalizedInstance = { ...instance, inputs };
    const validation = validateInputs(definition, normalizedInstance);
    if (validation) {
      return {
        instance,
        definition,
        result: { plots: {} },
        error: { studyId: instance.id, code: "invalid-input", message: validation },
        warning: null,
        durationMs: 0,
      };
    }
    const baseKey = this._baseTailKey(instance, definition, inputs, context);
    const previous = this._last.get(instance.id);
    if (previous && previous.baseKey === baseKey) {
      const tail = this._tryTail(instance, definition, inputs, context, previous);
      if (tail) {
        this._rememberLast(instance, baseKey, context, tail);
        return tail;
      }
    }
    const cacheKey = this._cacheKey(instance, definition, inputs, context);
    if (this.cacheSize > 0) {
      const cached = this._cache.get(cacheKey);
      if (cached) {
        this._hits += 1;
        this._cache.delete(cacheKey);
        this._cache.set(cacheKey, cached);
        const evaluation = { ...cached.evaluation, instance };
        this._rememberLast(instance, baseKey, context, evaluation);
        return evaluation;
      }
    }
    if (this.cacheSize > 0) this._misses += 1;
    const input: StudyRuntimeInput = {
      bars: context.bars,
      symbol: context.symbol,
      timeframe: context.timeframe,
      session: context.session,
      visible: context.visible,
      inputs,
    };
    const start = performance.now();
    try {
      const executed: StudyRuntimeResult = this.runtime.execute(definition, input, signal);
      const evaluation: StudyEvaluation = {
        instance,
        definition,
        result: normalizeResult(executed.result, context.bars.length),
        error: null,
        warning: effectiveStudyConfig(instance, definition).warnings[0] ?? null,
        durationMs: executed.meta.durationMs,
      };
      this._remember(cacheKey, evaluation);
      this._rememberLast(instance, baseKey, context, evaluation);
      return evaluation;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const evaluation: StudyEvaluation = {
        instance,
        definition,
        result: { plots: {} },
        error: { studyId: instance.id, code: "calculate", message },
        warning: effectiveStudyConfig(instance, definition).warnings[0] ?? null,
        durationMs: performance.now() - start,
      };
      this._remember(cacheKey, evaluation);
      return evaluation;
    }
  }

  clearCache(): void {
    this._cache.clear();
    this._last.clear();
    this._hits = 0;
    this._misses = 0;
    this._evictions = 0;
  }

  cacheStats(): StudyCacheStats {
    return { size: this._cache.size, hits: this._hits, misses: this._misses, evictions: this._evictions };
  }

  private _baseTailKey(
    instance: StudyInstance,
    definition: StudyDefinition,
    inputs: StudyInstance["inputs"],
    context: StudyContext,
  ): string {
    return [
      instance.id,
      instance.type,
      definition.id,
      definition.version ?? "1",
      JSON.stringify(inputs),
      context.symbol.symbol,
      formatTimeframe(context.timeframe),
      context.session.timezone,
      definition.viewportDependency ?? "none",
    ].join("|");
  }

  private _tryTail(
    instance: StudyInstance,
    definition: StudyDefinition,
    inputs: StudyInstance["inputs"],
    context: StudyContext,
    previous: LastStudyEvaluation,
  ): StudyEvaluation | null {
    if (!definition.tailLookback) return null;
    if ((definition.viewportDependency ?? "none") !== "none") return null;
    const mutation = context.dataMutation;
    if (mutation === "none" || mutation === "reset") return null;
    if (previous.evaluation.error) return null;
    if (hasNonSeries(previous.evaluation.result)) return null;
    const bars = context.bars;
    const previousLength = previous.barsLength;
    if (!bars.length || previousLength < 2) return null;
    let append: boolean;
    if (mutation === "append" && bars.length !== previousLength + 1) return null;
    if (mutation === "replace" && bars.length !== previousLength) return null;
    if (bars.length === previousLength + 1) {
      if (!sameBar(bars[0], previous.firstBar) || !sameBar(bars[previousLength - 1], previous.lastBar)) return null;
      append = true;
    } else if (bars.length === previousLength) {
      if (!sameBar(bars[0], previous.firstBar)) return null;
      if (previousLength >= 2 && !sameBar(bars[previousLength - 2], previous.secondLastBar)) return null;
      append = false;
    } else {
      return null;
    }
    let lookback = 0;
    try {
      lookback = Math.trunc(definition.tailLookback(inputs));
    } catch {
      return null;
    }
    if (!Number.isFinite(lookback) || lookback < 1) return null;
    const suffixLength = Math.min(bars.length, lookback + 2);
    if (suffixLength >= bars.length) return null;
    const suffixBars = bars.slice(bars.length - suffixLength);
    const suffixContext: StudyContext = {
      ...context,
      bars: suffixBars,
      visible: { from: 0, to: suffixLength - 1 },
    };
    const runtimeInput: StudyRuntimeInput = {
      bars: suffixBars,
      symbol: context.symbol,
      timeframe: context.timeframe,
      session: context.session,
      visible: suffixContext.visible,
      inputs,
    };
    const start = performance.now();
    try {
      const executed = this.runtime.execute(definition, runtimeInput);
      const normalized = normalizeResult(executed.result, suffixLength);
      if (hasNonSeries(normalized)) return null;
      const result = mergeTailResult(previous.evaluation.result, normalized, append, previousLength);
      if (!result) return null;
      return {
        instance,
        definition,
        result,
        error: null,
        warning: effectiveStudyConfig(instance, definition).warnings[0] ?? null,
        durationMs: executed.meta.durationMs || performance.now() - start,
      };
    } catch {
      return null;
    }
  }

  private _rememberLast(
    instance: StudyInstance,
    baseKey: string,
    context: StudyContext,
    evaluation: StudyEvaluation,
  ): void {
    const bars = context.bars;
    const last = bars[bars.length - 1];
    const first = bars[0];
    if (!first || !last) return;
    this._last.set(instance.id, {
      baseKey,
      barsLength: bars.length,
      firstBar: { ...first },
      secondLastBar: bars.length > 1 ? { ...bars[bars.length - 2]! } : null,
      lastBar: { ...last },
      evaluation,
    });
  }

  private _remember(key: string, evaluation: StudyEvaluation): void {
    if (this.cacheSize <= 0) return;
    if (this._cache.has(key)) this._cache.delete(key);
    this._cache.set(key, { key, evaluation });
    while (this._cache.size > this.cacheSize) {
      const oldest = this._cache.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this._cache.delete(oldest);
      this._evictions += 1;
    }
  }

  private _cacheKey(
    instance: StudyInstance,
    definition: StudyDefinition,
    inputs: StudyInstance["inputs"],
    context: StudyContext,
  ): string {
    const last = context.bars[context.bars.length - 1];
    const first = context.bars[0];
    const dependency = definition.viewportDependency ?? "none";
    const viewportKey =
      dependency === "visible-range"
        ? `${context.visible.from}:${context.visible.to}`
        : dependency === "anchor"
          ? `${context.visible.from}`
          : "";
    return [
      instance.id,
      definition.id,
      definition.version ?? "1",
      JSON.stringify(inputs),
      context.revision ?? "",
      context.symbol.symbol,
      formatTimeframe(context.timeframe),
      viewportKey,
      context.bars.length,
      first?.t ?? "",
      last?.t ?? "",
      last?.c ?? "",
      context.session.timezone,
    ].join("|");
  }
}

const PLOT_SERIES_FIELDS = [
  "values",
  "colors",
  "dashes",
  "texts",
  "open",
  "high",
  "low",
  "close",
  "bodyColors",
  "wickColors",
  "borderColors",
] as const;

function sameBar(a: Bar | undefined, b: Bar | null): boolean {
  if (!a || !b) return false;
  return a.t === b.t && a.o === b.o && a.h === b.h && a.l === b.l && a.c === b.c && a.v === b.v;
}

function hasNonSeries(result: StudyRuntimeResult["result"]): boolean {
  return !!(
    result.fills?.length ||
    result.markers?.length ||
    result.levels?.length ||
    result.bands?.length ||
    result.profile ||
    result.drawings?.length
  );
}

function mergeTailResult(
  previous: StudyRuntimeResult["result"],
  tail: StudyRuntimeResult["result"],
  append: boolean,
  previousLength: number,
): StudyRuntimeResult["result"] | null {
  const plots: StudyRuntimeResult["result"]["plots"] = {};
  for (const [id, previousPlot] of Object.entries(previous.plots)) {
    const tailPlot = tail.plots[id];
    if (!tailPlot) return null;
    const next: StudyPlotResult = { values: [] };
    for (const field of PLOT_SERIES_FIELDS) {
      const previousSeries = previousPlot[field];
      const tailSeries = tailPlot[field];
      if (previousSeries === undefined) {
        if (tailSeries !== undefined) return null;
        continue;
      }
      if (previousSeries.length !== previousLength) return null;
      const series = [...previousSeries] as NonNullable<StudyPlotResult[typeof field]>;
      const lastValue = tailSeries?.length ? tailSeries[tailSeries.length - 1] : null;
      if (append) (series as unknown[]).push(lastValue);
      else if (series.length) (series as unknown[])[series.length - 1] = lastValue;
      (next as unknown as Record<string, unknown>)[field] = series;
    }
    plots[id] = next;
  }
  for (const id of Object.keys(tail.plots)) {
    if (!(id in previous.plots)) return null;
  }
  return { ...previous, plots };
}

function placeholderDefinition(id: string): StudyDefinition {
  return {
    id,
    name: id,
    shortName: id.toUpperCase(),
    category: "custom",
    inputs: [],
    plots: [],
    pane: "main",
    scale: "price",
    warmup: 0,
    calculate: () => ({ plots: {} }),
  };
}

function normalizedSeries<T>(series: readonly T[] | undefined, length: number): T[] | undefined {
  return Array.isArray(series) ? series.slice(0, length) : undefined;
}

function normalizeResult(result: StudyRuntimeResult["result"], length: number): StudyRuntimeResult["result"] {
  const plots: StudyRuntimeResult["result"]["plots"] = {};
  for (const [id, plot] of Object.entries(result.plots)) {
    const values = normalizedSeries(plot.values, length);
    const colors = normalizedSeries(plot.colors, length);
    const dashes = normalizedSeries(plot.dashes, length);
    const texts = normalizedSeries(plot.texts, length);
    const open = normalizedSeries(plot.open, length);
    const high = normalizedSeries(plot.high, length);
    const low = normalizedSeries(plot.low, length);
    const close = normalizedSeries(plot.close, length);
    const bodyColors = normalizedSeries(plot.bodyColors, length);
    const wickColors = normalizedSeries(plot.wickColors, length);
    const borderColors = normalizedSeries(plot.borderColors, length);
    plots[id] = {
      values: values ?? [],
      ...(colors ? { colors } : {}),
      ...(dashes ? { dashes } : {}),
      ...(texts ? { texts } : {}),
      ...(open ? { open } : {}),
      ...(high ? { high } : {}),
      ...(low ? { low } : {}),
      ...(close ? { close } : {}),
      ...(bodyColors ? { bodyColors } : {}),
      ...(wickColors ? { wickColors } : {}),
      ...(borderColors ? { borderColors } : {}),
    };
  }
  return { ...result, plots };
}

/** Topological ordering for study instances that declare built-in dependencies. */
export class StudyGraph {
  private readonly registry: StudyRegistry;

  constructor(registry: StudyRegistry = studyRegistry) {
    this.registry = registry;
  }

  order(instances: readonly StudyInstance[]): StudyInstance[] {
    const byType = new Map<string, StudyInstance>();
    for (const instance of instances) {
      if (!byType.has(instance.type)) byType.set(instance.type, instance);
    }
    const visited = new Set<string>();
    const visiting = new Set<string>();
    const ordered: StudyInstance[] = [];
    const visit = (instance: StudyInstance): void => {
      if (visited.has(instance.id)) return;
      if (visiting.has(instance.id)) return;
      visiting.add(instance.id);
      const definition = this.registry.get(instance.type);
      for (const dependency of definition?.requires ?? []) {
        const dependencyInstance = byType.get(dependency);
        if (dependencyInstance) visit(dependencyInstance);
      }
      visiting.delete(instance.id);
      visited.add(instance.id);
      ordered.push(instance);
    };
    for (const instance of instances) visit(instance);
    return ordered;
  }
}

export type StudyWorkerDefinition = Omit<StudyDefinition, "calculate">;

export interface StudyWorkerRequest {
  requestId: string;
  /** Chart-local instance id; the worker uses it for deterministic errors. */
  studyId: string;
  type: string;
  inputs: StudyInstance["inputs"];
  /** Host-authored JavaScript source, evaluated inside the worker. */
  source?: string;
  /** Serializable definition metadata for a source-backed study. */
  definition?: StudyWorkerDefinition;
  context: {
    symbol: SymbolInfo;
    timeframe: Timeframe;
    session: SessionInfo;
    visible: VisibleRange;
    bars: Bar[];
    revision?: number | string;
  };
}

export interface StudyWorkerResponse {
  requestId: string;
  result?: StudyRuntimeResult;
  error?: StudyError;
  warning?: StudyConfigWarning | null;
}

export interface WorkerLike {
  postMessage(message: StudyWorkerRequest): void;
  terminate?(): void;
  addEventListener?(type: "message", listener: (event: { data: StudyWorkerResponse }) => void): void;
}

/**
 * Worker transport that falls back to the native runtime when no worker is
 * supplied. The worker protocol is deliberately plain data so the eventual
 * runtime can be swapped without changing rendering or legend code.
 */
export interface StudyWorkerClientOptions {
  /** Maximum time to wait for a worker response. */
  timeoutMs?: number;
}

interface PendingStudyRequest {
  requestId: string;
  instance: StudyInstance;
  resolve: (evaluation: StudyEvaluation) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  cleanup: () => void;
}

function workerErrorEvaluation(
  instance: StudyInstance,
  definition: StudyDefinition,
  code: StudyError["code"],
  message: string,
): StudyEvaluation {
  return {
    instance,
    definition,
    result: { plots: {} },
    error: { studyId: instance.id, code, message },
    warning: null,
    durationMs: 0,
  };
}

export class StudyWorkerClient {
  private readonly worker: WorkerLike | null;
  private readonly engine: StudyEngine;
  private readonly timeoutMs: number;
  private readonly pending = new Map<string, PendingStudyRequest>();
  private readonly byInstance = new Map<string, string>();
  private sequence = 0;

  constructor(worker: WorkerLike | null = null, engine = new StudyEngine(), options: StudyWorkerClientOptions = {}) {
    this.worker = worker;
    this.engine = engine;
    this.timeoutMs = Math.max(1, options.timeoutMs ?? 10_000);
    if (worker) {
      if (worker.addEventListener) {
        worker.addEventListener("message", (event) => this.resolve(event.data));
      } else {
        const target = worker as WorkerLike & {
          onmessage?: ((event: { data: StudyWorkerResponse }) => void) | null;
        };
        if ("onmessage" in target) target.onmessage = (event) => this.resolve(event.data);
      }
    }
  }

  execute(instance: StudyInstance, context: StudyContext, signal?: AbortSignal): Promise<StudyEvaluation> {
    if (!this.worker) return Promise.resolve(this.engine.evaluateOne(instance, context));
    if (signal?.aborted) return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
    const previous = this.byInstance.get(instance.id);
    if (previous) this.cancelRequest(previous, "superseded");
    const requestId = `${instance.id}:${++this.sequence}`;
    return new Promise<StudyEvaluation>((resolve, reject) => {
      const definition = this.engine.registry.get(instance.type) ?? placeholderDefinition(instance.type);
      const onAbort = (): void => this.cancelRequest(requestId, "aborted");
      const timer = setTimeout(() => {
        const pending = this.pending.get(requestId);
        if (!pending) return;
        this.forget(pending);
        pending.resolve(workerErrorEvaluation(instance, definition, "timeout", `Study worker timed out after ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      this.pending.set(requestId, { requestId, instance, resolve, reject, timer, cleanup });
      this.byInstance.set(instance.id, requestId);
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const definition = this.engine.registry.get(instance.type);
        const { calculate: _calculate, ...workerDefinition } = definition ?? {};
        this.worker?.postMessage({
          requestId,
          studyId: instance.id,
          type: instance.type,
          inputs: instance.inputs,
          ...(definition?.source
            ? { source: definition.source, definition: workerDefinition as StudyWorkerDefinition }
            : {}),
          context: {
            symbol: context.symbol,
            timeframe: context.timeframe,
            session: context.session,
            visible: context.visible,
            bars: [...context.bars],
            revision: context.revision,
          },
        });
      } catch (error) {
        const pending = this.pending.get(requestId);
        if (!pending) return;
        this.forget(pending);
        pending.resolve(workerErrorEvaluation(instance, definition, "calculate", error instanceof Error ? error.message : String(error)));
      }
    });
  }

  cancel(instanceId: string): boolean {
    const requestId = this.byInstance.get(instanceId);
    if (!requestId) return false;
    this.cancelRequest(requestId, "cancelled");
    return true;
  }

  private resolve(response: StudyWorkerResponse): void {
    const pending = this.pending.get(response.requestId);
    if (!pending) return;
    this.forget(pending);
    const definition = this.engine.registry.get(pending.instance.type) ?? placeholderDefinition(pending.instance.type);
    if (response.result) {
      pending.resolve({
        instance: pending.instance,
        definition,
        result: response.result.result,
        error: response.error ?? null,
        warning: response.warning ?? studyWarningFor(pending.instance, definition),
        durationMs: response.result.meta.durationMs,
      });
      return;
    }
    pending.resolve({
      instance: pending.instance,
      definition,
      result: { plots: {} },
      error: response.error ?? { studyId: pending.instance.id, code: "calculate", message: "Worker failed" },
      warning: response.warning ?? studyWarningFor(pending.instance, definition),
      durationMs: 0,
    });
  }

  private cancelRequest(requestId: string, reason: "superseded" | "aborted" | "cancelled"): void {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    this.forget(pending);
    const message =
      reason === "superseded"
        ? "Study request superseded"
        : reason === "aborted"
          ? "The operation was aborted."
          : "Study request cancelled";
    pending.reject(new DOMException(message, "AbortError"));
  }

  private forget(pending: PendingStudyRequest): void {
    this.pending.delete(pending.requestId);
    if (this.byInstance.get(pending.instance.id) === pending.requestId) this.byInstance.delete(pending.instance.id);
    pending.cleanup();
  }

  dispose(): void {
    for (const pending of [...this.pending.values()]) {
      this.forget(pending);
      pending.reject(new DOMException("Study worker disposed.", "AbortError"));
    }
    this.worker?.terminate?.();
  }
}

function studyWarningFor(instance: StudyInstance, definition: StudyDefinition): StudyEvaluation["warning"] {
  return effectiveStudyConfig(instance, definition).warnings[0] ?? null;
}
