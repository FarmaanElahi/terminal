/**
 * Feed timeframe capabilities.
 *
 * The feed owns the product source of truth: which intervals it can serve
 * directly, whether arbitrary intervals can be resampled from a base source,
 * whether custom tick/volume/range bars exist, and how the shell should group
 * the selector. The core timeframe parser only understands syntax.
 */

import type { Timeframe } from "./types.js";
import {
  formatTimeframe,
  isCustomTimeframe,
  parseTimeframe,
  timeframeAmount,
  timeframeEquals,
  timeframeStepMs,
  timeframeUnit,
} from "./timeframe.js";

export interface FeedTimeframeGroup {
  label: string;
  timeframes: readonly Timeframe[];
}

export interface FeedTimeframeConfig {
  /** Timeframes the feed can serve directly or via its own resampling. */
  supportedTimeframes: readonly Timeframe[];
  defaultTimeframe: Timeframe;
  /** Permit arbitrary time intervals that can be resampled from `baseTimeframe`. */
  allowCustomIntervals: boolean;
  /** Finest source granularity used to validate custom interval resampling. */
  baseTimeframe: Timeframe;
  supportsTicks: boolean;
  supportsVolumeBars: boolean;
  supportsRangeBars: boolean;
  /** Whether the feed exposes trades for custom bars. */
  trades: boolean;
  /** Optional shell grouping. Omit for a flat selector. */
  groups?: readonly FeedTimeframeGroup[];
}

export type FeedTimeframeConfigInput = Partial<Omit<FeedTimeframeConfig, "supportedTimeframes" | "defaultTimeframe" | "baseTimeframe">> & {
  supportedTimeframes?: readonly Timeframe[];
  defaultTimeframe?: Timeframe;
  baseTimeframe?: Timeframe;
};

export interface TimeframeValidation {
  ok: boolean;
  timeframe: Timeframe | null;
  reason?: string;
}

function uniqueTimeframes(values: readonly Timeframe[]): Timeframe[] {
  const seen = new Set<string>();
  const out: Timeframe[] = [];
  for (const value of values) {
    const parsed = parseTimeframe(value);
    if (!parsed) continue;
    const key = formatTimeframe(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

function supportsCustomKind(config: FeedTimeframeConfig, timeframe: Timeframe): boolean {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null || typeof parsed === "string") return false;
  if (!config.trades) return false;
  if (parsed.type === "tick") return config.supportsTicks;
  if (parsed.type === "volume") return config.supportsVolumeBars;
  return config.supportsRangeBars;
}

function normalizeGroups(
  groups: readonly FeedTimeframeGroup[] | undefined,
  supported: readonly Timeframe[],
): FeedTimeframeGroup[] | undefined {
  if (!groups?.length) return undefined;
  const supportedKeys = new Set(supported.map(formatTimeframe));
  const seen = new Set<string>();
  const out: FeedTimeframeGroup[] = [];
  for (const group of groups) {
    const timeframes: Timeframe[] = [];
    for (const value of group.timeframes) {
      const parsed = parseTimeframe(value);
      if (!parsed) continue;
      const key = formatTimeframe(parsed);
      if (!supportedKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      timeframes.push(parsed);
    }
    if (timeframes.length) out.push({ label: group.label, timeframes });
  }
  return out.length ? out : undefined;
}

/**
 * Normalize untrusted feed capabilities. Custom bars are filtered out unless
 * the feed explicitly advertises their type and trade availability.
 */
export function normalizeFeedTimeframeConfig(input: FeedTimeframeConfigInput = {}): FeedTimeframeConfig {
  const supportsTicks = input.supportsTicks === true;
  const supportsVolumeBars = input.supportsVolumeBars === true;
  const supportsRangeBars = input.supportsRangeBars === true;
  const trades = input.trades === true || supportsTicks || supportsVolumeBars || supportsRangeBars;
  const preliminary: FeedTimeframeConfig = {
    supportedTimeframes: [],
    defaultTimeframe: parseTimeframe(input.defaultTimeframe) ?? "1D",
    allowCustomIntervals: input.allowCustomIntervals === true,
    baseTimeframe: parseTimeframe(input.baseTimeframe) ?? parseTimeframe(input.defaultTimeframe) ?? "1D",
    supportsTicks,
    supportsVolumeBars,
    supportsRangeBars,
    trades,
  };
  const filtered = uniqueTimeframes(input.supportedTimeframes ?? []).filter(
    (timeframe) => !isCustomTimeframe(timeframe) || supportsCustomKind(preliminary, timeframe),
  );
  if (!filtered.length) {
    const fallback =
      isCustomTimeframe(preliminary.defaultTimeframe) &&
      customBarReason(preliminary, preliminary.defaultTimeframe) != null
        ? "1D"
        : preliminary.defaultTimeframe;
    filtered.push(fallback);
  }
  let defaultTimeframe = parseTimeframe(input.defaultTimeframe) ?? filtered[0] ?? "1D";
  const defaultSupported = filtered.some((timeframe) => timeframeEquals(timeframe, defaultTimeframe));
  const defaultCustom = isCustomTimeframe(defaultTimeframe);
  const defaultValid =
    defaultSupported ||
    (defaultCustom
      ? customBarReason(preliminary, defaultTimeframe) == null
      : preliminary.allowCustomIntervals && canResampleTimeframe(preliminary.baseTimeframe, defaultTimeframe));
  if (!defaultValid) defaultTimeframe = filtered[0] ?? "1D";
  if (!filtered.some((timeframe) => timeframeEquals(timeframe, defaultTimeframe))) {
    filtered.unshift(defaultTimeframe);
  }
  const supportedTimeframes = uniqueTimeframes(filtered);
  const groups = normalizeGroups(input.groups, supportedTimeframes);
  return {
    supportedTimeframes,
    defaultTimeframe,
    allowCustomIntervals: preliminary.allowCustomIntervals,
    baseTimeframe: preliminary.baseTimeframe,
    supportsTicks,
    supportsVolumeBars,
    supportsRangeBars,
    trades,
    ...(groups ? { groups } : {}),
  };
}

/** True when `target` can be built from the feed's base source granularity. */
export function canResampleTimeframe(base: Timeframe, target: Timeframe): boolean {
  const baseParsed = parseTimeframe(base);
  const targetParsed = parseTimeframe(target);
  if (!baseParsed || !targetParsed) return false;
  if (isCustomTimeframe(baseParsed) || isCustomTimeframe(targetParsed)) return false;
  const baseUnit = timeframeUnit(baseParsed);
  const targetUnit = timeframeUnit(targetParsed);
  const baseAmount = timeframeAmount(baseParsed);
  const targetAmount = timeframeAmount(targetParsed);
  if (!baseUnit || !targetUnit || baseAmount == null || targetAmount == null) return false;

  if (targetUnit === "M") {
    if (baseUnit === "M") {
      return targetAmount >= baseAmount && targetAmount % baseAmount === 0;
    }
    return true;
  }
  if (baseUnit === "M") return false;

  const baseStep = timeframeStepMs(baseParsed);
  const targetStep = timeframeStepMs(targetParsed);
  if (baseStep == null || targetStep == null) return false;
  return targetStep >= baseStep && targetStep % baseStep === 0;
}

function customBarReason(config: FeedTimeframeConfig, timeframe: Timeframe): string | null {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null || typeof parsed === "string") return "Unknown timeframe.";
  if (!config.trades) return "Trade data is not available for this feed.";
  if (parsed.type === "tick" && !config.supportsTicks) {
    return "Tick bars are not available for this feed.";
  }
  if (parsed.type === "volume" && !config.supportsVolumeBars) {
    return "Volume bars are not available for this feed.";
  }
  if (parsed.type === "range" && !config.supportsRangeBars) {
    return "Range bars are not available for this feed.";
  }
  return null;
}

/** Validate a requested timeframe against normalized feed capabilities. */
export function validateTimeframe(
  config: FeedTimeframeConfig,
  requested: Timeframe | string | null | undefined,
): TimeframeValidation {
  const parsed = parseTimeframe(requested);
  if (!parsed) return { ok: false, timeframe: null, reason: "Enter a valid timeframe." };
  if (isCustomTimeframe(parsed)) {
    const reason = customBarReason(config, parsed);
    if (reason) return { ok: false, timeframe: parsed, reason };
    return { ok: true, timeframe: parsed };
  }
  if (config.supportedTimeframes.some((timeframe) => timeframeEquals(timeframe, parsed))) {
    return { ok: true, timeframe: parsed };
  }
  if (!config.allowCustomIntervals) {
    return {
      ok: false,
      timeframe: parsed,
      reason: `${formatTimeframe(parsed)} is not available for this feed.`,
    };
  }
  if (!canResampleTimeframe(config.baseTimeframe, parsed)) {
    return {
      ok: false,
      timeframe: parsed,
      reason: `This feed cannot build ${formatTimeframe(parsed)} from ${formatTimeframe(config.baseTimeframe)} data.`,
    };
  }
  return { ok: true, timeframe: parsed };
}

export function timeframeConfigEquals(a: FeedTimeframeConfig, b: FeedTimeframeConfig): boolean {
  if (
    !timeframeEquals(a.defaultTimeframe, b.defaultTimeframe) ||
    a.allowCustomIntervals !== b.allowCustomIntervals ||
    !timeframeEquals(a.baseTimeframe, b.baseTimeframe) ||
    a.supportsTicks !== b.supportsTicks ||
    a.supportsVolumeBars !== b.supportsVolumeBars ||
    a.supportsRangeBars !== b.supportsRangeBars ||
    a.trades !== b.trades ||
    a.supportedTimeframes.length !== b.supportedTimeframes.length
  ) {
    return false;
  }
  if (!a.supportedTimeframes.every((timeframe, index) => timeframeEquals(timeframe, b.supportedTimeframes[index]))) {
    return false;
  }
  const aGroups = a.groups ?? [];
  const bGroups = b.groups ?? [];
  if (aGroups.length !== bGroups.length) return false;
  return aGroups.every((group, index) => {
    const other = bGroups[index];
    return (
      !!other &&
      group.label === other.label &&
      group.timeframes.length === other.timeframes.length &&
      group.timeframes.every((timeframe, tfIndex) => timeframeEquals(timeframe, other.timeframes[tfIndex]))
    );
  });
}

export interface FeedTimeframeConfigSource {
  timeframeConfig?: FeedTimeframeConfigInput;
  timeframeConfigForSymbol?: (symbol: string) => FeedTimeframeConfigInput | undefined;
}

/** Resolve a feed config for a symbol, with a conservative legacy fallback. */
export function resolveFeedTimeframeConfig(
  source: FeedTimeframeConfigSource,
  symbol: string,
  fallbackTimeframe: Timeframe,
): FeedTimeframeConfig {
  const configured = source.timeframeConfigForSymbol?.(symbol) ?? source.timeframeConfig;
  if (configured) return normalizeFeedTimeframeConfig(configured);
  const fallback = parseTimeframe(fallbackTimeframe) ?? "1D";
  return normalizeFeedTimeframeConfig({
    supportedTimeframes: [fallback],
    defaultTimeframe: fallback,
    allowCustomIntervals: false,
    baseTimeframe: fallback,
    supportsTicks: false,
    supportsVolumeBars: false,
    supportsRangeBars: false,
    trades: false,
  });
}
