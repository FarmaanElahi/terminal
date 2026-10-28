import type { Bar } from "../../core/types.js";
import type {
  EngineAlert,
  EngineWarning,
  ScriptTrade,
} from "../../core/ports/ScriptingEngine.js";
import { asNumber, asString } from "./utils.js";

export interface PinePlotPoint {
  time: number;
  value: number | number[] | boolean | null;
  options?: Record<string, unknown>;
}

export interface PinePlot {
  key: string;
  title?: string;
  style?: string;
  options: Record<string, unknown>;
  data: PinePlotPoint[];
  plot1?: string;
  plot2?: string;
}

export interface PineMeta {
  title: string;
  overlay: boolean;
  shorttitle?: string;
  precision?: number;
  format?: string;
}

export interface PineRun {
  meta: PineMeta;
  plots: PinePlot[];
  alerts: EngineAlert[];
  warnings: EngineWarning[];
  trades?: ScriptTrade[];
}

interface RawContext {
  fullContext?: RawContext;
  plots?: Record<string, RawPlot | undefined>;
  indicator?: Record<string, unknown>;
  strategy?: {
    config?: Record<string, unknown>;
    closedtrades?: unknown[];
    opentrades?: unknown[];
  };
  alerts?: unknown[];
  warnings?: unknown[];
}

interface RawPlot {
  title?: unknown;
  options?: Record<string, unknown>;
  data?: PinePlotPoint[];
  plot1?: unknown;
  plot2?: unknown;
}

function asBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value && typeof value === "object" && Array.isArray((value as { data?: unknown[] }).data)) {
    const series = value as { data: unknown[]; offset?: number };
    return asBool(series.data[series.offset ?? 0]);
  }
  return undefined;
}

function dedupeByTime(data: PinePlotPoint[]): PinePlotPoint[] {
  const last = new Map<number, number>();
  let duplicate = false;
  for (let index = 0; index < data.length; index += 1) {
    const point = data[index];
    if (!point) continue;
    const time = point.time;
    if (last.has(time)) duplicate = true;
    last.set(time, index);
  }
  if (!duplicate) return data;
  const keep = new Set(last.values());
  return data.filter((_, index) => keep.has(index));
}

export function declarationExecuted(ctx: unknown): boolean {
  const raw = (ctx ?? {}) as RawContext;
  const root = raw.fullContext ?? raw;
  return Object.keys({ ...root.indicator, ...root.strategy?.config }).length > 0;
}

export function normalizeContext(ctx: unknown): PineRun {
  const raw = (ctx ?? {}) as RawContext;
  const root = raw.fullContext ?? raw;
  const declared: Record<string, unknown> = { ...root.indicator, ...root.strategy?.config };
  const meta: PineMeta = {
    title: asString(declared.title) ?? "Indicator",
    overlay: asBool(declared.overlay) ?? false,
    ...(asNumber(declared.precision) !== undefined ? { precision: asNumber(declared.precision) } : {}),
    ...(asString(declared.shorttitle) !== undefined ? { shorttitle: asString(declared.shorttitle) } : {}),
    ...(asString(declared.format) !== undefined ? { format: asString(declared.format) } : {}),
  };

  const plots: PinePlot[] = Object.entries(root.plots ?? {}).map(([key, value]) => {
    const plot = value ?? {};
    const options = plot.options ?? {};
    return {
      key,
      ...(asString(plot.title) !== undefined ? { title: asString(plot.title) } : {}),
      ...(asString(options.style) !== undefined ? { style: asString(options.style) } : {}),
      options,
      data: Array.isArray(plot.data) ? dedupeByTime(plot.data) : [],
      ...(asString(plot.plot1) ?? asString(options.plot1)
        ? { plot1: asString(plot.plot1) ?? asString(options.plot1) }
        : {}),
      ...(asString(plot.plot2) ?? asString(options.plot2)
        ? { plot2: asString(plot.plot2) ?? asString(options.plot2) }
        : {}),
    };
  });

  const alerts = (root.alerts ?? []).map((item, index) => {
    const alert = (item ?? {}) as Record<string, unknown>;
    const time = asNumber(alert.time) ?? 0;
    const message = String(alert.message ?? "");
    return {
      id: String(alert.id ?? "") || `pine-alert:${index}:${time}:${message}`,
      message,
      ...(asString(alert.title) !== undefined ? { title: asString(alert.title) } : {}),
      time,
      barIndex: asNumber(alert.bar_index) ?? 0,
      ...(asString(alert.freq) !== undefined ? { freq: asString(alert.freq) } : {}),
    };
  });
  const warnings = (root.warnings ?? []).map((item) => {
    const warning = (item ?? {}) as Record<string, unknown>;
    return {
      message: String(warning.message ?? ""),
      ...(asString(warning.method) !== undefined ? { method: asString(warning.method) } : {}),
      bar: asNumber(warning.bar) ?? 0,
    };
  });
  const trades = root.strategy ? mapTrades(root.strategy) : [];
  return {
    meta,
    plots,
    alerts,
    warnings,
    ...(trades.length ? { trades } : {}),
  };
}

function mapTrades(strategy: NonNullable<RawContext["strategy"]>): ScriptTrade[] {
  const out: ScriptTrade[] = [];
  for (const raw of [
    ...(Array.isArray(strategy.closedtrades) ? strategy.closedtrades : []),
    ...(Array.isArray(strategy.opentrades) ? strategy.opentrades : []),
  ]) {
    const trade = (raw ?? {}) as Record<string, unknown>;
    const entryTime = asNumber(trade.entry_time);
    const entryPrice = asNumber(trade.entry_price);
    const size = asNumber(trade.size);
    if (entryTime === undefined || entryPrice === undefined || size === undefined || size === 0) continue;
    const exitTime = asNumber(trade.exit_time);
    const exitPrice = asNumber(trade.exit_price);
    out.push({
      entryTime,
      entryPrice,
      side: size > 0 ? "long" : "short",
      qty: Math.abs(size),
      ...(exitTime !== undefined && exitPrice !== undefined ? { exitTime, exitPrice } : {}),
      ...(asNumber(trade.profit) !== undefined ? { pnl: asNumber(trade.profit) } : {}),
    });
  }
  return out;
}

/** True when a Pine display string includes the pane surface. */
export function displayIncludesPane(value: unknown): boolean {
  if (typeof value !== "string") return true;
  if (value.includes("none")) return false;
  if (value.includes("all")) return true;
  return value.includes("pane");
}

export function dataWindowIncludes(value: unknown): boolean {
  if (typeof value !== "string") return true;
  if (value.includes("none")) return false;
  if (value.includes("all")) return true;
  return value.includes("data_window");
}

export function barIndexForTime(bars: readonly Bar[], time: number): number {
  let low = 0;
  let high = bars.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const bar = bars[middle];
    if (!bar) break;
    const value = bar.t;
    if (value === time) return middle;
    if (value < time) low = middle + 1;
    else high = middle - 1;
  }
  if (!bars.length) return -1;
  return Math.max(0, Math.min(bars.length - 1, low));
}

export function barCoordinate(
  bars: readonly Bar[],
  x: number,
  xloc: unknown,
): number {
  const text = String(xloc ?? "").toLowerCase();
  if (text.includes("time") || text === "bt" || text === "bar_time") {
    const lastIndex = bars.length - 1;
    const last = bars[lastIndex];
    if (!last) return -1;
    // Pine allows drawing coordinates in the future. A bar-time request
    // beyond the last bar is projected onto the inferred bar interval so it
    // remains renderable instead of clamping back onto the last candle.
    if (x > last.t) {
      const previous = bars[lastIndex - 1];
      const interval = previous && last.t > previous.t ? last.t - previous.t : 60_000;
      return lastIndex + Math.max(0, Math.round((x - last.t) / interval));
    }
    return barIndexForTime(bars, x);
  }
  if (Number.isFinite(x)) return Math.round(x);
  return -1;
}
