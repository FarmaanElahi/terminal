import { clamp, formatAxisDate, formatCrosshairDate, formatPercent, formatPrice, roundRect } from "../core/utils.js";
import { timeTicks } from "../core/scale.js";
import { paintPriceSeries } from "./price-series.js";
import type { ChartTypeOptions, PreparedSeries } from "../core/chart-types.js";
import type { PriceScale, TimeScale } from "../core/scale.js";
import type {
  Bar,
  ChartLayout,
  ChartTheme,
  ChartType,
  Drawing,
  HoverState,
  PaneRect,
  PendingPreview,
  ScreenPoint,
  StudiesData,
  StudiesFlags,
  Timeframe,
  VisibleRange,
} from "../core/types.js";

export {
  CHART_TYPE_RENDERERS,
  PRICE_SERIES_PAINTERS,
  paintPriceSeries,
} from "./price-series.js";
export type {
  ChartTypeRenderer,
  PriceSeriesPaintContext,
  PriceSeriesPainter,
} from "./price-series.js";

export const FONT_STACK = '"Avenir Next", Avenir, "Helvetica Neue", Helvetica, Arial, sans-serif';

export type ThemeName = "dark" | "light";

export const THEMES: Record<ThemeName, ChartTheme> = {
  dark: {
    bg: "#0C1116",
    pane: "#0E151B",
    axis: "#0A0F14",
    grid: "#1A242C",
    separator: "#293640",
    text: "#DCE4E8",
    muted: "#7F909B",
    faint: "#53636D",
    up: "#52C7A4",
    down: "#E27474",
    upSoft: "rgba(82,199,164,0.20)",
    downSoft: "rgba(226,116,116,0.20)",
    accent: "#D7A45F",
    accentSoft: "rgba(215,164,95,0.14)",
    accentText: "#181006",
    series: "#7CC8D8",
    seriesSoft: "rgba(124,200,216,0.16)",
    crosshair: "#8FA1AC",
    crosshairBg: "#26323B",
    sma20: "#D7A45F",
    sma50: "#7DA9D8",
    bbLine: "rgba(125,169,216,0.52)",
    bbFill: "rgba(125,169,216,0.07)",
    rsi: "#C7A2DB",
    rsiFill: "rgba(199,162,219,0.10)",
    selection: "rgba(215,164,95,0.38)",
    drawing: "#D7A45F",
    drawingAlt: "#7DA9D8",
    chip: "#26323B",
    chipText: "#E9EFF2",
  },
  light: {
    bg: "#F7F4EC",
    pane: "#FBF8F1",
    axis: "#F1ECE1",
    grid: "#E4DDCE",
    separator: "#CFC6B5",
    text: "#20272C",
    muted: "#6E797F",
    faint: "#9AA29F",
    up: "#177F63",
    down: "#BE4E4B",
    upSoft: "rgba(23,127,99,0.16)",
    downSoft: "rgba(190,78,75,0.15)",
    accent: "#A56A25",
    accentSoft: "rgba(165,106,37,0.12)",
    accentText: "#FFF9EE",
    series: "#1B7A8A",
    seriesSoft: "rgba(27,122,138,0.12)",
    crosshair: "#5D6C74",
    crosshairBg: "#E6DFD2",
    sma20: "#A56A25",
    sma50: "#3F6FA3",
    bbLine: "rgba(63,111,163,0.55)",
    bbFill: "rgba(63,111,163,0.07)",
    rsi: "#7B4E96",
    rsiFill: "rgba(123,78,150,0.09)",
    selection: "rgba(165,106,37,0.30)",
    drawing: "#A56A25",
    drawingAlt: "#3F6FA3",
    chip: "#E6DFD2",
    chipText: "#20272C",
  },
};

export interface RenderState {
  layout: ChartLayout;
  theme: ChartTheme;
  priceScale: PriceScale;
  timeScale: TimeScale;
  /** Display bars (equal to `series.bars`). */
  bars: readonly Bar[];
  /** Prepared display series with source/time mappings. */
  series: PreparedSeries;
  /** Per-chart-type inputs used by painters. */
  options: ChartTypeOptions;
  chartType: ChartType;
  visible: VisibleRange;
  studies: StudiesData;
  show: StudiesFlags;
  timeframe: Timeframe;
  symbol: string;
  hover: HoverState | null;
  lastBar: Bar | null;
  drawings: Drawing[];
  selectedId: string | null;
  pending: PendingPreview | null;
  showCurrentPrice: boolean;
  rsiLabel: string;
  screenFor: (drawing: Drawing) => ScreenPoint[];
}

export function computeLayout(width: number, height: number, hasRsi: boolean): ChartLayout {
  const priceAxisW = width < 720 ? 56 : 64;
  const timeAxisH = 28;
  const top = 8;
  const plotRight = Math.max(80, width - priceAxisW);
  const plotBottom = Math.max(80, height - timeAxisH);
  const rsiHeight = hasRsi ? clamp((plotBottom - top) * 0.23, 76, 126) : 0;
  const gap = hasRsi ? 10 : 0;
  const mainBottom = Math.max(top + 90, plotBottom - rsiHeight - gap);
  return {
    width,
    height,
    top,
    plotLeft: 0,
    plotRight,
    plotWidth: plotRight,
    plotBottom,
    priceAxisW,
    timeAxisH,
    main: { top, bottom: mainBottom, height: mainBottom - top },
    rsi: hasRsi ? { top: mainBottom + gap, bottom: plotBottom, height: rsiHeight } : null,
    volumeHeight: clamp((mainBottom - top) * 0.14, 26, 84),
  };
}

export type LayerName = "grid" | "data" | "drawings" | "overlay";

interface Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

export class LayerStack {
  readonly host: HTMLElement;
  readonly layers: Record<LayerName, Layer>;

  constructor(host: HTMLElement) {
    this.host = host;
    const grid = createLayer(host, "grid");
    const data = createLayer(host, "data");
    const drawings = createLayer(host, "drawings");
    const overlay = createLayer(host, "overlay");
    this.layers = { grid, data, drawings, overlay };
  }

  get overlayCanvas(): HTMLCanvasElement {
    return this.layers.overlay.canvas;
  }

  resize(width: number, height: number, dpr: number): void {
    for (const { canvas, ctx } of Object.values(this.layers)) {
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  clear(name: LayerName, width: number, height: number): void {
    this.layers[name].ctx.clearRect(0, 0, width, height);
  }
}

function createLayer(host: HTMLElement, name: LayerName): Layer {
  const canvas = document.createElement("canvas");
  canvas.className = `atlas-canvas atlas-canvas--${name}`;
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = [
    "position:absolute",
    "inset:0",
    "width:100%",
    "height:100%",
    name === "overlay" ? "pointer-events:auto" : "pointer-events:none",
    "touch-action:none",
  ].join(";");
  host.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");
  return { canvas, ctx };
}

export function rsiY(value: number, pane: PaneRect): number {
  const pad = 8;
  return pane.top + pad + (1 - clamp(value, 0, 100) / 100) * (pane.height - pad * 2);
}

export function rsiValueAt(y: number, pane: PaneRect): number {
  const pad = 8;
  const t = 1 - (y - (pane.top + pad)) / Math.max(1, pane.height - pad * 2);
  return clamp(t * 100, 0, 100);
}

function priceLabel(scale: PriceScale, price: number): string {
  if (scale.mode === "percent") return formatPercent(scale.project(price), 2);
  return formatPrice(price, scale.priceSpan());
}

function strokeSeries(
  ctx: CanvasRenderingContext2D,
  values: readonly (number | null)[],
  visible: VisibleRange,
  xFor: (index: number) => number,
  yFor: (value: number) => number,
  color: string,
  width = 1.5,
  studyIndexAt?: (index: number) => number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let drawing = false;
  for (let i = visible.from; i <= visible.to; i += 1) {
    const value = values[studyIndexAt ? studyIndexAt(i) : i];
    if (value == null || !Number.isFinite(value)) {
      drawing = false;
      continue;
    }
    const x = xFor(i);
    const y = yFor(value);
    if (!drawing) {
      ctx.moveTo(x, y);
      drawing = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function drawGrid(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, priceScale, timeScale, bars, visible, timeframe, symbol } = state;
  const { width, height, plotRight, plotBottom, main, rsi, priceAxisW } = layout;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  // Axis gutters read as part of the frame, not the plot.
  ctx.fillStyle = theme.axis;
  ctx.fillRect(plotRight, 0, priceAxisW, height);
  ctx.fillRect(0, plotBottom, plotRight, height - plotBottom);
  if (rsi) {
    ctx.fillStyle = theme.pane;
    ctx.fillRect(0, rsi.top, plotRight, rsi.height);
  }

  // Watermark.
  ctx.save();
  ctx.globalAlpha = 0.04;
  ctx.fillStyle = theme.text;
  ctx.font = `700 ${clamp(main.height * 0.24, 42, 92)}px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(symbol, plotRight * 0.5, main.top + main.height * 0.42);
  ctx.restore();

  ctx.font = `11px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;

  // Horizontal price grid + axis labels.
  const priceTicks = priceScale.ticks(Math.max(3, Math.floor(main.height / 48)));
  for (const tick of priceTicks) {
    if (tick.y < main.top + 8 || tick.y > main.bottom - 8) continue;
    const y = Math.round(tick.y) + 0.5;
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "left";
    ctx.fillText(tick.label, plotRight + 8, tick.y);
  }

  // RSI guides.
  if (rsi) {
    ctx.fillStyle = theme.rsiBand ?? "rgba(199,162,219,0.035)";
    ctx.fillRect(0, rsiY(70, rsi), plotRight, rsiY(30, rsi) - rsiY(70, rsi));
    ctx.strokeStyle = theme.separator;
    ctx.beginPath();
    ctx.moveTo(0, rsi.top + 0.5);
    ctx.lineTo(width, rsi.top + 0.5);
    ctx.stroke();

    for (const level of [70, 30]) {
      const y = Math.round(rsiY(level, rsi)) + 0.5;
      ctx.save();
      ctx.strokeStyle = theme.grid;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = theme.faint;
      ctx.textAlign = "left";
      ctx.fillText(String(level), plotRight + 8, y);
    }

    ctx.fillStyle = theme.muted;
    ctx.textAlign = "left";
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.fillText(state.rsiLabel, 10, rsi.top + 12);
    ctx.font = `11px ${FONT_STACK}`;
  }

  // Vertical time grid + labels.
  const ticks = timeTicks(timeScale, visible);
  let previousYear: number | null = null;
  let lastLabelX = -Infinity;
  for (const tick of ticks) {
    const bar = bars[tick.index];
    if (!bar) continue;
    const year = new Date(bar.t).getUTCFullYear();
    const withYear = timeframe === "1M" || (previousYear !== null && year !== previousYear);
    previousYear = year;

    const x = Math.round(tick.x) + 0.5;
    const top = main.top;
    const bottom = rsi ? rsi.bottom : plotBottom;
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();

    if (tick.x - lastLabelX >= 72 && tick.x > 8 && tick.x < plotRight - 8) {
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "center";
      ctx.fillText(formatAxisDate(bar.t, timeframe, withYear), tick.x, plotBottom + 15);
      lastLabelX = tick.x;
    }
  }

  // Frame edges.
  ctx.strokeStyle = theme.separator;
  ctx.beginPath();
  ctx.moveTo(plotRight + 0.5, 0);
  ctx.lineTo(plotRight + 0.5, height);
  ctx.moveTo(0, plotBottom + 0.5);
  ctx.lineTo(width, plotBottom + 0.5);
  ctx.stroke();
}

export function drawData(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, priceScale, timeScale, bars, series, options, chartType, visible, studies, show } = state;
  const { plotRight, main, rsi } = layout;
  ctx.clearRect(0, 0, layout.width, layout.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, main.top, plotRight, main.height);
  ctx.clip();

  const xFor = (index: number): number => timeScale.xForIndex(index);
  const yFor = (price: number): number => priceScale.toY(price);

  // Volume histogram sits behind the price series. CandleVolume forces it on;
  // point & figure stores box counts in `v`, so it never renders volume.
  const showVolume =
    chartType === "candle-volume" || (show.volume && chartType !== "point-figure");
  if (showVolume) {
    let maxVolume = 0;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = bars[i];
      if (bar) maxVolume = Math.max(maxVolume, bar.v);
    }
    const volumeTop = main.bottom - layout.volumeHeight;
    const barWidth = Math.max(1, Math.min(11, timeScale.barSpacing * 0.66));
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = bars[i];
      if (!bar) continue;
      const x = xFor(i);
      if (x < -12 || x > plotRight + 12) continue;
      const height = (bar.v / Math.max(1, maxVolume)) * layout.volumeHeight;
      ctx.fillStyle = bar.c >= bar.o ? theme.upSoft : theme.downSoft;
      ctx.fillRect(x - barWidth / 2, main.bottom - height, barWidth, height);
    }
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(volumeTop) + 0.5);
    ctx.lineTo(plotRight, Math.round(volumeTop) + 0.5);
    ctx.stroke();
  }

  paintPriceSeries({
    ctx,
    chartType,
    bars,
    series,
    options,
    visible,
    xFor,
    yFor,
    theme,
    barSpacing: timeScale.barSpacing,
    plotRight,
    paneTop: main.top,
    paneBottom: main.bottom,
  });

  // Bollinger band.
  if (show.bb) {
    const { upper, lower, middle } = studies.bb;
    ctx.save();
    ctx.beginPath();
    let started = false;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const value = upper[series.studyIndexAt(i)];
      if (value == null) continue;
      const x = xFor(i);
      if (!started) { ctx.moveTo(x, yFor(value)); started = true; }
      else ctx.lineTo(x, yFor(value));
    }
    for (let i = visible.to; i >= visible.from; i -= 1) {
      const value = lower[series.studyIndexAt(i)];
      if (value == null) continue;
      ctx.lineTo(xFor(i), yFor(value));
    }
    ctx.closePath();
    ctx.fillStyle = theme.bbFill;
    ctx.fill();
    ctx.strokeStyle = theme.bbLine;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    strokeSeries(ctx, middle, visible, xFor, yFor, theme.bbLine, 1, series.studyIndexAt);
  }

  if (show.sma20) {
    strokeSeries(ctx, studies.sma20, visible, xFor, yFor, theme.sma20, 1.6, series.studyIndexAt);
  }
  if (show.sma50) {
    strokeSeries(ctx, studies.sma50, visible, xFor, yFor, theme.sma50, 1.6, series.studyIndexAt);
  }

  ctx.restore();

  // RSI pane.
  if (show.rsi && rsi) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, rsi.top, plotRight, rsi.height);
    ctx.clip();
    const values = studies.rsi;
    const rsiYFor = (value: number): number => rsiY(value, rsi);

    // Soft area under the line.
    ctx.beginPath();
    let started = false;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const value = values[series.studyIndexAt(i)];
      if (value == null) continue;
      const x = xFor(i);
      const y = rsiYFor(value);
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    if (started) {
      ctx.lineTo(xFor(visible.to), rsi.bottom - 8);
      ctx.lineTo(xFor(visible.from), rsi.bottom - 8);
      ctx.closePath();
      ctx.fillStyle = theme.rsiFill;
      ctx.fill();
    }

    strokeSeries(ctx, values, visible, xFor, rsiYFor, theme.rsi, 1.5, series.studyIndexAt);
    ctx.restore();
  }
}

export function drawDrawings(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, screenFor, drawings, selectedId, pending } = state;
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (!drawings.length && !pending) return;

  const { main, rsi } = layout;
  const bottom = rsi ? rsi.bottom : layout.plotBottom;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, main.top, layout.plotRight, bottom - main.top);
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const drawing of drawings) {
    const points = screenFor(drawing);
    const first = points[0];
    if (!first) continue;
    const selected = drawing.id === selectedId;
    const color = drawing.color ?? (drawing.type === "hline" ? theme.drawingAlt : theme.drawing);

    if (selected) {
      ctx.save();
      ctx.strokeStyle = theme.selection;
      ctx.lineWidth = 7;
      ctx.beginPath();
      if (drawing.type === "hline") {
        ctx.moveTo(0, first.y);
        ctx.lineTo(layout.plotRight, first.y);
      } else if (drawing.type === "trendline" && points[1]) {
        ctx.moveTo(first.x, first.y);
        ctx.lineTo(points[1].x, points[1].y);
      } else if (drawing.type === "rect" && points[1]) {
        ctx.rect(
          Math.min(first.x, points[1].x),
          Math.min(first.y, points[1].y),
          Math.abs(points[1].x - first.x),
          Math.abs(points[1].y - first.y),
        );
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = drawing.width;

    if (drawing.type === "hline") {
      ctx.beginPath();
      ctx.moveTo(0, first.y);
      ctx.lineTo(layout.plotRight, first.y);
      ctx.stroke();
    } else if (drawing.type === "trendline" && points[1]) {
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      ctx.lineTo(points[1].x, points[1].y);
      ctx.stroke();
    } else if (drawing.type === "rect" && points[1]) {
      const left = Math.min(first.x, points[1].x);
      const top = Math.min(first.y, points[1].y);
      const width = Math.abs(points[1].x - first.x);
      const height = Math.abs(points[1].y - first.y);
      ctx.save();
      ctx.globalAlpha = 0.10;
      ctx.fillRect(left, top, width, height);
      ctx.restore();
      ctx.strokeRect(left, top, width, height);
    }

    if (selected) {
      for (const point of points) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = theme.bg;
        ctx.fill();
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  if (pending) {
    ctx.save();
    ctx.strokeStyle = theme.accent;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    const [a, b] = pending.preview;
    if (pending.type === "hline") {
      ctx.beginPath();
      ctx.moveTo(0, a.y);
      ctx.lineTo(layout.plotRight, a.y);
      ctx.stroke();
    } else if (pending.type === "trendline") {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    } else if (pending.type === "rect") {
      ctx.strokeRect(
        Math.min(a.x, b.x),
        Math.min(a.y, b.y),
        Math.abs(b.x - a.x),
        Math.abs(b.y - a.y),
      );
    }
    ctx.restore();
  }

  ctx.restore();
}

export function drawOverlay(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, priceScale, timeScale, hover, lastBar } = state;
  const { width, plotRight, plotBottom, main, rsi, priceAxisW } = layout;
  ctx.clearRect(0, 0, width, layout.height);
  if (!lastBar) return;

  ctx.save();
  ctx.font = `11px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;

  // Current price line.
  if (state.showCurrentPrice) {
    const y = clamp(priceScale.toY(lastBar.c), main.top + 8, main.bottom - 8);
    ctx.strokeStyle = theme.accent;
    ctx.globalAlpha = 0.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);

    const label = priceLabel(priceScale, lastBar.c);
    const chipW = Math.max(46, priceAxisW - 10);
    const chipH = 18;
    roundRect(ctx, plotRight + 5, y - chipH / 2, chipW, chipH, 3);
    ctx.fillStyle = theme.accent;
    ctx.fill();
    ctx.fillStyle = theme.accentText;
    ctx.textAlign = "center";
    ctx.font = `600 10.5px ${FONT_STACK}`;
    ctx.fillText(label, plotRight + 5 + chipW / 2, y);
    ctx.font = `11px ${FONT_STACK}`;
  }

  if (hover) {
    const x = Math.round(timeScale.xForIndex(hover.index)) + 0.5;
    if (x >= 0 && x <= plotRight) {
      ctx.strokeStyle = theme.crosshair;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, main.top);
      ctx.lineTo(x, rsi ? rsi.bottom : plotBottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const inMain = hover.y >= main.top && hover.y <= main.bottom;
      const inRsi = !!rsi && hover.y >= rsi.top && hover.y <= rsi.bottom;

      if (inMain || inRsi) {
        ctx.strokeStyle = theme.crosshair;
        ctx.globalAlpha = 0.75;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, hover.y);
        ctx.lineTo(plotRight, hover.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        let label: string;
        if (inMain) label = priceLabel(priceScale, priceScale.fromY(hover.y));
        else if (rsi) label = `RSI ${rsiValueAt(hover.y, rsi).toFixed(1)}`;
        else label = "";

        const chipH = 18;
        const chipW = Math.max(52, priceAxisW - 10);
        const chipY = clamp(hover.y - chipH / 2, 1, layout.height - chipH - 1);
        roundRect(ctx, plotRight + 5, chipY, chipW, chipH, 3);
        ctx.fillStyle = theme.chip;
        ctx.fill();
        ctx.fillStyle = theme.chipText;
        ctx.textAlign = "center";
        ctx.font = `600 10.5px ${FONT_STACK}`;
        ctx.fillText(label, plotRight + 5 + chipW / 2, chipY + chipH / 2);
        ctx.font = `11px ${FONT_STACK}`;
      }

      const bar = state.bars[hover.index];
      if (bar) {
        const text = formatCrosshairDate(bar.t);
        ctx.font = `600 10.5px ${FONT_STACK}`;
        const textWidth = ctx.measureText(text).width;
        const chipW = textWidth + 18;
        const chipX = clamp(x - chipW / 2, 2, plotRight - chipW - 2);
        roundRect(ctx, chipX, plotBottom + 5, chipW, 18, 3);
        ctx.fillStyle = theme.chip;
        ctx.fill();
        ctx.fillStyle = theme.chipText;
        ctx.textAlign = "center";
        ctx.fillText(text, chipX + chipW / 2, plotBottom + 14);
      }
    }
  }

  ctx.restore();
}
