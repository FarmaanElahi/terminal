import type { Timeframe, TimeTickGranularity } from "./types.js";
import { isIntradayTimeframe, isMonthOrLongerTimeframe, isSecondsTimeframe } from "./timeframe.js";

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Pick a human-friendly tick step (1 / 2 / 2.5 / 5 / 10 × 10^n). */
export function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  let step: number;
  if (normalized <= 1) step = 1;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 2.5) step = 2.5;
  else if (normalized <= 5) step = 5;
  else step = 10;
  return step * magnitude;
}

/** Tick values inside [min, max]. Values are rounded to avoid float dust. */
export function niceTicks(min: number, max: number, targetCount = 6): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const step = niceStep((max - min) / Math.max(1, targetCount));
  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= max + step * 1e-6 && ticks.length < 128; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return ticks;
}

export function decimalsForSpan(span: number): number {
  if (!Number.isFinite(span) || span <= 0) return 2;
  if (span < 0.5) return 4;
  if (span < 10) return 2;
  if (span < 1000) return 2;
  return 0;
}

export function formatPrice(value: number, span = 10): string {
  if (!Number.isFinite(value)) return "—";
  const digits = decimalsForSpan(span);
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatSigned(value: number, span = 10): string {
  if (!Number.isFinite(value)) return "—";
  const digits = decimalsForSpan(span);
  const sign = value > 0 ? "+" : "";
  return sign + value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatPercent(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString("en-US");
}

const timeFmt = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC",
});
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function zonedFormatter(
  key: string,
  options: Intl.DateTimeFormatOptions,
  timeZone: string,
): Intl.DateTimeFormat {
  const cacheKey = `${key}|${timeZone}`;
  let formatter = formatterCache.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
    formatterCache.set(cacheKey, formatter);
  }
  return formatter;
}

function axisDate(ts: number, withYear: boolean, timeZone: string): string {
  return zonedFormatter(
    withYear ? "dateYear" : "date",
    withYear ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" },
    timeZone,
  ).format(new Date(ts));
}

export function formatAxisDate(
  ts: number,
  timeframe: Timeframe,
  withYear = false,
  timeZone = "UTC",
): string {
  if (isMonthOrLongerTimeframe(timeframe)) {
    return zonedFormatter("monthYear", { month: "short", year: "2-digit" }, timeZone).format(new Date(ts));
  }
  if (isSecondsTimeframe(timeframe)) {
    return zonedFormatter(
      "timeSeconds",
      { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
      timeZone,
    ).format(new Date(ts));
  }
  if (isIntradayTimeframe(timeframe)) {
    return zonedFormatter(
      "time",
      { hour: "2-digit", minute: "2-digit", hour12: false },
      timeZone,
    ).format(new Date(ts));
  }
  return axisDate(ts, withYear, timeZone);
}

export function formatCrosshairDate(
  ts: number,
  timeframe: Timeframe = "1D",
  timeZone = "UTC",
): string {
  if (isIntradayTimeframe(timeframe)) {
    return zonedFormatter(
      isSecondsTimeframe(timeframe) ? "dateTimeSeconds" : "dateTime",
      {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        ...(isSecondsTimeframe(timeframe) ? { second: "2-digit" } : {}),
        hour12: false,
      },
      timeZone,
    ).format(new Date(ts));
  }
  return axisDate(ts, true, timeZone);
}

/** Label matching the calendar grid interval chosen by `timeTicks`. */
export function formatTimeTickLabel(
  ts: number,
  granularity: TimeTickGranularity,
  timeZone = "UTC",
): string {
  if (granularity === "year") {
    return zonedFormatter("year", { year: "numeric" }, timeZone).format(new Date(ts));
  }
  if (granularity === "month") {
    return zonedFormatter("monthYear", { month: "short", year: "2-digit" }, timeZone).format(new Date(ts));
  }
  if (granularity === "date") {
    return axisDate(ts, false, timeZone);
  }
  if (granularity === "date-year") {
    return axisDate(ts, true, timeZone);
  }
  if (granularity === "time-seconds") {
    return zonedFormatter(
      "timeSeconds",
      { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
      timeZone,
    ).format(new Date(ts));
  }
  return zonedFormatter(
    "time",
    { hour: "2-digit", minute: "2-digit", hour12: false },
    timeZone,
  ).format(new Date(ts));
}

export function formatClock(ts = Date.now()): string {
  return `${timeFmt.format(new Date(ts))} UTC`;
}

function parseHex(color: string): [number, number, number] | null {
  const value = color.trim();
  if (!value.startsWith("#")) return null;
  const hex = value.slice(1);
  if (hex.length === 3) {
    return [
      Number.parseInt(hex.charAt(0).repeat(2), 16),
      Number.parseInt(hex.charAt(1).repeat(2), 16),
      Number.parseInt(hex.charAt(2).repeat(2), 16),
    ];
  }
  if (hex.length !== 6) return null;
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color: string): number {
  const rgb = parseHex(color);
  if (!rgb) return 0;
  return 0.2126 * channelLuminance(rgb[0]) + 0.7152 * channelLuminance(rgb[1]) + 0.0722 * channelLuminance(rgb[2]);
}

/** WCAG contrast ratio for two solid hex colors. */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}
