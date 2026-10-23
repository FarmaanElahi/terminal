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
import { barSlotWidth } from "./bar-width.js";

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

function barWidthMultiplier(theme: ChartTheme): number {
  return theme.barWidth === "thin" ? 0.65 : theme.barWidth === "thick" ? 1.35 : 1;
}

function barStrokeWidth(theme: ChartTheme): number {
  return theme.barWidth === "thin" ? 1 : theme.barWidth === "thick" ? 2 : 1.4;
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

function bodyWidth(barSpacing: number): number {
  return barSlotWidth(barSpacing);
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

function paintCandles(context: PriceSeriesPaintContext, hollow: boolean): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const width = bodyWidth(barSpacing);
  const bodyVisible = theme.candleBodyVisible !== false;
  const borderVisible = theme.candleBorderVisible === true;
  const wickVisible = theme.candleWickVisible !== false;
  const borderWidth = Math.max(0.5, theme.candleBorderWidth ?? 1);

  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const rising = bar.c >= bar.o;
    const color = rising ? candleUpColor(theme) : candleDownColor(theme);
    const border = borderColor(theme, rising);
    const wickColor = rising
      ? theme.wickUp ?? candleUpColor(theme)
      : theme.wickDown ?? candleDownColor(theme);
    const yHigh = yFor(bar.h);
    const yLow = yFor(bar.l);
    const yOpen = yFor(bar.o);
    const yClose = yFor(bar.c);

    if (wickVisible) {
      ctx.strokeStyle = wickColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const wickX = Math.round(x) + 0.5;
      ctx.moveTo(wickX, yHigh);
      ctx.lineTo(wickX, yLow);
      ctx.stroke();
    }

    if (!bodyVisible) continue;

    const left = Math.round(x - width / 2);
    const top = Math.round(Math.min(yOpen, yClose));
    const body = Math.max(1, Math.round(Math.abs(yClose - yOpen)));
    const fillWidth = Math.max(1, Math.round(width));
    const hollowBody =
      (hollow && rising) || (rising ? theme.candleHollowUp === true : theme.candleHollowDown === true);

    if (hollowBody) {
      ctx.strokeStyle = borderVisible ? border : color;
      ctx.lineWidth = borderVisible ? borderWidth : 1;
      ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, fillWidth - 1), Math.max(1, body - 1));
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(left, top, fillWidth, body);
      if (borderVisible) {
        ctx.strokeStyle = border;
        ctx.lineWidth = borderWidth;
        ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, fillWidth - 1), Math.max(1, body - 1));
      }
    }
  }
}

function paintColumns(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const width = Math.max(
    1,
    Math.round(bodyWidth(barSpacing) * barWidthMultiplier(theme)),
  );
  const opacity = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  const borderWidth = Math.max(0.5, theme.barBorderWidth ?? 1);

  ctx.save();
  ctx.globalAlpha = opacity;
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;

    const rising = bar.c >= bar.o;
    const color = rising ? candleUpColor(theme) : candleDownColor(theme);
    const wickX = Math.round(x) + 0.5;
    const top = Math.round(Math.min(yFor(bar.o), yFor(bar.c)));
    const height = Math.max(1, Math.round(Math.abs(yFor(bar.c) - yFor(bar.o))));

    if (theme.candleWickVisible !== false) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(wickX, yFor(bar.h));
      ctx.lineTo(wickX, yFor(bar.l));
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x - width / 2), top, width, height);
    if (theme.barBorderVisible === true) {
      ctx.strokeStyle = borderColor(theme, rising);
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(
        Math.round(x - width / 2) + 0.5,
        top + 0.5,
        Math.max(1, width - 1),
        Math.max(1, height - 1),
      );
    }
  }
  ctx.restore();
}

function paintOhlc(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const tick = Math.max(2, Math.min(5, barSpacing * 0.34));
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const wickX = Math.round(x) + 0.5;
    const yOpen = yFor(bar.o);
    const yClose = yFor(bar.c);

    ctx.strokeStyle = bar.c >= bar.o ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = barStrokeWidth(theme);
    ctx.beginPath();
    ctx.moveTo(wickX, yFor(bar.h));
    ctx.lineTo(wickX, yFor(bar.l));
    ctx.moveTo(wickX - tick, yOpen);
    ctx.lineTo(wickX, yOpen);
    ctx.moveTo(wickX, yClose);
    ctx.lineTo(wickX + tick, yClose);
    ctx.stroke();
  }
  ctx.restore();
}

function paintHlc(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const tick = Math.max(2, Math.min(5, barSpacing * 0.34));
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const wickX = Math.round(x) + 0.5;
    const yClose = yFor(bar.c);

    ctx.strokeStyle = closeIsRising(bars, index, bar) ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = barStrokeWidth(theme);
    ctx.beginPath();
    ctx.moveTo(wickX, yFor(bar.h));
    ctx.lineTo(wickX, yFor(bar.l));
    ctx.moveTo(wickX, yClose);
    ctx.lineTo(wickX + tick, yClose);
    ctx.stroke();
  }
  ctx.restore();
}

function paintClassicHlc(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, barSpacing, plotRight } = context;
  const tick = Math.max(2, Math.min(5, barSpacing * 0.34));
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const wickX = Math.round(x) + 0.5;
    const yClose = yFor(bar.c);
    const previous = index > 0 ? bars[index - 1] : undefined;

    ctx.strokeStyle = closeIsRising(bars, index, bar) ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = barStrokeWidth(theme);
    ctx.beginPath();
    ctx.moveTo(wickX, yFor(bar.h));
    ctx.lineTo(wickX, yFor(bar.l));
    ctx.moveTo(wickX, yClose);
    ctx.lineTo(wickX + tick, yClose);
    ctx.stroke();

    if (previous) {
      const yPrevious = yFor(previous.c);
      ctx.strokeStyle = theme.faint;
      ctx.beginPath();
      ctx.moveTo(wickX - tick, yPrevious);
      ctx.lineTo(wickX, yPrevious);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function paintHighLow(context: PriceSeriesPaintContext): void {
  const { ctx, bars, visible, xFor, yFor, theme, plotRight } = context;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, theme.barOpacity ?? 1));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const strokeX = Math.round(x) + 0.5;

    ctx.strokeStyle = closeIsRising(bars, index, bar) ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = barStrokeWidth(theme);
    ctx.beginPath();
    ctx.moveTo(strokeX, yFor(bar.h));
    ctx.lineTo(strokeX, yFor(bar.l));
    ctx.stroke();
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
  if (barSpacing < 6) return;

  const radius = Math.min(3.2, Math.max(1.8, barSpacing * 0.2)) * barWidthMultiplier(theme);
  const points = closePoints(context);
  ctx.save();
  ctx.fillStyle = seriesColor(theme);
  ctx.strokeStyle = theme.pane;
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
  const { ctx, bars, visible, xFor, yFor, theme, plotRight } = context;
  const weight = seriesWidth(theme) / 1.7;
  ctx.save();
  ctx.setLineDash(lineDash(theme.seriesLineStyle));
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const x = xFor(index);
    if (!inHorizontalRange(x, plotRight)) continue;
    const rising = bar.c >= bar.o;
    ctx.strokeStyle = rising ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = (rising ? 2.2 : 1.3) * weight;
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
  const widthScale = barWidthMultiplier(theme);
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
    const radius = Math.min(barSpacing * 0.32, boxHeight * 0.34, 7) * widthScale;
    const rising = bar.c >= bar.o;

    // At low zoom, fall back to one crisp column per P&F column instead of
    // drawing unreadable sub-pixel glyphs.
    if (barSpacing < 1.2 || radius < 0.8) {
      ctx.strokeStyle = rising ? candleUpColor(theme) : candleDownColor(theme);
      ctx.lineWidth = 1;
      ctx.beginPath();
      const columnX = Math.round(x) + 0.5;
      ctx.moveTo(columnX, yFor(bar.h));
      ctx.lineTo(columnX, yFor(bar.l));
      ctx.stroke();
      continue;
    }

    const lowPrice = Math.min(bar.o, bar.c);
    const boxSize = Math.abs(bar.c - bar.o) / boxes;
    ctx.strokeStyle = rising ? candleUpColor(theme) : candleDownColor(theme);
    ctx.lineWidth = Math.max(1, Math.min(2, radius * 0.6));
    for (let box = 0; box < boxes; box += 1) {
      const price = lowPrice + (box + 0.5) * boxSize;
      const y = yFor(price);
      ctx.beginPath();
      if (rising) {
        ctx.moveTo(x - radius, y - radius);
        ctx.lineTo(x + radius, y + radius);
        ctx.moveTo(x - radius, y + radius);
        ctx.lineTo(x + radius, y - radius);
      } else {
        ctx.arc(x, y, radius, 0, Math.PI * 2);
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
  renko: (context) => paintCandles(context, false),
  "line-break": paintColumns,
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
