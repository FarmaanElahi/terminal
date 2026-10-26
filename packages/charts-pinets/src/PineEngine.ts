/**
 * PineTS adapter for Atlas's ScriptingEngine port.
 *
 * This package is intentionally separate from @terminal/charts. It owns the
 * AGPL PineTS dependency and never leaks PineTS into the chart core.
 */

import { PineTS, Indicator } from "pinets";
import { timeframeStepMs } from "@terminal/charts/core";
import type {
  EngineCapabilities,
  EngineContextSnapshot,
  EngineWarning,
  ExecutionHandlers,
  ExecutionMarket,
  ExecutionRequest,
  ExecutionSession,
  FetchLowerTimeframe,
  FetchSeries,
  FootprintBar as HostFootprintBar,
  InputSchema,
  Inputs,
  InputValue,
  PreparedScript,
  ScriptingEngine,
  ScriptReference,
  ScriptStrategyState,
  ScriptTrade,
  VisibleBarRange,
} from "@terminal/charts/core";
import type { Bar, StudyInputSchema, StudySchema } from "@terminal/charts/core";
import { declarationExecuted, normalizeContext, type PineRun } from "./pine/normalize.js";
import { toStudyScene } from "./pine/scene.js";
import { sceneToPineStudyOutput } from "./pine/output.js";
import { linkerFor, resolveLibraries, type PineLibraryResolver } from "./pine/libraries.js";
import type { FootprintBar, FootprintSource } from "./footprints.js";
import { asBoolean, asNumber, asObject, asString } from "./pine/utils.js";

export interface PineSource {
  source: string;
  revision?: string;
  libraries?: Record<string, string>;
}

export type PineSourceResolver = (reference: ScriptReference) => Promise<PineSource>;

export interface PineEngineOptions {
  sourceResolver: PineSourceResolver;
  /** Optional host source resolver for `import user/library/version` statements. */
  importResolver?: PineLibraryResolver;
  /** Optional host order-flow source for `request.footprint()`. */
  footprints?: FootprintSource;
  /** Live provider poll interval. Defaults to 1000 ms. */
  streamIntervalMs?: number;
}

interface PineToken {
  source: string;
  revision?: string;
  libraries?: Record<string, string>;
}

const PINE_COLORS: Record<string, string> = {
  aqua: "#00BCD4", black: "#363A45", blue: "#2196F3", fuchsia: "#E040FB",
  gray: "#787B86", green: "#4CAF50", lime: "#00E676", maroon: "#880E4F",
  navy: "#311B92", olive: "#808000", orange: "#FF9800", purple: "#9C27B0",
  red: "#F23645", silver: "#B2B5BE", teal: "#089981", white: "#FFFFFF", yellow: "#FDD835",
};

function resolveColor(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const match = /^color\.([a-z]+)$/i.exec(value.trim());
  return match ? PINE_COLORS[match[1]!.toLowerCase()] ?? value : value;
}

function timeframeId(timeframe: unknown): string {
  return typeof timeframe === "string" ? timeframe : JSON.stringify(timeframe);
}

function pineTimeframeStepMs(timeframe: string): number | null {
  const trimmed = timeframe.trim();
  if (/^[0-9]+$/.test(trimmed)) return Number(trimmed) * 60_000;
  return timeframeStepMs(timeframe as never);
}

function isLowerTimeframe(target: string, chart: string): boolean {
  const targetMs = pineTimeframeStepMs(target);
  const chartMs = pineTimeframeStepMs(chart);
  return targetMs !== null && chartMs !== null && targetMs < chartMs;
}

function footprintSourceFor(
  request: ExecutionRequest,
  fallback: FootprintSource | undefined,
): FootprintSource | undefined {
  if (request.fetchFootprint === undefined) return fallback;
  return async (symbol, timeframe, range) => {
    const bars = await request.fetchFootprint!(symbol, timeframe, {
      from: range.from,
      to: range.to,
      limit: range.limit,
    });
    return bars.map(toPineFootprint);
  };
}

function toPineFootprint(bar: HostFootprintBar): FootprintBar {
  return {
    openTime: bar.time,
    levels: bar.levels.map((level) => ({
      price: level.price,
      buyVolume: level.ask ?? level.volume ?? 0,
      sellVolume: level.bid ?? level.volume ?? 0,
    })),
    ...(bar.totalVolume !== undefined ? { totalVolume: bar.totalVolume } : {}),
  };
}

/** Syminfo for the chart or a requested secondary symbol. */
function symbolInfoFor(market: ExecutionMarket, ticker?: string): Record<string, unknown> {
  const info = market.symbolInfo;
  const primary = info?.symbol ?? market.symbol;
  const raw = ticker ?? primary;
  const plain = raw.split(";")[0] ?? raw;
  const symbol = plain.includes(":") ? plain.split(":").pop()! : plain;
  const secondary = !!symbol && symbol !== primary;
  return {
    ...(info ?? {}),
    ticker: secondary ? symbol : primary,
    tickerid: secondary ? symbol : (info?.symbol ?? primary),
    ...(secondary ? { main_tickerid: symbol, description: symbol, prefix: "", root: symbol } : {}),
    description: secondary ? symbol : (info?.name ?? primary),
    prefix: secondary ? "" : (info?.exchange ?? ""),
    type: info?.type ?? "equity",
    currency: info?.currency ?? "USD",
    timezone: "UTC",
    session: info?.session ?? "regular",
    mintick: 0.01,
    minmove: 1,
    pointvalue: 1,
    pricescale: 100,
  };
}

function klines(bars: readonly Bar[], timeframe?: string): Array<Record<string, number>> {
  const step = timeframe ? timeframeStepMs(timeframe as never) : null;
  return bars.map((bar) => ({
    openTime: bar.t,
    open: bar.o,
    high: bar.h,
    low: bar.l,
    close: bar.c,
    volume: bar.v,
    ...(step != null ? { closeTime: bar.t + step } : {}),
  }));
}

function neutralInputType(type: string): InputSchema["type"] {
  switch (type) {
    case "int": return "int";
    case "float": return "float";
    case "bool": return "bool";
    case "source": return "source";
    case "color": return "color";
    case "price": return "price";
    case "time": return "time";
    case "session": return "session";
    case "timeframe": return "timeframe";
    case "symbol": return "symbol";
    case "text_area": return "text_area";
    default: return "string";
  }
}

function nativeInputType(type: string): StudyInputSchema["type"] {
  switch (type) {
    case "int":
    case "float":
      return "number";
    case "bool":
      return "boolean";
    case "source":
      return "source";
    case "color":
      return "color";
    case "timeframe":
      return "timeframe";
    case "symbol":
      return "symbol";
    default:
      return "enum";
  }
}

function inputValue(value: unknown, type: InputSchema["type"]): InputValue {
  const resolved = resolveColor(value);
  if (type === "bool") return Boolean(resolved);
  if (type === "int" || type === "float" || type === "price" || type === "time") {
    return typeof resolved === "number" ? resolved : Number(resolved) || 0;
  }
  return typeof resolved === "string" ? resolved : resolved == null ? "" : String(resolved);
}

function neutralInput(meta: Record<string, unknown>, index: number): InputSchema {
  const type = neutralInputType(String(meta.type ?? "string"));
  return {
    key: asString(meta.varId) ?? asString(meta.title) ?? `input${index}`,
    title: asString(meta.title) ?? asString(meta.varId) ?? `Input ${index + 1}`,
    type,
    defval: inputValue(meta.defval, type),
    ...(asNumber(meta.minval) !== undefined ? { min: asNumber(meta.minval) } : {}),
    ...(asNumber(meta.maxval) !== undefined ? { max: asNumber(meta.maxval) } : {}),
    ...(asNumber(meta.step) !== undefined ? { step: asNumber(meta.step) } : {}),
    ...(Array.isArray(meta.options) ? { options: meta.options.map(String) } : {}),
    ...(asString(meta.group) !== undefined ? { group: asString(meta.group) } : {}),
    ...(asString(meta.inline) !== undefined ? { inline: asString(meta.inline) } : {}),
    ...(asString(meta.tooltip) !== undefined ? { tooltip: asString(meta.tooltip) } : {}),
  };
}

function nativeInput(meta: Record<string, unknown>, index: number): StudyInputSchema {
  const type = neutralInputType(String(meta.type ?? "string"));
  return {
    id: asString(meta.varId) ?? asString(meta.title) ?? `input${index}`,
    label: asString(meta.title) ?? asString(meta.varId) ?? `Input ${index + 1}`,
    type: nativeInputType(type),
    default: inputValue(meta.defval, type),
    ...(asNumber(meta.minval) !== undefined ? { min: asNumber(meta.minval) } : {}),
    ...(asNumber(meta.maxval) !== undefined ? { max: asNumber(meta.maxval) } : {}),
    ...(asNumber(meta.step) !== undefined ? { step: asNumber(meta.step) } : {}),
    ...(Array.isArray(meta.options) ? { options: meta.options.map(String) } : {}),
  };
}

function propsSchema(ind: Indicator): InputSchema[] {
  const raw = ind.getPropsMeta?.() ?? [];
  return raw
    .filter((prop) => prop.mutable && prop.name)
    .map((prop) => {
      const type = neutralInputType(String(prop.type ?? "string"));
      return {
        key: prop.name!,
        title: prop.name!.replace(/_/g, " ").replace(/^./, (char) => char.toUpperCase()),
        type,
        defval: inputValue(prop.defval, type),
        ...(asNumber(prop.minval) !== undefined ? { min: asNumber(prop.minval) } : {}),
        ...(asNumber(prop.maxval) !== undefined ? { max: asNumber(prop.maxval) } : {}),
        ...(Array.isArray(prop.options) ? { options: prop.options.map(String) } : {}),
      };
    });
}

function applyInputs(ind: Indicator, inputs: Inputs): void {
  for (const meta of ind.getInputsMeta() as unknown as Record<string, unknown>[]) {
    const key = asString(meta.varId) ?? asString(meta.title);
    if (key && inputs[key] !== undefined) ind.input[key] = inputs[key];
  }
}

function applyProps(ind: Indicator, props: Inputs): void {
  for (const [key, value] of Object.entries(props)) {
    try {
      ind.prop[key] = value;
    } catch {
      // A stale or out-of-range prop must not kill the run.
    }
  }
}

function defaultInputs(inputs: readonly InputSchema[]): Inputs {
  const values: Inputs = {};
  for (const input of inputs) values[input.key] = input.defval;
  return values;
}

function mergedInputs(inputs: readonly InputSchema[], overrides: Inputs | undefined): Inputs {
  const values = defaultInputs(inputs);
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (inputs.some((input) => input.key === key)) values[key] = value;
  }
  return values;
}

function contextSnapshot(
  ctx: unknown,
  bars: readonly Bar[],
  meta: PreparedScript["meta"],
  phase: EngineContextSnapshot["phase"],
  stopped: boolean,
): EngineContextSnapshot {
  const raw = asObject(ctx);
  const root = asObject(raw.fullContext ?? raw);
  const run = normalizeContext(ctx);
  const plots: EngineContextSnapshot["plots"] = {};
  for (const plot of run.plots) {
    if (plot.key.startsWith("__")) continue;
    plots[plot.key] = plot.data.map((point) => ({
      time: point.time,
      value: typeof point.value === "number" || typeof point.value === "boolean" || Array.isArray(point.value) ? point.value : null,
    }));
  }
  const variables: Record<string, unknown> = {};
  for (const bucket of [root.const, root.var, root.let]) {
    if (!bucket || typeof bucket !== "object") continue;
    for (const [key, value] of Object.entries(bucket as Record<string, unknown>)) {
      if (key.startsWith("_")) continue;
      const name = key.replace(/^glb\d+_/, "");
      const series = value as { data?: unknown[]; offset?: number };
      const current = Array.isArray(series?.data)
        ? series.data[Math.max(0, series.data.length - 1 - (series.offset ?? 0))]
        : value;
      if (current === undefined || current === null) continue;
      variables[name] = typeof current === "object" ? null : current;
    }
  }
  const strategyRaw = asObject(root.strategy);
  const strategy: ScriptStrategyState | undefined = Object.keys(strategyRaw).length
    ? {
        ...(asNumber(strategyRaw.position_size) !== undefined
          ? { position: asNumber(strategyRaw.position_size)! > 0 ? "long" : asNumber(strategyRaw.position_size)! < 0 ? "short" : "flat" }
          : {}),
        ...(asNumber(strategyRaw.equity) !== undefined ? { equity: asNumber(strategyRaw.equity) } : {}),
        ...(asNumber(strategyRaw.openprofit) !== undefined ? { openPnl: asNumber(strategyRaw.openprofit) } : {}),
        ...(asNumber(strategyRaw.netprofit) !== undefined ? { netPnl: asNumber(strategyRaw.netprofit) } : {}),
        ...(asNumber(strategyRaw.wintrades) !== undefined ? { wins: asNumber(strategyRaw.wintrades) } : {}),
        ...(asNumber(strategyRaw.losstrades) !== undefined ? { losses: asNumber(strategyRaw.losstrades) } : {}),
      }
    : undefined;
  return {
    language: "pine",
    phase: stopped ? "idle" : phase,
    barIndex: asNumber(root.idx) ?? Math.max(-1, bars.length - 1),
    meta,
    plots,
    variables,
    ...(strategy ? { strategy } : {}),
    ...(run.trades ? { trades: run.trades } : {}),
    warnings: run.warnings,
  };
}


interface LiveStreamHandle {
  stop(): void;
  markDirty(): void;
  setVisibleRange(left: number, right: number): void;
  lastCtx(): unknown;
}

function indicatorMeta(normalized: PineRun, prepared: PreparedScript): {
  title: string;
  shorttitle: string;
  overlay: boolean;
  precision?: number;
  format?: string;
} {
  const title = normalized.meta.title || prepared.meta.title;
  const runtimeShorttitle = normalized.meta.shorttitle;
  const shorttitle = runtimeShorttitle &&
    runtimeShorttitle.length > 0 &&
    runtimeShorttitle !== prepared.reference.scriptId &&
    runtimeShorttitle !== prepared.meta.title
    ? runtimeShorttitle
    : title;
  return {
    title,
    shorttitle,
    // The declaration is authoritative for pane placement. Runtime context can
    // omit/coerce the flag, so never downgrade a declared overlay script.
    overlay: normalized.meta.overlay || prepared.meta.overlay,
    ...(normalized.meta.precision !== undefined ? { precision: normalized.meta.precision } : {}),
    ...(normalized.meta.format !== undefined ? { format: normalized.meta.format } : {}),
  };
}

function draftFromRun(
  normalized: PineRun,
  prepared: PreparedScript,
  bars: readonly Bar[],
): { output: ReturnType<typeof sceneToPineStudyOutput>["output"]; meta: ReturnType<typeof indicatorMeta>; warnings: string[] } {
  const scene = toStudyScene(normalized, prepared, bars);
  const converted = sceneToPineStudyOutput(scene, prepared, bars, normalized, {
    completeness: "complete",
  });
  const meta = indicatorMeta(normalized, prepared);
  converted.output.meta = {
    ...converted.output.meta,
    title: meta.title,
    shortTitle: meta.shorttitle,
    overlay: meta.overlay,
    ...(meta.precision !== undefined ? { precision: meta.precision } : {}),
    ...(meta.format !== undefined ? { format: meta.format } : {}),
  };
  return {
    output: converted.output,
    meta,
    warnings: converted.warnings,
  };
}

function draftFromContext(
  ctx: unknown,
  prepared: PreparedScript,
  bars: readonly Bar[],
  onDraft?: (draft: ReturnType<typeof sceneToPineStudyOutput>["output"]) => void,
  onOutputWarning?: (warning: string) => void,
): ReturnType<typeof draftFromRun> | null {
  if (!declarationExecuted(ctx)) return null;
  const normalized = normalizeContext(ctx);
  const converted = draftFromRun(normalized, prepared, bars);
  onDraft?.(converted.output);
  for (const warning of converted.warnings) onOutputWarning?.(warning);
  return converted;
}

function liveProvider(
  getBars: () => readonly Bar[],
  getMarket: () => ExecutionMarket,
  fetchSeries: FetchSeries | undefined,
  fetchLowerTimeframe: FetchLowerTimeframe | undefined,
  footprints: FootprintSource | undefined,
): {
  markDirty(): void;
  getMarketData(ticker: string, timeframe: string, limit?: number, sDate?: number, eDate?: number): Promise<unknown[]>;
  getSymbolInfo(ticker?: string): Promise<Record<string, unknown>>;
} {
  let dirty = false;
  let lastKey = "";
  return {
    markDirty: () => {
      dirty = true;
    },
    getMarketData: async (ticker, tf, limit, sDate, eDate) => {
      const market = getMarket();
      const chartTimeframe = timeframeId(market.timeframe);
      const isChart = (!ticker || ticker === market.symbol) && (!tf || tf === chartTimeframe);
      if (!isChart) {
        if (!ticker || !tf) return [];
        if (fetchLowerTimeframe && isLowerTimeframe(tf, chartTimeframe)) {
          const series = await fetchLowerTimeframe(ticker, tf, { from: sDate, to: eDate, limit });
          return klines(series.bars, tf);
        }
        if (!fetchSeries) return [];
        const bars = await fetchSeries(ticker, tf as never, { from: sDate, to: eDate, limit });
        return klines(bars, tf);
      }
      const data = klines(getBars(), chartTimeframe);
      if (sDate == null) return data;
      const tail = data.filter((point) => (point.openTime ?? 0) >= sDate);
      const last = tail[tail.length - 1];
      const signature = last
        ? `${tail.length}|${last.openTime}|${last.open}|${last.high}|${last.low}|${last.close}|${last.volume}`
        : "";
      if (!dirty && signature === lastKey) return [];
      dirty = false;
      lastKey = signature;
      return tail;
    },
    getSymbolInfo: async (ticker) => symbolInfoFor(getMarket(), ticker),
    ...(footprints
      ? {
          getFootprintData: async (
            symbol?: string,
            tf?: string,
            limit?: number,
            startDate?: number,
            endDate?: number,
          ) => footprints((symbol ?? getMarket().symbol).split(";")[0]!, tf ?? timeframeId(getMarket().timeframe), {
            from: startDate,
            to: endDate,
            limit,
          }),
        }
      : {}),
  };
}

function openLiveStream(options: {
  prepared: PreparedScript;
  inputs: Inputs;
  props: Inputs;
  getBars: () => readonly Bar[];
  getMarket: () => ExecutionMarket;
  fetchSeries: FetchSeries | undefined;
  fetchLowerTimeframe: FetchLowerTimeframe | undefined;
  footprints: FootprintSource | undefined;
  visibleRange: VisibleBarRange | undefined;
  intervalMs: number;
  onOutput?: ExecutionHandlers["onOutput"];
  onAlert: ExecutionHandlers["onAlert"];
  onWarning: ExecutionHandlers["onWarning"];
  onError: ExecutionHandlers["onError"];
}): LiveStreamHandle {
  const initialBars = options.getBars();
  // Pass overrides through the constructor: imported enum options are only
  // known after PineTS resolves libraries, which happens inside the stream.
  const ind = new Indicator((options.prepared.token as PineToken).source, options.inputs);
  applyProps(ind, options.props);
  const provider = liveProvider(
    options.getBars,
    options.getMarket,
    options.fetchSeries,
    options.fetchLowerTimeframe,
    options.footprints,
  );
  const market = options.getMarket();
  const pine = new PineTS(
    provider as never,
    market.symbol,
    timeframeId(market.timeframe),
    Math.max(1, initialBars.length),
  );
  const libraries = (options.prepared.token as PineToken).libraries;
  if (libraries) pine.setImportResolver(linkerFor(libraries));
  if (options.visibleRange) pine.setVisibleRange(options.visibleRange.left, options.visibleRange.right);
  let stopped = false;
  let lastCtx: unknown = null;
  let alertSequence = 0;
  // PineTS's live stream polls the provider. The provider returns only the tail
  // and dedupes unchanged bars, so quiet polls cost no script execution.
  const stream = pine.stream(ind, {
    live: true,
    interval: options.intervalMs,
    pageSize: Math.max(1, initialBars.length),
  });
  stream.on("data", (ctx: unknown) => {
    if (stopped) return;
    lastCtx = ctx;
    try {
      draftFromContext(
        ctx,
        options.prepared,
        options.getBars(),
        options.onOutput,
        (message) => options.onWarning?.({ message, method: "pine-plots", bar: 0 }),
      );
    } catch (error) {
      options.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  });
  stream.on("alert", (rawAlert: unknown) => {
    const alert = asObject(rawAlert);
    const time = asNumber(alert.time) ?? Date.now();
    const message = String(alert.message ?? "");
    options.onAlert?.({
      id: String(alert.id ?? "") || `pine-alert:live:${alertSequence++}:${time}:${message}`,
      message,
      ...(asString(alert.title) !== undefined ? { title: asString(alert.title) } : {}),
      time,
      barIndex: asNumber(alert.bar_index) ?? 0,
      ...(asString(alert.freq) !== undefined ? { freq: asString(alert.freq) } : {}),
    });
  });
  stream.on("warning", (warning: unknown) => options.onWarning?.(warning as never));
  stream.on("error", (error: unknown) => options.onError?.(error instanceof Error ? error : new Error(String(error))));
  return {
    stop: () => {
      stopped = true;
      stream.stop();
    },
    markDirty: () => provider.markDirty(),
    setVisibleRange: (left, right) => {
      pine.setVisibleRange(left, right);
      provider.markDirty();
    },
    lastCtx: () => lastCtx,
  };
}

export class PineEngine implements ScriptingEngine {
  readonly language = "pine";
  readonly capabilities: EngineCapabilities = {
    streaming: true,
    visibleRange: true,
    inputs: true,
    props: true,
  };

  private readonly preparedCache = new Map<string, Promise<PreparedScript>>();
  private readonly streamIntervalMs: number;

  constructor(private readonly options: PineEngineOptions) {
    this.streamIntervalMs = Math.max(16, options.streamIntervalMs ?? 1000);
  }

  async prepare(reference: ScriptReference, _instanceId: string): Promise<PreparedScript> {
    const key = `${reference.engine}|${reference.scriptId}|${reference.revision ?? ""}`;
    const cached = this.preparedCache.get(key);
    if (cached) return cached;
    const request = this.prepareSource(reference);
    this.preparedCache.set(key, request);
    try {
      return await request;
    } catch (error) {
      this.preparedCache.delete(key);
      throw error;
    }
  }

  private async prepareSource(reference: ScriptReference): Promise<PreparedScript> {
    const resolved = await this.options.sourceResolver(reference);
    const libraries = resolved.libraries ?? await resolveLibraries(resolved.source, this.options.importResolver);
    const ind = new Indicator(resolved.source);
    if (libraries) await ind.resolveImports(linkerFor(libraries));
    const inputMeta = (ind.getInputsMeta() as unknown as Record<string, unknown>[]);
    const inputs = inputMeta.map(neutralInput);
    const nativeInputs = inputMeta.map(nativeInput);
    const props = propsSchema(ind);
    const declared = ind.prop as Record<string, unknown>;
    const declaredTitle = asString(declared.title);
    const declaredShorttitle = asString(declared.shorttitle);
    const title = declaredTitle && declaredTitle.length ? declaredTitle : reference.scriptId;
    const shorttitle = declaredShorttitle && declaredShorttitle.length ? declaredShorttitle : title;
    const overlay = asBoolean(declared.overlay) ?? false;
    const token: PineToken = {
      source: resolved.source,
      ...(resolved.revision !== undefined ? { revision: resolved.revision } : {}),
      ...(libraries ? { libraries } : {}),
    };
    const study: StudySchema = {
      id: reference.scriptId,
      name: title,
      shortName: shorttitle,
      category: "custom",
      inputs: nativeInputs,
      plots: [],
      pane: overlay ? "main" : "separate",
      scale: "price",
      warmup: 0,
      viewportDependency: ind.usesVisibleRange() ? "visible-range" : "none",
    };
    return {
      language: this.language,
      reference: { ...reference, ...(resolved.revision !== undefined ? { revision: resolved.revision } : {}) },
      inputs,
      ...(props.length ? { props } : {}),
      meta: {
        title,
        shorttitle,
        overlay,
        ...(asNumber(declared.precision) !== undefined ? { precision: asNumber(declared.precision) } : {}),
        ...(asString(declared.format) !== undefined ? { format: asString(declared.format) } : {}),
      },
      reactsToViewport: ind.usesVisibleRange(),
      token,
      study,
    };
  }

  execute(request: ExecutionRequest, handlers: ExecutionHandlers): ExecutionSession {
    const getBars = request.getBars ?? ((): readonly Bar[] => request.bars);
    if (request.mode === "live" && this.capabilities.streaming) {
      let stopped = false;
      let inputs = { ...defaultInputs(request.prepared.inputs), ...(request.inputs ?? {}) };
      let props = { ...(request.props ?? {}) };
      for (const prop of request.prepared.props ?? []) {
        if (props[prop.key] === undefined) props[prop.key] = prop.defval;
      }
      let visibleRange = request.visibleRange;
      let stream: LiveStreamHandle | null = null;
      let started = false;
      let lastMeta = request.prepared.meta;

      const start = (): void => {
        if (stopped) return;
        started = true;
        stream?.stop();
        stream = null;
        if (!getBars().length) {
          // Zero bars: wait for the next bar notification instead of opening a
          // PineTS stream that has no last candle to seed itself from.
          started = false;
          return;
        }
        try {
          stream = openLiveStream({
            prepared: request.prepared,
            inputs,
            props,
            getBars,
            getMarket: () => request.market,
            fetchSeries: request.fetchSeries,
            fetchLowerTimeframe: request.fetchLowerTimeframe,
            footprints: footprintSourceFor(request, this.options.footprints),
            visibleRange,
            intervalMs: this.streamIntervalMs,
            onOutput: (draft) => {
              if (stopped) return;
              lastMeta = {
                title: draft.meta.title,
                shorttitle: draft.meta.shortTitle ?? draft.meta.title,
                overlay: draft.meta.overlay,
              };
              handlers.onOutput?.(draft);
            },
            onAlert: handlers.onAlert,
            onWarning: handlers.onWarning,
            onError: handlers.onError,
          });
        } catch (error) {
          handlers.onError?.(error instanceof Error ? error : new Error(String(error)));
        }
      };

      // Policy: a stream opened over partial history would freeze that prefix.
      // Hold until the chart says history is complete.
      if (request.historyState !== "backfill") start();

      return {
        getContext: async () => {
          const ctx = stream?.lastCtx();
          return ctx == null ? null : contextSnapshot(ctx, getBars(), lastMeta, "streaming", stopped);
        },
        stop: () => {
          stopped = true;
          stream?.stop();
          stream = null;
        },
        update: (nextInputs, nextProps) => {
          inputs = { ...inputs, ...nextInputs };
          if (nextProps) props = { ...props, ...nextProps };
          if (started) start();
        },
        setVisibleRange: (range) => {
          visibleRange = range;
          if (!started) return;
          // Viewport-dependent scripts need a full stream restart because their
          // historical values depend on the window; other scripts only need the
          // provider's next poll to see the new viewport.
          if (request.prepared.reactsToViewport) start();
          else stream?.setVisibleRange(range.left, range.right);
        },
        notifyBars: (reason) => {
          if (stopped) return;
          if (reason === "backfill") return;
          if (reason === "complete") {
            start();
            return;
          }
          if (!started) start();
          else stream?.markDirty();
        },
      };
    }

    let stopped = false;
    let inputs = { ...defaultInputs(request.prepared.inputs), ...(request.inputs ?? {}) };
    let props = { ...(request.props ?? {}) };
    for (const prop of request.prepared.props ?? []) {
      if (props[prop.key] === undefined) props[prop.key] = prop.defval;
    }
    let visibleRange = request.visibleRange;
    let running = false;
    let rerun = false;
    let awaitingHistory = request.historyState === "backfill";
    let lastCtx: unknown = null;
    let lastMeta = request.prepared.meta;

    const run = async (): Promise<void> => {
      if (stopped) return;
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      const started = performance.now();
      const token = request.prepared.token as PineToken;
      const bars = request.getBars?.() ?? request.bars;
      if (!bars.length) {
        running = false;
        handlers.onDone?.();
        return;
      }
      const timeframe = timeframeId(request.market.timeframe);
      const chartSymbol = request.market.symbol;
      const chartKlines = klines(bars, timeframe);
      const footprints = footprintSourceFor(request, this.options.footprints);
      const provider = {
        ...(footprints
          ? {
              getFootprintData: async (
                symbol?: string,
                tf?: string,
                limit?: number,
                startDate?: number,
                endDate?: number,
              ) => footprints((symbol ?? chartSymbol).split(";")[0]!, tf ?? timeframe, {
                from: startDate,
                to: endDate,
                limit,
              }),
            }
          : {}),
        getMarketData: async (symbol?: string, tf?: string, limit?: number, startDate?: number, endDate?: number) => {
          if ((!symbol || symbol === chartSymbol) && (!tf || tf === timeframe)) return chartKlines;
          if (!symbol || !tf) return [];
          if (request.fetchLowerTimeframe && isLowerTimeframe(tf, timeframe)) {
            const series = await request.fetchLowerTimeframe(symbol, tf, {
              from: startDate,
              to: endDate,
              limit,
            });
            return klines(series.bars, tf);
          }
          if (!request.fetchSeries) return [];
          const fetched = await request.fetchSeries(symbol, tf as never, {
            from: startDate,
            to: endDate,
            limit,
          });
          return klines(fetched, tf);
        },
        getSymbolInfo: async (symbol?: string) => symbolInfoFor(request.market, symbol),
      };

      try {
        const ind = new Indicator(token.source);
        if (token.libraries) await ind.resolveImports(linkerFor(token.libraries));
        applyInputs(ind, inputs);
        applyProps(ind, props);
        const pine = new PineTS(provider as never, chartSymbol, timeframe, Math.max(1, chartKlines.length));
        if (token.libraries) pine.setImportResolver(linkerFor(token.libraries));
        if (visibleRange) pine.setVisibleRange(visibleRange.left, visibleRange.right);
        const ctx = await pine.run(ind);
        if (stopped) return;
        lastCtx = ctx;
        if (!declarationExecuted(ctx)) {
          handlers.onDone?.();
          return;
        }
        const normalized: PineRun = normalizeContext(ctx);
        const title = normalized.meta.title || request.prepared.meta.title;
        const runtimeShorttitle = normalized.meta.shorttitle;
        const shorttitle = runtimeShorttitle &&
          runtimeShorttitle.length > 0 &&
          runtimeShorttitle !== request.prepared.reference.scriptId &&
          runtimeShorttitle !== request.prepared.meta.title
          ? runtimeShorttitle
          : title;
        lastMeta = {
          title,
          shorttitle,
          // The declaration is authoritative for pane placement. The runtime
          // context can omit/coerce this flag; a source-level true must not be
          // downgraded to a separate pane by a missing context field.
          overlay: normalized.meta.overlay || request.prepared.meta.overlay,
          ...(normalized.meta.precision !== undefined ? { precision: normalized.meta.precision } : {}),
          ...(normalized.meta.format !== undefined ? { format: normalized.meta.format } : {}),
        };
        const emitted = draftFromRun(normalized, request.prepared, bars);
        lastMeta = emitted.meta;
        const output = { output: emitted.output, warnings: emitted.warnings };
        for (const warning of output.warnings) {
          handlers.onWarning?.({ message: warning, method: "pine-plots", bar: 0 });
        }
        for (const warning of normalized.warnings) handlers.onWarning?.(warning);
        for (const alert of normalized.alerts) handlers.onAlert?.(alert);
        handlers.onOutput?.(output.output);
        handlers.onDone?.();
      } catch (error) {
        if (!stopped) handlers.onError?.(error instanceof Error ? error : new Error(String(error)));
      } finally {
        running = false;
        if (rerun && !stopped) {
          rerun = false;
          void run();
        }
      }
    };

    if (!awaitingHistory) void run();

    return {
      stop: () => {
        stopped = true;
        rerun = false;
      },
      update: (nextInputs, nextProps) => {
        inputs = { ...inputs, ...nextInputs };
        if (nextProps) props = { ...props, ...nextProps };
        if (!awaitingHistory) void run();
      },
      setVisibleRange: (range) => {
        visibleRange = range;
        if (!awaitingHistory && request.prepared.reactsToViewport) void run();
      },
      notifyBars: (reason) => {
        if (awaitingHistory) {
          if (reason === "complete") {
            awaitingHistory = false;
            void run();
          }
          return;
        }
        void run();
      },
      getContext: async (): Promise<EngineContextSnapshot | null> => {
        if (!lastCtx) return null;
        return contextSnapshot(lastCtx, request.getBars?.() ?? request.bars, lastMeta, running ? "computing" : "idle", stopped);
      },
    };
  }
}
