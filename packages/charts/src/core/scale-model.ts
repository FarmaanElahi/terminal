/**
 * Pure price-scale model for the T02 parity work.
 *
 * This module deliberately has no DOM, chart, renderer, pane-layout, or
 * persistence dependencies. It defines the value-space types and pure
 * transforms that Step 2 can wire into the chart controller.
 *
 * The legacy `PriceScale` class in `scale.ts` remains the active runtime for
 * Step 1. `ScaleMode` uses `"normal"`; Step 2 maps legacy `"linear"` to it.
 */

export type ScaleMode = "normal" | "log" | "percent" | "indexed100";
export type ScaleSide = "left" | "right";
export type PriceFormatKind = "price" | "percent" | "volume";

/** Logical value range on a price scale. */
export interface ScaleRange {
  min: number;
  max: number;
}

export interface LogFormula {
  logicalOffset: number;
  coordOffset: number;
}

/** Default TradingView log formula for normal price bases. */
export const DEFAULT_LOG_FORMULA: Readonly<LogFormula> = Object.freeze({
  logicalOffset: 4,
  coordOffset: 1e-4,
});

export const EMPTY_SCALE_RANGE: Readonly<ScaleRange> = Object.freeze({
  min: -0.5,
  max: 0.5,
});

export const DEFAULT_PRICE_FORMAT: Readonly<PriceFormat> = Object.freeze({
  kind: "price",
  pricescale: 100,
  minmov: 1,
});

export interface PriceFormat {
  kind: PriceFormatKind;
  /** Number of price increments in one integer unit; 100 means 0.01 ticks. */
  pricescale: number;
  /** Number of `1 / pricescale` units per tick. */
  minmov: number;
  /** Fractional second component; display-only for `fractional` formats. */
  minmove2?: number;
  fractional?: boolean;
  /** Space-separated alternating `<tick> <priceLimit>` schedule. */
  variableMinTick?: string;
}

export interface ResolvedPriceFormat {
  kind: PriceFormatKind;
  pricescale: number;
  minmov: number;
  minmove2: number;
  fractional: boolean;
  /** Smallest supported price increment in price units. */
  tickSize: number;
  /** Decimal places for non-fractional display; 0 for fractional quotes. */
  decimals: number;
  /**
   * Price-dependent `variableMinTick` schedule, in document order.
   * Empty when absent, malformed, or `fractional` (public contract skips
   * variable ticks for fractional formats).
   */
  variableMinTickSchedule: readonly VariableMinTickEntry[];
}

export interface VariableMinTickEntry {
  /** Tick size in price units. */
  tickSize: number;
  /** Fraction denominator, e.g. 32 for `1/32`. */
  priceScale: number;
  /** Fraction numerator, e.g. 1 for `1/32`. */
  minMove: number;
  /** Third fraction component, e.g. 2 for `1/32/2`; 0 when absent. */
  minMove2: number;
  /** Exclusive upper price bound; `Infinity` for the final entry. */
  price: number;
}

export interface ScaleMargins {
  /** Fraction of pane height, 0..0.30. */
  top: number;
  /** Fraction of pane height, 0..0.30. */
  bottom: number;
}

export interface ScaleCapabilities {
  log: boolean;
  percent: boolean;
  indexed100: boolean;
  lock: boolean;
}

export interface PriceScaleState {
  id: string;
  paneId: string;
  side: ScaleSide;
  mode: ScaleMode;
  autoScale: boolean;
  /** TV `autoScaleDisabled`: prevents the A control from enabling autoscale. */
  autoScaleDisabled: boolean;
  /** TV "Scale price chart only": exclude studies/overlays from autoscale. */
  scaleSeriesOnly: boolean;
  invertScale: boolean;
  alignLabels: boolean;
  lockPriceToBarRatio: boolean;
  /** Capability flags; lock/PnF force auto and disable these modes. */
  capabilities: ScaleCapabilities;
  margins: ScaleMargins;
  /** Raw price units. `null` means autoscale. Never projected. */
  manualRange: ScaleRange | null;
  /** Formatting is independent of the transform. */
  format: PriceFormat;
}

export interface TimeScaleState {
  /** Default 6, clamped to 0.5..width/2. */
  barSpacing: number;
  /** Bars after the last bar; default 10. */
  rightOffset: number;
  /** Optional percentage right offset (default 5) when enabled. */
  rightOffsetPercent?: number;
}

export interface ScaleTick {
  /** Logical value on the current scale. */
  logical: number;
  /** Price after inverse transform. */
  price: number;
  /** Coordinate from the ScaleView implementation. */
  y: number;
  label: string;
  /** TradingView-style emphasis for round tick values. */
  bold?: boolean;
}

export interface AxisLabelView {
  kind: "last" | "secondary" | "crosshair";
  y: number;
  /** Main last-price chips may carry up to three lines. */
  lines: readonly string[];
  /** Off-screen policy is unresolved; see T02-scales §5.4. */
  offscreen: boolean;
  sourceId?: string;
}

/**
 * Runtime projection contract. Implementations own mapping and tick/label
 * layout; Step 2 supplies the chart-backed view.
 */
export interface ScaleView {
  state: PriceScaleState;
  bounds: { top: number; height: number };
  /** Derived from state + visible sources + margins; never persisted. */
  logicalRange: ScaleRange;
  toY(price: number): number;
  fromY(y: number): number;
  /** First valid value at/right of the first visible bar. */
  base: number | null;
  ticks(targetPx: number): ScaleTick[];
  label(price: number): string;
  labels(): AxisLabelView[];
}

export type ModeChangeEffect =
  | "none"
  | "force-autoscale"
  | "convert-log"
  | "convert-to-price"
  | "convert-through-price";

/**
 * Documented TradingView mode-conversion policy, encoded as pure metadata.
 * Step 2 wires this into the chart; Step 1 only exposes it.
 *
 * - entering percent/indexed forces autoscale and discards a manual range;
 * - leaving percent/indexed converts the current range but does not restore
 *   the discarded manual range;
 * - normal <-> log converts the range; an invalid log conversion falls back
 *   to autoscale;
 * - percent/indexed -> log converts through the price domain.
 */
export function modeChangeEffect(from: ScaleMode, to: ScaleMode): ModeChangeEffect {
  if (from === to) return "none";
  if (to === "percent" || to === "indexed100") return "force-autoscale";
  if (from === "percent" || from === "indexed100") {
    return to === "log" ? "convert-through-price" : "convert-to-price";
  }
  if ((from === "normal" && to === "log") || (from === "log" && to === "normal")) {
    return "convert-log";
  }
  return "none";
}

/** A base value is usable for percent/indexed only when finite and non-zero. */
export function isValidBaseValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value !== 0;
}

/**
 * First valid base value at or to the right of `startIndex`.
 * Returns `null` when no finite non-zero value exists; never substitutes 1.
 */
export function resolveBaseValue(
  values: readonly (number | null | undefined)[],
  startIndex = 0,
): number | null {
  const start = Number.isFinite(startIndex)
    ? Math.max(0, Math.floor(startIndex))
    : 0;
  for (let index = start; index < values.length; index += 1) {
    const value = values[index];
    if (isValidBaseValue(value)) return value;
  }
  return null;
}

/**
 * TradingView log formula for a base price. Large positive bases shrink the
 * coordinate offset so the logical space retains precision.
 */
export function logFormulaForBase(base: number | null | undefined): LogFormula {
  if (!isValidBaseValue(base) || base < 0) {
    return { ...DEFAULT_LOG_FORMULA };
  }
  const inverse = 1 / base;
  if (inverse >= DEFAULT_LOG_FORMULA.coordOffset || inverse < 1e-15) {
    return { ...DEFAULT_LOG_FORMULA };
  }
  const logicalOffset = Math.abs(Math.log10(base));
  return {
    logicalOffset,
    coordOffset: 1 / 10 ** logicalOffset,
  };
}

/**
 * Sign-preserving log transform with TradingView's offsets.
 * `toLog(0)` is exactly 0. Non-finite prices return `null`.
 */
export function toLog(
  price: number,
  formula: LogFormula = DEFAULT_LOG_FORMULA,
): number | null {
  if (!Number.isFinite(price)) return null;
  const magnitude = Math.min(
    1e305 - formula.coordOffset,
    Math.abs(price),
  );
  if (magnitude < 1e-25) return 0;
  const value = Math.log10(magnitude + formula.coordOffset) + formula.logicalOffset;
  return price < 0 ? -value : value;
}

/** Inverse of `toLog`; explicit `1e-15` cutoff, not a general epsilon clamp. */
export function fromLog(
  logical: number,
  formula: LogFormula = DEFAULT_LOG_FORMULA,
): number | null {
  if (!Number.isFinite(logical)) return null;
  const magnitude = Math.abs(logical);
  if (magnitude < 1e-15) return 0;
  const price = 10 ** Math.min(magnitude - formula.logicalOffset, 305) - formula.coordOffset;
  return logical < 0 ? -price : price;
}

/** Percent transform: `100 * (price - base) / |base|`, sign-aware. */
export function toPercent(price: number, base: number | null | undefined): number | null {
  if (!isValidBaseValue(base) || !Number.isFinite(price)) return null;
  const value = (100 * (price - base)) / base;
  return base < 0 ? -value : value;
}

/** Inverse percent transform; invalid base returns null. */
export function fromPercent(logical: number, base: number | null | undefined): number | null {
  if (!isValidBaseValue(base) || !Number.isFinite(logical)) return null;
  const signed = base < 0 ? -logical : logical;
  return (signed / 100) * base + base;
}

/** Indexed-to-100 transform: `100 * price / |base|`, sign-aware. */
export function toIndexed100(price: number, base: number | null | undefined): number | null {
  if (!isValidBaseValue(base) || !Number.isFinite(price)) return null;
  const value = (100 * (price - base)) / base + 100;
  return base < 0 ? -value : value;
}

/** Inverse indexed-to-100 transform; invalid base returns null. */
export function fromIndexed100(logical: number, base: number | null | undefined): number | null {
  if (!isValidBaseValue(base) || !Number.isFinite(logical)) return null;
  const signed = base < 0 ? -logical : logical;
  return ((signed - 100) / 100) * base + base;
}

/**
 * Price -> logical value for a scale mode. Percent/indexed require a valid
 * base; both reject invalid bases rather than falling back to 1.
 */
export function priceToLogical(
  price: number,
  mode: ScaleMode,
  base: number | null = null,
  formula: LogFormula = logFormulaForBase(base),
): number | null {
  if (!Number.isFinite(price)) return null;
  switch (mode) {
    case "normal":
      return price;
    case "log":
      return toLog(price, formula);
    case "percent":
      return toPercent(price, base);
    case "indexed100":
      return toIndexed100(price, base);
  }
}

/** Logical value -> price for a scale mode. */
export function logicalToPrice(
  logical: number,
  mode: ScaleMode,
  base: number | null = null,
  formula: LogFormula = logFormulaForBase(base),
): number | null {
  if (!Number.isFinite(logical)) return null;
  switch (mode) {
    case "normal":
      return logical;
    case "log":
      return fromLog(logical, formula);
    case "percent":
      return fromPercent(logical, base);
    case "indexed100":
      return fromIndexed100(logical, base);
  }
}

/** Normalize a finite range; returns null for non-finite inputs. */
export function normalizeScaleRange(min: number, max: number): ScaleRange | null {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return min <= max ? { min, max } : { min: max, max: min };
}

export function emptyScaleRange(): ScaleRange {
  return { ...EMPTY_SCALE_RANGE };
}

export function isFlatRange(range: ScaleRange): boolean {
  return range.max <= range.min;
}

/**
 * TV series-level flat expansion: a source with one price (or one bar) gets
 * `+/- 5 / pricescale`. Non-flat ranges are returned unchanged.
 */
export function expandFlatPriceRange(
  range: ScaleRange,
  pricescale = 100,
): ScaleRange {
  const normalized = normalizeScaleRange(range.min, range.max) ?? { ...range };
  if (!isFlatRange(normalized)) return normalized;
  const scale = Number.isFinite(pricescale) && pricescale > 0 ? pricescale : 100;
  const delta = 5 / scale;
  return { min: normalized.min - delta, max: normalized.max + delta };
}

/**
 * TV scale-level flat expansion: a merged logical range that is still flat
 * gets `+/- 0.5` logical units. Non-flat ranges are returned unchanged.
 */
export function expandFlatLogicalRange(
  range: ScaleRange,
  delta = 0.5,
): ScaleRange {
  const normalized = normalizeScaleRange(range.min, range.max) ?? { ...range };
  if (!isFlatRange(normalized)) return normalized;
  const amount = Number.isFinite(delta) && delta > 0 ? delta : 0.5;
  return { min: normalized.min - amount, max: normalized.max + amount };
}

/**
 * Finalize an empty/flat logical range for display. Missing or non-finite
 * ranges use `-0.5..0.5`; flat ranges expand by `delta`.
 */
export function finalizeScaleRange(
  range: ScaleRange | null,
  delta = 0.5,
): ScaleRange {
  if (!range) return emptyScaleRange();
  const normalized = normalizeScaleRange(range.min, range.max);
  if (!normalized) return emptyScaleRange();
  return expandFlatLogicalRange(normalized, delta);
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.round(value)
    : fallback;
}

interface ParsedTickToken {
  priceScale: number;
  minMove: number;
  minMove2: number;
  tickSize: number;
}

function parseTickToken(token: string): ParsedTickToken | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.includes("/")) {
    const parts = trimmed.split("/");
    if (parts.length < 2 || parts.length > 3) return null;
    const numerator = Number(parts[0]);
    const denominator = Number(parts[1]);
    const second = parts.length === 3 ? Number(parts[2]) : 0;
    if (
      !Number.isFinite(numerator) ||
      numerator <= 0 ||
      !Number.isFinite(denominator) ||
      denominator <= 0 ||
      !Number.isFinite(second) ||
      second < 0
    ) {
      return null;
    }
    const tickSize = numerator / denominator;
    return Number.isFinite(tickSize) && tickSize > 0
      ? { priceScale: denominator, minMove: numerator, minMove2: second, tickSize }
      : null;
  }

  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) return null;
  const decimals = decimalsForTickSize(value);
  const priceScale = 10 ** decimals;
  const minMove = Math.round(value * priceScale);
  if (!Number.isFinite(minMove) || minMove <= 0) return null;
  return {
    priceScale,
    minMove,
    minMove2: 0,
    tickSize: minMove / priceScale,
  };
}

/**
 * Parse the documented space-separated alternating `variableMinTick` schedule.
 *
 * Grammar: `<tick> <priceLimit> <tick> <priceLimit> ... <tick>`, with an odd
 * token count. A tick is a decimal (`0.01`) or a fraction (`1/32` or
 * `1/32/2`; the third component is `minMove2`). Each price limit is the
 * exclusive upper bound for the preceding tick; the final tick is unbounded.
 * Example: `"0.01 10 0.02 25 0.05"`.
 *
 * A malformed schedule returns `[]`; `tickForPrice` then falls back to the
 * base `tickSize`. The artifact falls back to the base minTick in the same
 * situation.
 */
export function parseVariableMinTickSchedule(
  raw: string | null | undefined,
): VariableMinTickEntry[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  const tokens = raw.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length % 2 === 0) return [];

  const schedule: VariableMinTickEntry[] = [];
  let previousLimit = -Infinity;
  for (let index = 0; index < tokens.length; index += 2) {
    const tickToken = tokens[index];
    if (tickToken === undefined) return [];
    const tick = parseTickToken(tickToken);
    if (!tick) return [];

    const limitToken = tokens[index + 1];
    let price = Infinity;
    if (limitToken !== undefined) {
      price = Number(limitToken);
      if (!Number.isFinite(price) || price < 0 || price <= previousLimit) return [];
      previousLimit = price;
    }
    schedule.push({
      tickSize: tick.tickSize,
      priceScale: tick.priceScale,
      minMove: tick.minMove,
      minMove2: tick.minMove2,
      price,
    });
  }
  return schedule;
}

/** Maximum decimal places kept by `decimalsForTickSize` for JS Number safety. */
export const MAX_PRICE_DECIMALS = 15;

/**
 * Minimal decimal places that represent `tickSize` exactly, capped at
 * `MAX_PRICE_DECIMALS`. Examples: 0.01 -> 2, 0.25 -> 2, 0.00012 -> 5,
 * 1e-9 -> 9, 1e-10 -> 10.
 */
export function decimalsForTickSize(tickSize: number): number {
  if (!Number.isFinite(tickSize) || tickSize <= 0) return 2;
  for (let digits = 0; digits <= MAX_PRICE_DECIMALS; digits += 1) {
    const scaled = tickSize * 10 ** digits;
    const nearest = Math.round(scaled);
    // nearest > 0 rejects the "1e-9 is 0 at zero decimals" false positive.
    if (nearest > 0 && Math.abs(scaled - nearest) <= 1e-9 * nearest) {
      return digits;
    }
  }
  return Math.min(
    MAX_PRICE_DECIMALS,
    Math.max(0, -Math.floor(Math.log10(tickSize))),
  );
}

/**
 * Resolve the tick for a price from the variable schedule. Bounds are
 * exclusive by default, matching the documented example: `0.01` below `10`,
 * `0.02` below `25`, `0.05` at/above `25`. Pass `inclusive` for the
 * formatter's equality behavior at a limit.
 */
export function tickForPrice(
  format: ResolvedPriceFormat | PriceFormat,
  price: number,
  inclusive = false,
): number {
  const resolved = isResolvedPriceFormat(format) ? format : parsePriceFormat(format);
  if (!Number.isFinite(price)) return resolved.tickSize;
  for (const entry of resolved.variableMinTickSchedule) {
    if (inclusive ? price <= entry.price : price < entry.price) {
      return entry.tickSize;
    }
  }
  const last = resolved.variableMinTickSchedule[resolved.variableMinTickSchedule.length - 1];
  return last ? last.tickSize : resolved.tickSize;
}

function isResolvedPriceFormat(
  format: ResolvedPriceFormat | PriceFormat,
): format is ResolvedPriceFormat {
  return "variableMinTickSchedule" in format && "tickSize" in format && "decimals" in format;
}

/**
 * Parse a `PriceFormat` into the values scale/label code needs.
 * Invalid pricescale/minmov fall back to 100/1; fractional formats keep an
 * exact `tickSize` but report `decimals: 0` because they use quote notation.
 * The public contract skips `variableMinTick` for fractional formats.
 */
export function parsePriceFormat(format: Partial<PriceFormat> | null | undefined = {}): ResolvedPriceFormat {
  const input = format ?? {};
  const kind: PriceFormatKind =
    input.kind === "percent" || input.kind === "volume" ? input.kind : "price";
  const pricescale = positiveInteger(input.pricescale, 100);
  const minmov =
    typeof input.minmov === "number" && Number.isFinite(input.minmov) && input.minmov > 0
      ? input.minmov
      : 1;
  const minmove2 =
    typeof input.minmove2 === "number" && Number.isFinite(input.minmove2) && input.minmove2 >= 0
      ? Math.round(input.minmove2)
      : 0;
  const fractional = input.fractional === true;
  const tickSize = minmov / pricescale;
  const variableMinTickSchedule = fractional
    ? []
    : parseVariableMinTickSchedule(input.variableMinTick);
  return {
    kind,
    pricescale,
    minmov,
    minmove2,
    fractional,
    tickSize,
    decimals: fractional ? 0 : decimalsForTickSize(tickSize),
    variableMinTickSchedule,
  };
}
