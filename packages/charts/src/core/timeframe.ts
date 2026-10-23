/**
 * Timeframe contract: built-in intervals, custom tick/volume/range bars, and
 * canonical serialization helpers.
 *
 * Canonical IDs are stable strings:
 *   1s, 5s, 15s, 30s
 *   1m, 3m, 5m, 15m, 30m
 *   1h, 2h, 4h
 *   1D, 1W, 1M, 3M, 12M
 *   tick:100, volume:100000, range:0.5
 *
 * Built-in values are stored verbatim so legacy chart documents, drawing
 * buckets and localStorage keys keep round-tripping unchanged. Custom bars may
 * be supplied as objects (`{ type: "tick", value: 100 }`) and are serialized
 * with the canonical colon form above.
 */

import type {
  Timeframe,
  TimeframeDefinition,
  TimeframeId,
  TimeframeKind,
  TimeframeString,
  TimeframeUnit,
} from "./types.js";

export interface TimeframeGroup {
  label: string;
  timeframes: readonly TimeframeString[];
}

export const TIMEFRAME_GROUPS: readonly TimeframeGroup[] = [
  { label: "Seconds", timeframes: ["1s", "5s", "15s", "30s"] },
  { label: "Minutes", timeframes: ["1m", "3m", "5m", "15m", "30m"] },
  { label: "Hours", timeframes: ["1h", "2h", "4h"] },
  { label: "Days", timeframes: ["1D"] },
  { label: "Weeks", timeframes: ["1W"] },
  { label: "Months", timeframes: ["1M", "3M", "12M"] },
];

export const TIMEFRAME_IDS: readonly TimeframeString[] = TIMEFRAME_GROUPS.flatMap(
  (group) => group.timeframes,
);

export const CUSTOM_TIMEFRAME_PRESETS: readonly TimeframeDefinition[] = [
  { type: "tick", value: 100 },
  { type: "tick", value: 500 },
  { type: "volume", value: 100_000 },
  { type: "volume", value: 1_000_000 },
  { type: "range", value: 0.5 },
  { type: "range", value: 1 },
];

/** Every supported timeframe, including the custom-bar presets. */
export const TIMEFRAMES: readonly Timeframe[] = [
  ...TIMEFRAME_IDS,
  ...CUSTOM_TIMEFRAME_PRESETS,
];

const BUILTIN = new Set<string>(TIMEFRAME_IDS);

/** Explicit aliases keep legacy/loose host values deterministic. */
const ALIASES: Record<string, TimeframeString> = {
  "1d": "1D",
  "1w": "1W",
  "1mo": "1M",
  "3mo": "3M",
  "12mo": "12M",
  "1y": "12M",
  "1yr": "12M",
  "1min": "1m",
  "3min": "3m",
  "5min": "5m",
  "15min": "15m",
  "30min": "30m",
  "60m": "1h",
  "120m": "2h",
  "240m": "4h",
  "1sec": "1s",
  "5sec": "5s",
  "15sec": "15s",
  "30sec": "30s",
  "1hr": "1h",
  "2hr": "2h",
  "4hr": "4h",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function canonicalNumber(value: number): string {
  // Avoid float dust from UI arithmetic while keeping integer values compact.
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(rounded);
}

function normalizeValue(kind: TimeframeKind, value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  if (kind === "tick") {
    const count = Math.round(value);
    return count >= 1 ? count : null;
  }
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded > 0 ? rounded : null;
}

function parseCustomObject(value: unknown): TimeframeDefinition | null {
  if (!isRecord(value)) return null;
  const type = value.type;
  if (type !== "tick" && type !== "volume" && type !== "range") return null;
  const raw = typeof value.value === "string" ? Number(value.value) : value.value;
  if (typeof raw !== "number") return null;
  const normalized = normalizeValue(type, raw);
  return normalized == null ? null : { type, value: normalized };
}

function parseCustomString(raw: string): TimeframeDefinition | null {
  const match = /^(tick|volume|range)\s*[:|_-]?\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(raw.trim());
  if (!match) return null;
  const type = match[1]?.toLowerCase() as TimeframeKind | undefined;
  const value = Number(match[2]);
  if (!type || !Number.isFinite(value)) return null;
  const normalized = normalizeValue(type, value);
  return normalized == null ? null : { type, value: normalized };
}

/** Parse a built-in ID, canonical custom ID, object definition or legacy alias. */
export function parseTimeframe(value: unknown): Timeframe | null {
  if (isRecord(value)) return parseCustomObject(value);
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  if (BUILTIN.has(raw)) return raw as TimeframeString;
  const alias = ALIASES[raw] ?? ALIASES[raw.toLowerCase()];
  if (alias) return alias;
  return parseCustomString(raw);
}

/** Parse with a deterministic fallback for storage boundaries. */
export function normalizeTimeframe(value: unknown, fallback: Timeframe = "1D"): Timeframe {
  return parseTimeframe(value) ?? parseTimeframe(fallback) ?? "1D";
}

/** True for any valid built-in or custom timeframe value. */
export function isTimeframe(value: unknown): value is Timeframe {
  return parseTimeframe(value) !== null;
}

/** Canonical key/serialization form. */
export function formatTimeframe(timeframe: Timeframe): TimeframeId {
  if (typeof timeframe === "string") {
    const parsed = parseTimeframe(timeframe);
    if (parsed == null) return timeframe as TimeframeId;
    return typeof parsed === "string" ? parsed : formatTimeframe(parsed);
  }
  const value = normalizeValue(timeframe.type, timeframe.value) ?? timeframe.value;
  return `${timeframe.type}:${canonicalNumber(value)}` as TimeframeId;
}

/** True when two timeframe values identify the same bucket definition. */
export function timeframeEquals(a: Timeframe | null | undefined, b: Timeframe | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  return formatTimeframe(a) === formatTimeframe(b);
}

/** Canonicalize a list of drawing visibility timeframes, removing duplicates. */
export function normalizeTimeframeList(values: readonly unknown[] | null | undefined): Timeframe[] {
  if (!values) return [];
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

export function isCustomTimeframe(timeframe: Timeframe): boolean {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  return parsed != null && typeof parsed !== "string";
}

export function isBuiltinTimeframe(timeframe: Timeframe): boolean {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  return typeof parsed === "string";
}

/** Last unit character for built-ins; null for tick/volume/range. */
export function timeframeUnit(timeframe: Timeframe): TimeframeUnit | null {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null || typeof parsed !== "string") return null;
  const unit = parsed.slice(-1);
  return unit === "s" || unit === "m" || unit === "h" || unit === "D" || unit === "W" || unit === "M"
    ? unit
    : null;
}

/** Fixed milliseconds for seconds/minutes/hours/days/weeks. Months are calendar. */
export function timeframeStepMs(timeframe: Timeframe): number | null {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null || typeof parsed !== "string") return null;
  const unit = timeframeUnit(parsed);
  if (!unit) return null;
  const amount = Number(parsed.slice(0, -1));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (unit === "s") return amount * 1000;
  if (unit === "m") return amount * 60_000;
  if (unit === "h") return amount * 3_600_000;
  if (unit === "D") return amount * 86_400_000;
  if (unit === "W") return amount * 7 * 86_400_000;
  return null;
}

export function isIntradayTimeframe(timeframe: Timeframe): boolean {
  const unit = timeframeUnit(timeframe);
  return unit === "s" || unit === "m" || unit === "h";
}

export function isMonthOrLongerTimeframe(timeframe: Timeframe): boolean {
  return timeframeUnit(timeframe) === "M";
}

export function isSecondsTimeframe(timeframe: Timeframe): boolean {
  return timeframeUnit(timeframe) === "s";
}

/** Human label for status lines and legends. */
export function timeframeLabel(timeframe: Timeframe): string {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null) return String(timeframe);
  if (typeof parsed === "string") return parsed;
  return `${canonicalNumber(parsed.value)} ${parsed.type}`;
}

/** Longer label for selector options and settings forms. */
export function timeframeOptionLabel(timeframe: Timeframe): string {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  if (parsed == null) return String(timeframe);
  if (typeof parsed === "string") return parsed;
  const name = parsed.type === "tick" ? "Tick" : parsed.type === "volume" ? "Volume" : "Range";
  return `${name} ${parsed.value.toLocaleString("en-US")}`;
}

/** Default visible bar count per interval class. */
export function defaultVisibleBars(timeframe: Timeframe): number {
  const unit = timeframeUnit(timeframe);
  if (unit === "s") return 150;
  if (unit === "m") return 150;
  if (unit === "h") return 120;
  if (unit === "D") return 150;
  if (unit === "W") return 105;
  if (unit === "M") {
    const parsed = typeof timeframe === "string" ? timeframe : formatTimeframe(timeframe);
    return parsed === "12M" ? 36 : parsed === "3M" ? 48 : 64;
  }
  return 100;
}
