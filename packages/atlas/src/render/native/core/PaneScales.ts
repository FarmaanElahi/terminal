import type { Bar } from "../../../core/types.js";
import type { NativeIndicatorOutput } from "../../../core/indicator/NativeIndicator.js";
import { seriesInScale } from "../../../core/indicator/model/series.js";
import type { RendererScaleMode } from "../../../core/ports/IChartRenderer.js";
import type { PriceScale } from "./CoordinateSystem.js";

/** The renderer-independent slice of an indicator needed for autoscale. */
export interface ScaleIndicator {
  readonly id: string;
  readonly paneId: string;
  readonly output: NativeIndicatorOutput;
}

export interface ScaleContext {
  readonly bars: readonly Bar[];
  readonly indicators: readonly ScaleIndicator[];
  /** First visible logical bar index, inclusive. */
  readonly from: number;
  /** Last visible logical bar index, inclusive. */
  readonly to: number;
}

const EMPTY_SCALE: PriceScale = { min: 0, max: 1 };

/**
 * Owns every pane's vertical price window: automatic ranges, manual ranges, and
 * price/log/percent presentation. It is deliberately DOM-free; the renderer
 * supplies the visible bar window and indicator scenes.
 */
export class PaneScales {
  private readonly scales = new Map<string, PriceScale>();
  private readonly modes = new Map<string, RendererScaleMode>();
  private readonly bases = new Map<string, number>();
  private readonly manual = new Map<string, PriceScale>();

  get(paneId: string): PriceScale | null {
    return this.scales.get(paneId) ?? null;
  }

  /** Install a range without marking it manual (used for an empty chart). */
  set(paneId: string, scale: PriceScale): void {
    this.scales.set(paneId, scale);
  }

  getMode(paneId: string): RendererScaleMode {
    return this.modes.get(paneId) ?? "price";
  }

  /** Change presentation and return to autoscale for this pane. */
  setMode(paneId: string, mode: RendererScaleMode, context: ScaleContext): void {
    this.modes.set(paneId, mode);
    this.manual.delete(paneId);
    if (mode === "percent") {
      const base = firstValue(context, paneId);
      if (base !== null && base !== 0) this.bases.set(paneId, base);
    }
    this.recalculate(context);
  }

  /** Pin a pane to an explicit range and keep it across data revisions. */
  setRange(paneId: string, min: number, max: number): boolean {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      return false;
    }
    const current = this.scales.get(paneId) ?? { min, max };
    const next: PriceScale = { ...current, min, max };
    this.manual.set(paneId, next);
    this.scales.set(paneId, next);
    return true;
  }

  /** Move a pane's range by a pixel delta; this opts the pane into manual scaling. */
  pan(paneId: string, deltaY: number, height: number): boolean {
    const scale = this.scales.get(paneId);
    if (!scale || height <= 0 || deltaY === 0) return false;
    const delta = (deltaY / Math.max(1, height)) * (scale.max - scale.min);
    return this.setRange(paneId, scale.min + delta, scale.max + delta);
  }

  /** Return one pane to automatic price mode. */
  reset(paneId: string, context: ScaleContext): void {
    this.manual.delete(paneId);
    this.modes.delete(paneId);
    this.bases.delete(paneId);
    this.recalculate(context);
  }

  /** Clear all user scale state (used by "reset view"). */
  resetAll(): void {
    this.scales.clear();
    this.manual.clear();
    this.modes.clear();
    this.bases.clear();
  }

  /** Drop state for a study pane that no longer exists. */
  remove(paneId: string): void {
    this.scales.delete(paneId);
    this.manual.delete(paneId);
    this.modes.delete(paneId);
    this.bases.delete(paneId);
  }

  /** Recompute every automatic pane scale from the visible bars and scenes. */
  recalculate(context: ScaleContext): void {
    const mainManual = this.manual.get("main");
    if (mainManual) {
      this.scales.set("main", mainManual);
    } else {
      const range = outputRange(context, "main");
      const scale = range
        ? padded(range.min, range.max)
        : EMPTY_SCALE;
      this.scales.set("main", applyMode("main", scale, this.modes, this.bases, context));
    }

    for (const indicator of context.indicators) {
      if (indicator.paneId === "main") continue;
      const manual = this.manual.get(indicator.paneId);
      if (manual) {
        this.scales.set(indicator.paneId, manual);
        continue;
      }
      const range = outputRange(context, indicator.paneId);
      const scale = range ? padded(range.min, range.max) : EMPTY_SCALE;
      this.scales.set(
        indicator.paneId,
        applyMode(indicator.paneId, scale, this.modes, this.bases, context),
      );
    }
  }
}

function outputRange(
  context: ScaleContext,
  paneId: string,
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  const push = (value: number | null | undefined): void => {
    if (value == null || !Number.isFinite(value)) return;
    if (value < min) min = value;
    if (value > max) max = value;
  };

  if (paneId === "main") {
    for (let index = context.from; index <= context.to; index += 1) {
      const bar = context.bars[index];
      if (!bar) continue;
      push(bar.l);
      push(bar.h);
    }
  }

  for (const indicator of context.indicators) {
    if (indicator.paneId !== paneId) continue;
    for (const series of indicator.output.series ?? []) {
      if (!seriesInScale(series)) continue;
      if ("points" in series) {
        for (let index = context.from; index <= context.to && index < series.points.length; index += 1) {
          push(series.points[index]?.value);
        }
        if (series.kind === "histogram" || series.kind === "columns") {
          push(series.style.base ?? 0);
        }
      } else if ("bars" in series) {
        for (let index = context.from; index <= context.to && index < series.bars.length; index += 1) {
          const bar = series.bars[index];
          if (!bar) continue;
          push(bar.low);
          push(bar.high);
        }
      }
    }
  }

  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

function padded(min: number, max: number): { min: number; max: number } {
  const padding = (max - min) * 0.08 || Math.max(1, Math.abs(max) * 0.01);
  return { min: min - padding, max: max + padding };
}

function applyMode(
  paneId: string,
  scale: PriceScale,
  modes: ReadonlyMap<string, RendererScaleMode>,
  bases: Map<string, number>,
  context: ScaleContext,
): PriceScale {
  const mode = modes.get(paneId) ?? "price";
  const next: PriceScale = { min: scale.min, max: scale.max };
  if (mode === "log" && scale.min > 0) next.log = true;
  if (mode === "percent") {
    let base = bases.get(paneId);
    if (base === undefined || base === 0) {
      base = firstValue(context, paneId) ?? (scale.min + scale.max) / 2;
      if (base !== 0) bases.set(paneId, base);
    }
    if (base !== 0) {
      next.mode = "percent";
      next.base = base;
    }
  }
  return next;
}

function firstValue(context: ScaleContext, paneId: string): number | null {
  if (paneId === "main") {
    const bar = context.bars[context.from];
    return bar ? bar.c : null;
  }
  for (const indicator of context.indicators) {
    if (indicator.paneId !== paneId) continue;
    for (const series of indicator.output.series ?? []) {
      if ("points" in series) {
        for (let index = context.from; index <= context.to && index < series.points.length; index += 1) {
          const value = series.points[index]?.value;
          if (value != null && Number.isFinite(value)) return value;
        }
      } else if ("bars" in series) {
        for (let index = context.from; index <= context.to && index < series.bars.length; index += 1) {
          const bar = series.bars[index];
          if (bar) return bar.close;
        }
      }
    }
  }
  return null;
}
