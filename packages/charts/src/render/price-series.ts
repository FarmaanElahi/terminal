import {
  chartTypeOption,
  prepareChartSeries,
} from "../core/chart-types.js";
import type {
  ChartTypeOption,
  ChartTypeOptions,
  PreparedSeries,
} from "../core/chart-types.js";
import type { Bar, ChartTheme, ChartType, VisibleRange } from "../core/types.js";
import type { StudyBarColorOverride } from "../core/study-types.js";
import { deviceBarPixels, deviceCandlePixels, deviceSlotPixels } from "./bar-width.js";

export interface PriceSeriesPaintContext {
  ctx: CanvasRenderingContext2D;
  chartType: ChartType;
  /** Display bars to paint. Always equal to `series.bars`. */
  bars: readonly Bar[];
  /** Prepared series plus its source-index and time mappings. */
  series: PreparedSeries;
  /** Per-chart-type inputs used by the painter. */
  options: ChartTypeOptions;
  visible: VisibleRange;
  xFor: (index: number) => number;
  yFor: (price: number) => number;
  theme: ChartTheme;
  barSpacing: number;
  plotRight: number;
  paneTop: number;
  paneBottom: number;
  /** Per-display-bar source recolor overrides from visible `barcolor` outputs. */
  barColors?: ReadonlyMap<number, StudyBarColorOverride>;
}

type PriceSeriesPainter = (context: PriceSeriesPaintContext) => void;

function candleUpColor(theme: ChartTheme): string {
  return theme.symbolUp ?? theme.candleUp ?? theme.up;
}

function candleDownColor(theme: ChartTheme): string {
  return theme.symbolDown ?? theme.candleDown ?? theme.down;
}

function borderColor(theme: ChartTheme, rising: boolean): string {
  return rising ? theme.borderUp ?? candleUpColor(theme) : theme.borderDown ?? candleDownColor(theme);
}

function lineDash(style: "solid" | "dashed" | "dotted" | undefined): number[] {
  return style === "dashed" ? [7, 5] : style === "dotted" ? [2, 4] : [];
}

function seriesColor(theme: ChartTheme): string {
  return theme.lineColor ?? theme.series;
}

function seriesWidth(theme: ChartTheme): number {
  return Math.max(0.5, theme.seriesLineWidth ?? 1.7);
}

function seriesFillAlpha(theme: ChartTheme): number {
  return theme.seriesFillVisible === false ? 0 : Math.max(0, Math.min(1, theme.seriesFillOpacity ?? 1));
}

interface ClosePoint {
  x: number;
  y: number;
}

function horizontalPixelRatio(ctx: CanvasRenderingContext2D): number {
  try {
    const transform = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
    return transform && Number.isFinite(transform.a) && transform.a > 0 ? transform.a : 1;
  } catch {
    return 1;
  }
}

function sourceBarColor(
  context: PriceSeriesPaintContext,
  index: number,
  part: "body" | "wick" | "border" | "whole",
  fallback: string,
): string {
  const override = context.barColors?.get(index);
  if (!override) return fallback;
  if (part === "body") return override.bodyColor ?? override.color ?? fallback;
  if (part === "wick") return override.wickColor ?? override.color ?? fallback;
  if (part === "border") return override.borderColor ?? override.color ?? fallback;
  return override.color ?? fallback;
}

function inHorizontalRange(x: number, plotRight: number): boolean {
  return x >= -16 && x <= plotRight + 16;
}

/** HLC and high-low have no open, so direction comes from the previous close. */
function closeIsRising(bars: readonly Bar[], index: number, fallback: Bar): boolean {
  const previous = index > 0 ? bars[index - 1] : undefined;
  if (!previous) return fallback.c >= fallback.o;
  return fallback.c >= previous.c;
}

function paintCandleGlyphs(
  context: PriceSeriesPaintContext,
  hollow: boolean,
  slotScale: number | null = null,
): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const bodyVisible = theme.candleBodyVisible !== false;
  const borderVisible = theme.candleBorderVisible === true;
  const wickVisible = theme.candleWickVisible !== false;
  const borderWidth = Math.max(0.5, theme.candleBorderWidth ?? 1);
  const hpr = horizontalPixelRatio(ctx);

  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const rising = bar.c >= bar.o;
    const themeColor = rising ? candleUpColor(theme) : candleDownColor(theme);
    const color = sourceBarColor(context, index, "body", themeColor);
    const border = sourceBarColor(context, index, "border", borderColor(theme, rising));
    const wickColor = sourceBarColor(
      context,
      index,
      "wick",
      rising ? theme.wickUp ?? candleUpColor(theme) : theme.wickDown ?? candleDownColor(theme),
    );
    // Integer-device candle geometry; body and wick share the exact same
    // device-pixel center at every DPR, matching reference platform.
    const geometry =
      slotScale == null
        ? deviceCandlePixels(x, barSpacing, hpr)
        : deviceSlotPixels(x, barSpacing, hpr, slotScale);
    const { left, bodyWidth, wickLeft, wickWidth } =
      "bodyWidth" in geometry
        ? geometry
        : { ...geometry, bodyWidth: geometry.width };
    const yHigh = Math.round(yFor(bar.h));
    const yLow = Math.round(yFor(bar.l));
    const yOpen = yFor(bar.o);
    const yClose = yFor(bar.c);
    const top = Math.round(Math.min(yOpen, yClose));
    const bottom = Math.round(Math.max(yOpen, yClose));
    const body = Math.max(1, bottom - top);

    if (wickVisible) {
      ctx.fillStyle = wickColor;
      ctx.fillRect(wickLeft, yHigh, wickWidth, Math.max(0, yLow - yHigh));
    }

    if (!bodyVisible) continue;

    const hollowBody =
      (hollow && rising) || (rising ? theme.candleHollowUp === true : theme.candleHollowDown === true);

    if (hollowBody) {
      ctx.strokeStyle = borderVisible ? border : color;
      ctx.lineWidth = borderVisible ? borderWidth : 1;
      ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, bodyWidth - 1), Math.max(1, body - 1));
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(left, top, bodyWidth, body);
      if (borderVisible) {
        ctx.strokeStyle = border;
        ctx.lineWidth = borderWidth;
        ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, bodyWidth - 1), Math.max(1, body - 1));
      }
    }
  }
}

function paintCandles(context: PriceSeriesPaintContext, hollow: boolean): void {
  paintCandleGlyphs(context, hollow);
}

/** Renko bricks fill the whole slot; line-break columns use 90% of it. */
function paintRenko(context: PriceSeriesPaintContext): void {
  paintCandleGlyphs(context, false, 1);
}

function paintLineBreak(context: PriceSeriesPaintContext): void {
  paintCandleGlyphs(context, false, 0.9);
}

function paintColumns(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const opacity = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  const borderWidth = Math.max(0.5, theme.barBorderWidth ?? 1);
  const hpr = horizontalPixelRatio(ctx);

  ctx.save();
  ctx.globalAlpha = opacity;
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const rising = bar.c >= bar.o;
    const color = sourceBarColor(context, index, "body", rising ? candleUpColor(theme) : candleDownColor(theme));
    const wickColor = sourceBarColor(context, index, "wick", color);
    const border = sourceBarColor(context, index, "border", borderColor(theme, rising));
    const { left, width: bodyWidth, wickLeft, wickWidth } = deviceSlotPixels(
      x,
      barSpacing,
      hpr,
      1,
      Math.max(1, Math.floor(hpr)),
    );
    const top = Math.round(Math.min(yFor(bar.o), yFor(bar.c)));
    const height = Math.max(1, Math.round(Math.abs(yFor(bar.c) - yFor(bar.o))));

    if (theme.candleWickVisible !== false) {
      ctx.fillStyle = wickColor;
      ctx.fillRect(wickLeft, Math.round(yFor(bar.h)), wickWidth, Math.max(0, Math.round(yFor(bar.l) - yFor(bar.h))));
    }

    ctx.fillStyle = color;
    ctx.fillRect(left, top, bodyWidth, height);
    if (theme.barBorderVisible === true) {
      ctx.strokeStyle = border;
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, bodyWidth - 1), Math.max(1, height - 1));
    }
  }
  ctx.restore();
}

function roundDevice(value: number, hpr: number): number {
  return Math.round(value * hpr) / hpr;
}

function paintBarGlyph(
  context: PriceSeriesPaintContext,
  variant: "ohlc" | "hlc" | "classic-hlc",
): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const hpr = horizontalPixelRatio(ctx);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const geometry = deviceBarPixels(x, barSpacing, hpr);
    const high = roundDevice(yFor(bar.h), hpr);
    const low = roundDevice(yFor(bar.l), hpr);
    const open = roundDevice(yFor(bar.o), hpr);
    const close = roundDevice(yFor(bar.c), hpr);
    const cap = Math.floor((geometry.width * hpr) / 2) / hpr;
    const rising = variant === "ohlc" ? bar.c >= bar.o : closeIsRising(bars, index, bar);
    const fallback = rising ? candleUpColor(theme) : candleDownColor(theme);
    const wickColor = sourceBarColor(context, index, "wick", fallback);
    const bodyColor = sourceBarColor(context, index, "body", fallback);
    const half = geometry.half;
    const right = geometry.left + geometry.width;

    ctx.fillStyle = wickColor;
    ctx.fillRect(geometry.left, high - cap, geometry.width, Math.max(geometry.width, low - high + cap * 2));

    ctx.fillStyle = bodyColor;
    const tickHeight = geometry.width;
    if (variant === "ohlc") {
      ctx.fillRect(geometry.center - geometry.tick, open - half, geometry.left - (geometry.center - geometry.tick), tickHeight);
    }
    if (variant === "classic-hlc") {
      const previous = index > 0 ? bars[index - 1] : undefined;
      if (previous) {
        const previousY = roundDevice(yFor(previous.c), hpr);
        ctx.fillStyle = theme.faint;
        ctx.fillRect(geometry.center - geometry.tick, previousY - half, geometry.left - (geometry.center - geometry.tick), tickHeight);
      }
      ctx.fillStyle = bodyColor;
    }
    ctx.fillRect(right, close - half, geometry.center + geometry.tick - right, tickHeight);
  }
  ctx.restore();
}

function paintOhlc(context: PriceSeriesPaintContext): void {
  paintBarGlyph(context, "ohlc");
}

function paintHlc(context: PriceSeriesPaintContext): void {
  paintBarGlyph(context, "hlc");
}

function paintClassicHlc(context: PriceSeriesPaintContext): void {
  paintBarGlyph(context, "classic-hlc");
}

function paintHighLow(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const hpr = horizontalPixelRatio(ctx);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    // reference platform's HiLo series reuses the candle body width (no open/close
    // ticks), so the high-low bar is nearly the full candle slot.
    const geometry = deviceCandlePixels(x, barSpacing, hpr);
    const high = Math.round(yFor(bar.h));
    const low = Math.round(yFor(bar.l));
    ctx.fillStyle = sourceBarColor(
      context,
      index,
      "wick",
      closeIsRising(bars, index, bar) ? candleUpColor(theme) : candleDownColor(theme),
    );
    ctx.fillRect(geometry.left, high, theme.candleBodyVisible === false ? 1 : geometry.bodyWidth, Math.max(1, low - high));
  }
  ctx.restore();
}

function closePoints(context: PriceSeriesPaintContext): ClosePoint[] {
  const { bars, visible, xFor, yFor } = context;
  const points: ClosePoint[] = [];
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    points.push({ x: xFor(index), y: yFor(bar.c) });
  }
  return points;
}

function traceCloseLine(
  ctx: CanvasRenderingContext2D,
  points: readonly ClosePoint[],
  step: boolean,
): void {
  const first = points[0];
  if (!first) return;
  ctx.moveTo(first.x, first.y);
  let previous = first;
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (!point) continue;
    if (step) {
      ctx.lineTo(point.x, previous.y);
      ctx.lineTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
    previous = point;
  }
}

function strokeCloseLine(
  ctx: CanvasRenderingContext2D,
  points: readonly ClosePoint[],
  step: boolean,
  color: string,
  width = 1.7,
  style: "solid" | "dashed" | "dotted" = "solid",
): void {
  if (!points.length) return;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(lineDash(style));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  traceCloseLine(ctx, points, step);
  ctx.stroke();
  ctx.restore();
}

function paintBaseline(context: PriceSeriesPaintContext): void {
  const points = closePoints(context);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return;

  const { ctx, bars, visible, theme, plotRight, paneTop, paneBottom, options } = context;
  const firstVisible = bars[visible.from] ?? bars[0];
  const baselinePrice = options.baselinePrice ?? firstVisible?.c ?? first.y;
  const baselineY = Math.max(paneTop, Math.min(paneBottom, context.yFor(baselinePrice)));

  const fillToBaseline = (): void => {
    ctx.beginPath();
    ctx.moveTo(first.x, baselineY);
    for (const point of points) ctx.lineTo(point.x, point.y);
    ctx.lineTo(last.x, baselineY);
    ctx.closePath();
  };

  const fillAlpha = seriesFillAlpha(theme);
  if (fillAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = fillAlpha;
    ctx.beginPath();
    ctx.rect(0, paneTop, plotRight, Math.max(0, baselineY - paneTop));
    ctx.clip();
    fillToBaseline();
    ctx.fillStyle = theme.upSoft;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = fillAlpha;
    ctx.beginPath();
    ctx.rect(0, baselineY, plotRight, Math.max(0, paneBottom - baselineY));
    ctx.clip();
    fillToBaseline();
    ctx.fillStyle = theme.downSoft;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = theme.muted;
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, Math.round(baselineY) + 0.5);
  ctx.lineTo(plotRight, Math.round(baselineY) + 0.5);
  ctx.stroke();
  ctx.restore();

  strokeCloseLine(ctx, points, false, seriesColor(theme), seriesWidth(theme), theme.seriesLineStyle);
}

function paintLine(context: PriceSeriesPaintContext): void {
  strokeCloseLine(
    context.ctx,
    closePoints(context),
    false,
    seriesColor(context.theme),
    seriesWidth(context.theme),
    context.theme.seriesLineStyle,
  );
}

/** Percent drawdown from the running peak, filled down to the zero line. */
function paintDrawdown(context: PriceSeriesPaintContext): void {
  const points = closePoints(context);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return;
  const { ctx, theme } = context;
  const zeroY = context.yFor(0);
  const fillAlpha = seriesFillAlpha(theme);

  if (fillAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = fillAlpha;
    ctx.beginPath();
    ctx.moveTo(first.x, zeroY);
    for (const point of points) ctx.lineTo(point.x, point.y);
    ctx.lineTo(last.x, zeroY);
    ctx.closePath();
    ctx.fillStyle = theme.downSoft;
    ctx.fill();
    ctx.restore();
  }

  strokeCloseLine(
    ctx,
    points,
    false,
    seriesColor(theme),
    seriesWidth(theme),
    theme.seriesLineStyle,
  );
}

function paintLineMarkers(context: PriceSeriesPaintContext): void {
  paintLine(context);
  const { ctx, theme, barSpacing, plotRight } = context;
  const radius = seriesWidth(theme) + 2;
  if (2 * radius >= barSpacing) return;

  const points = closePoints(context);
  ctx.save();
  ctx.fillStyle = seriesColor(theme);
  ctx.strokeStyle = theme.bg;
  ctx.lineWidth = 1.2;
  for (const point of points) {
    if (point.x < -12 || point.x > plotRight + 12) continue;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function paintStep(context: PriceSeriesPaintContext): void {
  strokeCloseLine(
    context.ctx,
    closePoints(context),
    true,
    seriesColor(context.theme),
    seriesWidth(context.theme),
    context.theme.seriesLineStyle,
  );
}

function paintArea(context: PriceSeriesPaintContext): void {
  const points = closePoints(context);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return;
  const { ctx, theme, paneTop, paneBottom } = context;

  const gradient = ctx.createLinearGradient(0, paneTop, 0, paneBottom);
  gradient.addColorStop(0, theme.seriesSoft);
  gradient.addColorStop(1, "rgba(0,0,0,0)");

  const fillAlpha = seriesFillAlpha(theme);
  if (fillAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = fillAlpha;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      if (!point) continue;
      ctx.lineTo(point.x, point.y);
    }
    ctx.lineTo(last.x, paneBottom);
    ctx.lineTo(first.x, paneBottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();
  }

  strokeCloseLine(ctx, points, false, seriesColor(theme), seriesWidth(theme), theme.seriesLineStyle);
}

function paintHlcArea(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, plotRight, paneTop, paneBottom } = context;
  const points = closePoints(context);
  if (!points.length) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, paneTop, plotRight, Math.max(0, paneBottom - paneTop));
  ctx.clip();

  let started = false;
  ctx.beginPath();
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!started) {
      ctx.moveTo(x, yFor(bar.c));
      started = true;
    } else {
      ctx.lineTo(x, yFor(bar.c));
    }
  }
  for (let index = visible.to; index >= visible.from; index -= 1) {
    const bar = bars[index];
    if (!bar) continue;
    ctx.lineTo(xFor(index), yFor(bar.l));
  }
  if (started) {
    const fillAlpha = seriesFillAlpha(theme);
    if (fillAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = fillAlpha;
      ctx.closePath();
      ctx.fillStyle = theme.seriesSoft;
      ctx.fill();
      ctx.restore();
    }
  }

  // High/low envelope.
  ctx.strokeStyle = theme.faint;
  ctx.lineWidth = 1;
  for (const field of ["h", "l"] as const) {
    ctx.beginPath();
    let drawing = false;
    for (let index = visible.from; index <= visible.to; index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      const x = xFor(index);
      const y = yFor(bar[field]);
      if (!drawing) {
        ctx.moveTo(x, y);
        drawing = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    if (drawing) ctx.stroke();
  }

  strokeCloseLine(ctx, points, false, seriesColor(theme), seriesWidth(theme), theme.seriesLineStyle);
  ctx.restore();
}

/**
 * Kagi lines are vertical strokes; yang (rising) lines are heavier than yin
 * lines, matching the traditional weight change at a reversal.
 */
function paintKagi(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const hpr = horizontalPixelRatio(ctx);
  const lineWidth = Math.max(1, Math.floor(0.3 * barSpacing * hpr)) / hpr;
  ctx.save();
  ctx.setLineDash(lineDash(theme.seriesLineStyle));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const rising = bar.c >= bar.o;
    ctx.strokeStyle = sourceBarColor(
      context,
      index,
      "whole",
      rising ? candleUpColor(theme) : candleDownColor(theme),
    );
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    const lineX = Math.round(x) + 0.5;
    ctx.moveTo(lineX, yFor(bar.o));
    ctx.lineTo(lineX, yFor(bar.c));
    ctx.stroke();
  }
  ctx.restore();
}

function paintPointFigure(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const hpr = horizontalPixelRatio(ctx);
  const opacity = Math.max(0, Math.min(1, theme.barOpacity ?? 1));

  ctx.save();
  ctx.globalAlpha = opacity;
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const boxes = Math.max(1, Math.round(bar.v));
    const boxHeight = Math.abs(yFor(bar.c) - yFor(bar.o)) / boxes;
    const rising = bar.c >= bar.o;
    const slot = deviceSlotPixels(x, barSpacing, hpr);
    const halfWidth = (rising ? slot.width : slot.width * 0.86) / 2;
    const halfHeight = boxHeight / 2;

    const color = sourceBarColor(
      context,
      index,
      "whole",
      rising ? candleUpColor(theme) : candleDownColor(theme),
    );
    if (barSpacing < 1.2 || halfHeight < 0.5 || halfWidth < 0.5) {
      ctx.fillStyle = color;
      ctx.fillRect(slot.left, roundDevice(yFor(bar.h), hpr), slot.width, Math.max(1, roundDevice(yFor(bar.l) - yFor(bar.h), hpr)));
      continue;
    }

    const lowPrice = Math.min(bar.o, bar.c);
    const boxSize = Math.abs(bar.c - bar.o) / boxes;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, Math.min(2, Math.min(halfWidth, halfHeight) * 0.3)) / hpr;
    for (let box = 0; box < boxes; box += 1) {
      const price = lowPrice + (box + 0.5) * boxSize;
      const y = yFor(price);
      ctx.beginPath();
      if (rising) {
        ctx.moveTo(x - halfWidth, y - halfHeight);
        ctx.lineTo(x + halfWidth, y + halfHeight);
        ctx.moveTo(x - halfWidth, y + halfHeight);
        ctx.lineTo(x + halfWidth, y - halfHeight);
      } else {
        ctx.ellipse(x, y, halfWidth, halfHeight, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export const PRICE_SERIES_PAINTERS: Record<ChartType, PriceSeriesPainter> = {
  candle: (context) => paintCandles(context, false),
  "candle-volume": (context) => paintCandles(context, false),
  hollow: (context) => paintCandles(context, true),
  ohlc: paintOhlc,
  hlc: paintHlc,
  "classic-hlc": paintClassicHlc,
  "high-low": paintHighLow,
  line: paintLine,
  "line-markers": paintLineMarkers,
  step: paintStep,
  area: paintArea,
  "hlc-area": paintHlcArea,
  columns: paintColumns,
  baseline: paintBaseline,
  drawdown: paintDrawdown,
  renko: paintRenko,
  "line-break": paintLineBreak,
  kagi: paintKagi,
  "point-figure": paintPointFigure,
  "heikin-ashi": (context) => paintCandles(context, false),
};

/**
 * A complete chart-type renderer. New base chart types are added by providing
 * a `prepare` function (pure source-series transform) and a `paint` function
 * (pixel-space drawing). The chart controller only needs the prepared series,
 * so sequence types can return a different display length without special
 * cases.
 */
export interface ChartTypeRenderer extends ChartTypeOption {
  prepare(bars: readonly Bar[], options?: ChartTypeOptions): PreparedSeries;
  paint(context: PriceSeriesPaintContext): void;
}

function makeRenderer(id: ChartType): ChartTypeRenderer {
  return {
    ...chartTypeOption(id),
    prepare: (bars, options) => prepareChartSeries(bars, id, options),
    paint: (context) => PRICE_SERIES_PAINTERS[id](context),
  };
}

export const CHART_TYPE_RENDERERS: Record<ChartType, ChartTypeRenderer> = {
  candle: makeRenderer("candle"),
  "candle-volume": makeRenderer("candle-volume"),
  hollow: makeRenderer("hollow"),
  ohlc: makeRenderer("ohlc"),
  hlc: makeRenderer("hlc"),
  "classic-hlc": makeRenderer("classic-hlc"),
  "high-low": makeRenderer("high-low"),
  line: makeRenderer("line"),
  "line-markers": makeRenderer("line-markers"),
  step: makeRenderer("step"),
  area: makeRenderer("area"),
  "hlc-area": makeRenderer("hlc-area"),
  columns: makeRenderer("columns"),
  baseline: makeRenderer("baseline"),
  drawdown: makeRenderer("drawdown"),
  renko: makeRenderer("renko"),
  "line-break": makeRenderer("line-break"),
  kagi: makeRenderer("kagi"),
  "point-figure": makeRenderer("point-figure"),
  "heikin-ashi": makeRenderer("heikin-ashi"),
};

export function paintPriceSeries(context: PriceSeriesPaintContext): void {
  CHART_TYPE_RENDERERS[context.chartType].paint(context);
}

export type { PriceSeriesPainter };
