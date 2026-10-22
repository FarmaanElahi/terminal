import type { Timeframe } from "./types.js";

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

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dateYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short" });
const monthYearFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC",
});

export function formatAxisDate(ts: number, timeframe: Timeframe, withYear = false): string {
  const d = new Date(ts);
  if (timeframe === "1M") return monthYearFmt.format(d);
  if (timeframe === "1W") return withYear ? dateYearFmt.format(d) : dateFmt.format(d);
  return withYear ? dateYearFmt.format(d) : dateFmt.format(d);
}

export function formatCrosshairDate(ts: number): string {
  return dateYearFmt.format(new Date(ts));
}

export function formatClock(ts = Date.now()): string {
  return `${timeFmt.format(new Date(ts))} UTC`;
}

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius = 3,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
