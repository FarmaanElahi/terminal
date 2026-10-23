import { clamp, formatAxisDate, formatCrosshairDate } from "../core/utils.js";
import { roundRect } from "./canvas.js";
import { drawingCapabilities, effectiveDrawingStyle, isDrawingVisibleForTimeframe } from "../core/drawings.js";
import { timeTicks } from "../core/scale.js";
import { paintPriceSeries } from "./price-series.js";
import { drawStudyBands, drawStudyEvaluations } from "./study-renderer.js";
import type { ChartTypeOptions, PreparedSeries } from "../core/chart-types.js";
import type { PriceScale, TimeScale } from "../core/scale.js";
import type { StudyEvaluation } from "../core/study-types.js";
import type { CompareOverlay } from "../core/compare.js";
import type { AlertDefinition } from "../core/alerts.js";
import type {
  Bar,
  ChartLayout,
  ChartTheme,
  ChartType,
  Drawing,
  DrawingHandleHover,
  DrawingType,
  HoverState,
  PaneRect,
  PendingPreview,
  ScreenPoint,
  StudiesData,
  StudiesFlags,
  StudyPaneRect,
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

export type ThemeName = "dark" | "light" | "high-contrast" | "colorblind";

export const THEME_NAMES: readonly ThemeName[] = ["dark", "light", "high-contrast", "colorblind"];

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
  "high-contrast": {
    bg: "#000000",
    pane: "#080A0D",
    axis: "#040506",
    grid: "#2B3038",
    separator: "#6B7280",
    text: "#FFFFFF",
    muted: "#C8D0D8",
    faint: "#8B97A3",
    up: "#4DFFB8",
    down: "#FF6B6B",
    upSoft: "rgba(77,255,184,0.24)",
    downSoft: "rgba(255,107,107,0.24)",
    accent: "#FFD166",
    accentSoft: "rgba(255,209,102,0.18)",
    accentText: "#000000",
    series: "#7DE3FF",
    seriesSoft: "rgba(125,227,255,0.18)",
    crosshair: "#FFFFFF",
    crosshairBg: "#26323B",
    sma20: "#FFD166",
    sma50: "#9BB8FF",
    bbLine: "rgba(155,184,255,0.75)",
    bbFill: "rgba(155,184,255,0.10)",
    rsi: "#E5B8FF",
    rsiFill: "rgba(229,184,255,0.12)",
    selection: "rgba(255,209,102,0.55)",
    drawing: "#FFD166",
    drawingAlt: "#7DE3FF",
    chip: "#26323B",
    chipText: "#FFFFFF",
    rsiBand: "rgba(229,184,255,0.06)",
  },
  colorblind: {
    bg: "#0B1014",
    pane: "#101820",
    axis: "#080D11",
    grid: "#22303A",
    separator: "#3A4A56",
    text: "#E8EEF2",
    muted: "#8FA4B2",
    faint: "#617887",
    up: "#56B4E9",
    down: "#E69F00",
    upSoft: "rgba(86,180,233,0.22)",
    downSoft: "rgba(230,159,0,0.22)",
    accent: "#F0E442",
    accentSoft: "rgba(240,228,66,0.14)",
    accentText: "#11150A",
    series: "#56B4E9",
    seriesSoft: "rgba(86,180,233,0.16)",
    crosshair: "#A9B8C2",
    crosshairBg: "#26323B",
    sma20: "#F0E442",
    sma50: "#CC79A7",
    bbLine: "rgba(204,121,167,0.65)",
    bbFill: "rgba(204,121,167,0.09)",
    rsi: "#009E73",
    rsiFill: "rgba(0,158,115,0.10)",
    selection: "rgba(240,228,66,0.40)",
    drawing: "#F0E442",
    drawingAlt: "#56B4E9",
    chip: "#26323B",
    chipText: "#E8EEF2",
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
  /** Declarative study framework results, separate from the legacy compact studies. */
  studyEvaluations: StudyEvaluation[];
  compareOverlays: CompareOverlay[];
  show: StudiesFlags;
  timeframe: Timeframe;
  symbol: string;
  hover: HoverState | null;
  lastBar: Bar | null;
  drawings: Drawing[];
  selectedId: string | null;
  hoveredHandle: DrawingHandleHover | null;
  pending: PendingPreview | null;
  alerts: readonly AlertDefinition[];
  showCurrentPrice: boolean;
  rsiLabel: string;
  screenFor: (drawing: Drawing) => ScreenPoint[];
}

export function computeLayout(
  width: number,
  height: number,
  hasRsi: boolean,
  hasVolumePane = false,
  studyPanes: readonly { id: string; title: string }[] = [],
): ChartLayout {
  const priceAxisW = width < 720 ? 56 : 64;
  const timeAxisH = 28;
  const top = 8;
  const plotRight = Math.max(80, width - priceAxisW);
  const plotBottom = Math.max(80, height - timeAxisH);
  const contentHeight = plotBottom - top;
  const gap = 8;
  const rsiHeight = hasRsi ? clamp(contentHeight * 0.20, 72, 118) : 0;
  const volumeHeight = hasVolumePane ? clamp(contentHeight * 0.15, 44, 84) : 0;

  let cursor = plotBottom;
  let rsi: PaneRect | null = null;
  if (hasRsi) {
    rsi = { top: cursor - rsiHeight, bottom: cursor, height: rsiHeight };
    cursor -= rsiHeight + gap;
  }
  let volume: PaneRect | null = null;
  if (hasVolumePane) {
    volume = { top: cursor - volumeHeight, bottom: cursor, height: volumeHeight };
    cursor -= volumeHeight + gap;
  }

  const paneCount = studyPanes.length;
  const availableForStudies = Math.max(0, cursor - top - 90);
  const paneHeight = paneCount
    ? clamp(availableForStudies / paneCount - gap, 36, 112)
    : 0;
  const panes: StudyPaneRect[] = [];
  let paneBottom = cursor;
  for (let index = paneCount - 1; index >= 0; index -= 1) {
    const descriptor = studyPanes[index];
    if (!descriptor) continue;
    const topEdge = paneBottom - paneHeight;
    panes[index] = {
      id: descriptor.id,
      title: descriptor.title,
      top: topEdge,
      bottom: paneBottom,
      height: paneHeight,
    };
    paneBottom = topEdge - gap;
  }
  const mainBottom = Math.max(top + 90, paneCount ? paneBottom : cursor);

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
    volume,
    rsi,
    studyPanes: panes,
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
  return scale.label(scale.project(price));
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
  const { width, height, plotRight, plotBottom, main, rsi, volume, priceAxisW } = layout;
  const lowestBottom = rsi?.bottom ?? volume?.bottom ?? plotBottom;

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
  if (volume) {
    ctx.fillStyle = theme.pane;
    ctx.fillRect(0, volume.top, plotRight, volume.height);
    ctx.strokeStyle = theme.separator;
    ctx.beginPath();
    ctx.moveTo(0, volume.top + 0.5);
    ctx.lineTo(width, volume.top + 0.5);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "left";
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.fillText("VOL", 10, volume.top + 12);
    ctx.font = `11px ${FONT_STACK}`;
  }
  for (const pane of layout.studyPanes) {
    ctx.fillStyle = theme.pane;
    ctx.fillRect(0, pane.top, plotRight, pane.height);
    ctx.strokeStyle = theme.separator;
    ctx.beginPath();
    ctx.moveTo(0, pane.top + 0.5);
    ctx.lineTo(width, pane.top + 0.5);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "left";
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.fillText(pane.title, 10, pane.top + 12);
    ctx.font = `11px ${FONT_STACK}`;
  }

  // Watermark.
  if (theme.watermarkVisible !== false) {
    ctx.save();
    ctx.globalAlpha = theme.watermarkOpacity ?? 0.04;
    ctx.fillStyle = theme.watermarkColor ?? theme.text;
    ctx.font = `700 ${clamp(main.height * 0.24, 42, 92)}px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(symbol, plotRight * 0.5, main.top + main.height * 0.42);
    ctx.restore();
  }

  ctx.font = `11px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  const gridDash = theme.gridStyle === "dashed" ? [5, 4] : theme.gridStyle === "dotted" ? [2, 4] : [];
  ctx.setLineDash(gridDash);

  // Horizontal price grid + axis labels.
  const lastPriceY =
    state.showCurrentPrice && state.lastBar
      ? clamp(priceScale.toY(state.lastBar.c), main.top + 8, main.bottom - 8)
      : null;
  const priceTicks = priceScale.ticks(Math.max(3, Math.floor(main.height / 48)));
  for (const tick of priceTicks) {
    if (tick.y < main.top + 8 || tick.y > main.bottom - 8) continue;
    const y = Math.round(tick.y) + 0.5;
    if (theme.gridHorizontalVisible !== false) {
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
    }
    // Leave room for the current-price chip so the axis does not double-label.
    if (lastPriceY != null && Math.abs(tick.y - lastPriceY) < 12) continue;
    ctx.fillStyle = theme.muted;
    ctx.textAlign = "left";
    ctx.fillText(tick.label, plotRight + 8, tick.y);
  }

  if (state.chartType === "drawdown") {
    const zeroY = Math.round(priceScale.toY(0)) + 0.5;
    if (zeroY >= main.top && zeroY <= main.bottom) {
      ctx.save();
      ctx.strokeStyle = theme.separator;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      ctx.lineTo(plotRight, zeroY);
      ctx.stroke();
      ctx.restore();
    }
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
    const bottom = lowestBottom;
    if (theme.gridVerticalVisible !== false) {
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }

    if (tick.x - lastLabelX >= 72 && tick.x > 8 && tick.x < plotRight - 8) {
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "center";
      ctx.fillText(formatAxisDate(bar.t, timeframe, withYear), tick.x, plotBottom + 15);
      lastLabelX = tick.x;
    }
  }

  // Frame edges.
  ctx.setLineDash([]);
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
  const { plotRight, main, rsi, volume } = layout;
  ctx.clearRect(0, 0, layout.width, layout.height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, main.top, plotRight, main.height);
  ctx.clip();

  const xFor = (index: number): number => timeScale.xForIndex(index);
  const yFor = (price: number): number => priceScale.toY(price);

  // Volume histogram sits behind the price series unless a dedicated pane is
  // available. CandleVolume forces it on; point & figure stores box counts in
  // `v`, so it never renders volume.
  const showVolume =
    chartType === "candle-volume" || (show.volume && chartType !== "point-figure");
  let maxVolume = 0;
  if (showVolume) {
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = bars[i];
      if (bar) maxVolume = Math.max(maxVolume, bar.v);
    }
  }
  if (showVolume && !volume) {
    const volumeTop = main.bottom - layout.volumeHeight;
    const barWidth = Math.max(1, Math.min(11, timeScale.barSpacing * 0.66));
    const volumeUp = theme.volumeUp ?? theme.upSoft;
    const volumeDown = theme.volumeDown ?? theme.downSoft;
    ctx.save();
    ctx.globalAlpha = theme.volumeOpacity ?? 1;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = bars[i];
      if (!bar) continue;
      const x = xFor(i);
      if (x < -12 || x > plotRight + 12) continue;
      const height = (bar.v / Math.max(1, maxVolume)) * layout.volumeHeight;
      ctx.fillStyle = bar.c >= bar.o ? volumeUp : volumeDown;
      ctx.fillRect(x - barWidth / 2, main.bottom - height, barWidth, height);
    }
    ctx.restore();
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(volumeTop) + 0.5);
    ctx.lineTo(plotRight, Math.round(volumeTop) + 0.5);
    ctx.stroke();
  }

  // Generic volume studies draw into the lower chart band before the price
  // series, so candles/wicks stay legible and the time axis remains shared.
  drawStudyBands(ctx, state);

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

  for (const overlay of state.compareOverlays) {
    const byTime = new Map(overlay.points.map((point) => [point.t, point.value]));
    ctx.save();
    ctx.beginPath();
    let started = false;
    for (let index = visible.from; index <= visible.to; index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      const value = byTime.get(bar.t);
      if (value == null || !Number.isFinite(value)) {
        started = false;
        continue;
      }
      const x = xFor(index);
      const y = yFor(value);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = overlay.color;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.9;
    ctx.stroke();
    ctx.restore();
  }

  // Price studies do not share a value domain with the drawdown series.
  const showPriceStudies = chartType !== "drawdown";

  // Bollinger band.
  if (show.bb && showPriceStudies) {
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

  if (show.sma20 && showPriceStudies) {
    strokeSeries(ctx, studies.sma20, visible, xFor, yFor, theme.sma20, 1.6, series.studyIndexAt);
  }
  if (show.sma50 && showPriceStudies) {
    strokeSeries(ctx, studies.sma50, visible, xFor, yFor, theme.sma50, 1.6, series.studyIndexAt);
  }

  ctx.restore();

  // Dedicated volume pane with an independent visible-range maximum.
  if (showVolume && volume) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, volume.top, plotRight, volume.height);
    ctx.clip();
    const barWidth = Math.max(1, Math.min(11, timeScale.barSpacing * 0.66));
    const innerHeight = Math.max(8, volume.height - 18);
    const volumeUp = theme.volumeUp ?? theme.upSoft;
    const volumeDown = theme.volumeDown ?? theme.downSoft;
    ctx.globalAlpha = theme.volumeOpacity ?? 1;
    for (let i = visible.from; i <= visible.to; i += 1) {
      const bar = bars[i];
      if (!bar) continue;
      const x = xFor(i);
      if (x < -12 || x > plotRight + 12) continue;
      const height = (bar.v / Math.max(1, maxVolume)) * innerHeight;
      ctx.fillStyle = bar.c >= bar.o ? volumeUp : volumeDown;
      ctx.fillRect(x - barWidth / 2, volume.bottom - height, barWidth, height);
    }
    ctx.restore();
  }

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

  drawStudyEvaluations(ctx, state);
}

function drawDrawingShape(
  ctx: CanvasRenderingContext2D,
  type: DrawingType,
  points: readonly ScreenPoint[],
  plotRight: number,
  plotBottom: number,
): void {
  const first = points[0];
  if (!first) return;
  ctx.beginPath();

  if (type === "hline") {
    ctx.moveTo(0, first.y);
    ctx.lineTo(plotRight, first.y);
    return;
  }
  if (type === "vline") {
    ctx.moveTo(first.x, 0);
    ctx.lineTo(first.x, plotBottom);
    return;
  }
  if (type === "cross") {
    ctx.moveTo(0, first.y);
    ctx.lineTo(plotRight, first.y);
    ctx.moveTo(first.x, 0);
    ctx.lineTo(first.x, plotBottom);
    return;
  }
  if (type === "trendline" || type === "arrow") {
    const second = points[1];
    if (!second) return;
    ctx.moveTo(first.x, first.y);
    ctx.lineTo(second.x, second.y);
    return;
  }
  if (type === "ray") {
    const second = points[1];
    if (!second) return;
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    const length = Math.hypot(dx, dy) || 1;
    const reach = Math.max(plotRight, plotBottom) * 2;
    ctx.moveTo(first.x, first.y);
    ctx.lineTo(first.x + (dx / length) * reach, first.y + (dy / length) * reach);
    return;
  }
  if (type === "channel") {
    const [a, b, c] = points;
    if (!a || !b || !c) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const offset = (c.x - a.x) * nx + (c.y - a.y) * ny;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo(a.x + nx * offset, a.y + ny * offset);
    ctx.lineTo(b.x + nx * offset, b.y + ny * offset);
    return;
  }
  if (type === "rect") {
    const second = points[1];
    if (!second) return;
    ctx.rect(
      Math.min(first.x, second.x),
      Math.min(first.y, second.y),
      Math.abs(second.x - first.x),
      Math.abs(second.y - first.y),
    );
    return;
  }
  if (type === "ellipse") {
    const second = points[1];
    if (!second) return;
    ctx.ellipse(
      (first.x + second.x) / 2,
      (first.y + second.y) / 2,
      Math.max(1, Math.abs(second.x - first.x) / 2),
      Math.max(1, Math.abs(second.y - first.y) / 2),
      0,
      0,
      Math.PI * 2,
    );
    return;
  }
  if (type === "triangle") {
    const [a, b, c] = points;
    if (!a || !b || !c) return;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    return;
  }
  if (type === "arc") {
    const [a, b, c] = points;
    if (!a || !b || !c) return;
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    return;
  }
  if (type === "polyline") {
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      if (!point) continue;
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    }
    return;
  }
  if (type === "callout") {
    const second = points[1] ?? first;
    ctx.moveTo(first.x, first.y);
    ctx.lineTo(second.x, second.y);
    return;
  }
}

function fillDrawingShape(
  ctx: CanvasRenderingContext2D,
  type: DrawingType,
  points: readonly ScreenPoint[],
  theme: ChartTheme,
  style: ReturnType<typeof effectiveDrawingStyle>,
): void {
  const first = points[0];
  if (!first) return;
  const fill = style.fillColor ?? (type === "triangle" || type === "ellipse" ? theme.accentSoft : theme.seriesSoft);
  ctx.save();
  ctx.globalAlpha = type === "channel" ? Math.min(style.fillOpacity, 0.3) : style.fillOpacity;
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (type === "rect" || type === "ellipse") {
    const second = points[1];
    if (!second) {
      ctx.restore();
      return;
    }
    if (type === "rect") {
      ctx.rect(
        Math.min(first.x, second.x),
        Math.min(first.y, second.y),
        Math.abs(second.x - first.x),
        Math.abs(second.y - first.y),
      );
    } else {
      ctx.ellipse(
        (first.x + second.x) / 2,
        (first.y + second.y) / 2,
        Math.max(1, Math.abs(second.x - first.x) / 2),
        Math.max(1, Math.abs(second.y - first.y) / 2),
        0,
        0,
        Math.PI * 2,
      );
    }
  } else if (type === "triangle") {
    const [a, b, c] = points;
    if (!a || !b || !c) {
      ctx.restore();
      return;
    }
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
  } else if (type === "channel") {
    const [a, b, c] = points;
    if (!a || !b || !c) {
      ctx.restore();
      return;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length;
    const ny = dx / length;
    const offset = (c.x - a.x) * nx + (c.y - a.y) * ny;
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x + nx * offset, b.y + ny * offset);
    ctx.lineTo(a.x + nx * offset, a.y + ny * offset);
    ctx.closePath();
  } else {
    ctx.restore();
    return;
  }
  ctx.fill();
  ctx.restore();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, a: ScreenPoint, b: ScreenPoint, size = 8): void {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - Math.cos(angle - 0.45) * size, b.y - Math.sin(angle - 0.45) * size);
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - Math.cos(angle + 0.45) * size, b.y - Math.sin(angle + 0.45) * size);
  ctx.stroke();
}

function extendedSegment(
  points: readonly ScreenPoint[],
  style: ReturnType<typeof effectiveDrawingStyle>,
  plotRight: number,
  plotBottom: number,
): ScreenPoint[] {
  const [first, second] = points;
  if (!first || !second) return [...points];
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const length = Math.hypot(dx, dy) || 1;
  const reach = Math.max(plotRight, plotBottom) * 3;
  const start = style.extendLeft
    ? { x: first.x - (dx / length) * reach, y: first.y - (dy / length) * reach }
    : first;
  const end = style.extendRight
    ? { x: second.x + (dx / length) * reach, y: second.y + (dy / length) * reach }
    : second;
  return [start, end, ...points.slice(2)];
}

function drawEndpoint(
  ctx: CanvasRenderingContext2D,
  point: ScreenPoint,
  other: ScreenPoint,
  kind: "none" | "arrow" | "circle" | "square",
  color: string,
  size: number,
): void {
  if (kind === "none") return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  if (kind === "arrow") {
    drawArrowHead(ctx, other, point, size);
  } else if (kind === "circle") {
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(2.5, size * 0.38), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const half = Math.max(2.5, size * 0.34);
    ctx.fillRect(point.x - half, point.y - half, half * 2, half * 2);
  }
  ctx.restore();
}

function drawStatsChip(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  theme: ChartTheme,
  align: "left" | "right" = "left",
): void {
  ctx.save();
  ctx.font = `600 9.5px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  const width = ctx.measureText(text).width + 10;
  const left = align === "right" ? x - width : x;
  roundRect(ctx, left, y - 8, width, 16, 3);
  ctx.fillStyle = theme.chip;
  ctx.fill();
  ctx.fillStyle = theme.chipText;
  ctx.fillText(text, left + 5, y + 0.5);
  ctx.restore();
}

function drawTextLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchor: ScreenPoint,
  theme: ChartTheme,
  style: ReturnType<typeof effectiveDrawingStyle>,
  offsetX = 0,
  offsetY = 0,
): void {
  ctx.save();
  const weight = style.bold ? "700" : "500";
  const italic = style.italic ? "italic " : "";
  ctx.font = `${italic}${weight} ${style.textSize}px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  const width = Math.max(44, ctx.measureText(text).width + 16);
  const height = Math.max(22, style.textSize + 11);
  const left =
    style.textAlign === "center"
      ? anchor.x - width / 2 + offsetX
      : style.textAlign === "right"
        ? anchor.x - width + offsetX
        : anchor.x + offsetX;
  const top = anchor.y + offsetY - height / 2;
  roundRect(ctx, left, top, width, height, 3);
  ctx.fillStyle = style.textBackground ?? theme.chip;
  ctx.fill();
  ctx.strokeStyle = style.color ?? theme.drawing;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = style.textColor ?? theme.chipText;
  ctx.textAlign = style.textAlign;
  const textX = style.textAlign === "center" ? left + width / 2 : style.textAlign === "right" ? left + width - 8 : left + 8;
  ctx.fillText(text, textX, top + height / 2);
  ctx.restore();
}

export function drawDrawings(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, screenFor, drawings, selectedId, hoveredHandle, pending, priceScale, timeframe } = state;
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
    if (drawing.hidden || !isDrawingVisibleForTimeframe(drawing, timeframe)) continue;
    const points = screenFor(drawing);
    const first = points[0];
    if (!first) continue;
    const selected = drawing.id === selectedId;
    const style = effectiveDrawingStyle(drawing);
    const capabilities = drawingCapabilities(drawing.type);
    const color = style.color ?? (drawing.type === "hline" || drawing.type === "vline" ? theme.drawingAlt : theme.drawing);
    const dash = style.dash === "dashed" ? [7, 5] : style.dash === "dotted" ? [2, 4] : [];
    const shapePoints =
      drawing.type === "trendline" || drawing.type === "ray"
        ? extendedSegment(points, style, layout.plotRight, bottom)
        : points;

    if (selected) {
      ctx.save();
      ctx.strokeStyle = theme.selection;
      ctx.lineWidth = Math.max(7, style.width + 4);
      drawDrawingShape(ctx, drawing.type, shapePoints, layout.plotRight, bottom);
      ctx.stroke();
      ctx.restore();
    }

    fillDrawingShape(ctx, drawing.type, points, theme, style);
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = style.width;
    drawDrawingShape(ctx, drawing.type, shapePoints, layout.plotRight, bottom);
    ctx.stroke();
    ctx.restore();

    if (drawing.type === "arrow" && points[1]) {
      drawArrowHead(ctx, first, points[1], style.arrowSize);
    }
    if (capabilities.endpoints && points.length >= 2) {
      const last = points[points.length - 1];
      const previous = points[points.length - 2];
      if (last && previous) {
        drawEndpoint(ctx, first, points[1] ?? first, style.endpointStart, color, style.arrowSize);
        if (drawing.type !== "arrow") {
          drawEndpoint(ctx, last, previous, style.endpointEnd, color, style.arrowSize);
        }
      }
    }
    if (capabilities.stats && style.showMiddlePoint && points.length >= 2) {
      ctx.save();
      ctx.fillStyle = color;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1];
        const b = points[index];
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (drawing.type === "text") {
      drawTextLabel(ctx, drawing.text ?? "Text", first, theme, style, 6, 0);
    } else if (drawing.type === "callout" && points[1]) {
      drawTextLabel(ctx, drawing.text ?? "Note", points[1], theme, style, 8, -8);
    }
    if (capabilities.stats) {
      const prices = drawing.points.map((point) => point.price);
      if (style.showPriceLabels) {
        for (let index = 0; index < points.length; index += 1) {
          const point = points[index];
          if (!point) continue;
          drawStatsChip(ctx, priceLabel(priceScale, drawing.points[index]?.price ?? 0), point.x + 7, point.y - 11, theme);
        }
      }
      if (style.showPriceRange && prices.length) {
        const low = Math.min(...prices);
        const high = Math.max(...prices);
        drawStatsChip(ctx, `${priceLabel(priceScale, low)} – ${priceLabel(priceScale, high)}`, (points.at(-1)?.x ?? first.x) + 7, (points.at(-1)?.y ?? first.y) + 16, theme);
      }
      if (style.showPercentChange && prices.length >= 2) {
        const startPrice = prices[0] ?? 0;
        const endPrice = prices[prices.length - 1] ?? startPrice;
        const change = startPrice ? ((endPrice - startPrice) / startPrice) * 100 : 0;
        drawStatsChip(ctx, `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`, (points.at(-1)?.x ?? first.x) + 7, (points.at(-1)?.y ?? first.y) + 34, theme);
      }
    }

    if (selected) {
      for (let index = 0; index < points.length; index += 1) {
        const point = points[index];
        if (!point) continue;
        const hovered = hoveredHandle?.drawingId === drawing.id && hoveredHandle.index === index;
        const radius = hovered ? 6.5 : 5;
        if (hovered) {
          ctx.beginPath();
          ctx.arc(point.x, point.y, radius + 3, 0, Math.PI * 2);
          ctx.strokeStyle = theme.selection;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = hovered ? theme.accent : theme.bg;
        ctx.fill();
        ctx.strokeStyle = hovered ? theme.text : theme.accent;
        ctx.lineWidth = hovered ? 2 : 1.5;
        ctx.stroke();
      }
    }
  }

  if (pending) {
    ctx.save();
    ctx.strokeStyle = theme.accent;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    drawDrawingShape(ctx, pending.type, pending.points, layout.plotRight, bottom);
    ctx.stroke();
    if (pending.type === "arrow" && pending.points[1]) {
      drawArrowHead(ctx, pending.points[0] ?? pending.points[1], pending.points[1]);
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

  // Current price line and label can be enabled independently.
  const currentY = priceScale.toY(lastBar.c);
  const hoverNearCurrent =
    !!hover && hover.y >= main.top && hover.y <= main.bottom && Math.abs(hover.y - currentY) < 22;
  const lastPriceColor = theme.lastPriceColor ?? theme.accent;
  const showPriceLine =
    state.showCurrentPrice && theme.lastPriceVisible !== false && theme.priceLineVisible !== false;
  const showPriceLabel =
    state.showCurrentPrice && theme.lastPriceVisible !== false && theme.lastPriceLabelVisible !== false;
  if (showPriceLine || showPriceLabel) {
    const y = clamp(currentY, main.top + 8, main.bottom - 8);
    if (showPriceLine) {
      ctx.strokeStyle = lastPriceColor;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }

    if (showPriceLabel && !hoverNearCurrent) {
      const label = priceLabel(priceScale, lastBar.c);
      const chipW = Math.max(46, priceAxisW - 10);
      const chipH = 18;
      roundRect(ctx, plotRight + 5, y - chipH / 2, chipW, chipH, 3);
      ctx.fillStyle = lastPriceColor;
      ctx.fill();
      ctx.fillStyle = theme.accentText;
      ctx.textAlign = "center";
      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillText(label, plotRight + 5 + chipW / 2, y);
      ctx.font = `11px ${FONT_STACK}`;
    }
  }

  // Price alert levels are painted from the live alert engine.
  if (theme.alertLinesVisible !== false) {
    const alertDash =
      theme.alertLineStyle === "solid" ? [] : theme.alertLineStyle === "dotted" ? [1, 3] : [5, 4];
    for (const alert of state.alerts) {
      const y = priceScale.toY(alert.price);
      if (y < main.top + 8 || y > main.bottom - 8) continue;
      ctx.save();
      ctx.strokeStyle = theme.alertLineColor ?? theme.accent;
      ctx.globalAlpha = alert.enabled ? 0.9 : 0.4;
      ctx.setLineDash(alertDash);
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(plotRight, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.restore();

      if (theme.alertLabelsVisible !== false) {
        const text = alert.label.length > 32 ? `${alert.label.slice(0, 31)}…` : alert.label;
        ctx.save();
        ctx.font = `600 10px ${FONT_STACK}`;
        const textWidth = ctx.measureText(text).width;
        const chipW = Math.min(plotRight - 12, textWidth + 16);
        const chipX = Math.max(4, plotRight - chipW - 6);
        const chipY = clamp(y - 16, main.top + 2, main.bottom - 16);
        roundRect(ctx, chipX, chipY, chipW, 14, 3);
        ctx.fillStyle = theme.chip;
        ctx.globalAlpha = 0.94;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = theme.chipText;
        ctx.textAlign = "left";
        ctx.fillText(text, chipX + 8, chipY + 7);
        ctx.restore();
      }
    }
  }

  if (hover && theme.crosshairVisible !== false) {
    const x = Math.round(timeScale.xForIndex(hover.index)) + 0.5;
    if (x >= 0 && x <= plotRight) {
      const crosshairDash = theme.crosshairStyle === "solid" ? [] : theme.crosshairStyle === "dotted" ? [1, 3] : [3, 3];
      ctx.strokeStyle = theme.crosshair;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash(crosshairDash);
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
        ctx.setLineDash(crosshairDash);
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
        ctx.fillStyle = theme.crosshairLabelBackground ?? theme.chip;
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
