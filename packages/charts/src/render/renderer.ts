import { clamp, formatAxisDate, formatCrosshairDate } from "../core/utils.js";
import { roundRect } from "./canvas.js";
import { drawingCapabilities, effectiveDrawingStyle, isDrawingVisibleForTimeframe } from "../core/drawings.js";
import { buildDrawingGeometry } from "../core/drawing-geometry.js";
import type { DrawingGeometry, DrawingPrimitive, DrawingProjection } from "../core/drawing-geometry.js";
import { timeTicks } from "../core/scale.js";
import { isMonthOrLongerTimeframe } from "../core/timeframe.js";
import { paintPriceSeries } from "./price-series.js";
import {
  drawStudyBackgrounds,
  drawStudyBands,
  drawStudyEvaluations,
  drawStudySyntheticSeries,
  layoutStudyPriceLabels,
  resolvedStudyBarColors,
  studyPriceLabels,
} from "./study-renderer.js";
import type { StudyPriceLabel } from "./study-renderer.js";
import type { ChartTypeOptions, PreparedSeries } from "../core/chart-types.js";
import type { PriceScale, TimeScale } from "../core/scale.js";
import { BoundCanvas } from "./bound-canvas.js";
import type { CanvasRenderingInfo } from "./bound-canvas.js";
import type { LayerId, LayerSnapshot } from "./render-source.js";
import type { StudyBarColorOverride, StudyEvaluation } from "../core/study-types.js";
import type { CompareOverlay } from "../core/compare.js";
import { alertConstantLevel } from "@terminal/alerts-core";
import type { AlertDefinition } from "@terminal/alerts-core";
import { alertLineChip, alertLineChipVisible } from "../core/alert-line.js";
import type { AlertLineChip } from "../core/alert-line.js";
import { normalizePaneHeights, visiblePaneIds } from "../core/pane-layout.js";
import { barSlotWidth } from "./bar-width.js";
import type { PaneLayoutState } from "../core/pane-layout.js";
import type {
  Bar,
  ChartLayout,
  ChartTheme,
  ChartType,
  Drawing,
  DrawingHandleHover,
  DrawingStyle,
  DrawingType,
  HoverState,
  PaneLayoutRect,
  PaneRect,
  PaneScaleRect,
  PendingPreview,
  ScreenPoint,
  SessionInfo,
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
  },
  colorblind: {
    bg: "#0B1014",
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

export interface AlertMarker {
  id: string;
  alertId: string;
  label: string;
  time: number;
  value: number;
  paneId?: string;
  scaleId?: string | null;
}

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
  /** Declarative study framework results, rendered by the generic study pipeline. */
  studyEvaluations: StudyEvaluation[];
  compareOverlays: CompareOverlay[];
  timeframe: Timeframe;
  /** Exchange timezone used for axis/crosshair labels. */
  timezone?: string;
  /** Exchange session used for session-anchored grid boundaries. */
  session?: SessionInfo;
  symbol: string;
  hover: HoverState | null;
  lastBar: Bar | null;
  drawings: Drawing[];
  selectedId: string | null;
  hoveredHandle: DrawingHandleHover | null;
  pending: PendingPreview | null;
  alerts: readonly AlertDefinition[];
  alertMarkers: readonly AlertMarker[];
  showCurrentPrice: boolean;
  paneScales?: ReadonlyMap<string, PriceScale>;
  /** Real timestamp for a display index, including projected empty margins. */
  timeAt: (index: number) => number;
  screenFor: (drawing: Drawing) => ScreenPoint[];
}

export function computeLayout(
  width: number,
  height: number,
  studyPanes: readonly { id: string; title: string }[] = [],
): ChartLayout {
  const priceAxisW = width < 720 ? 56 : 64;
  const timeAxisH = 28;
  const top = 8;
  const plotRight = Math.max(80, width - priceAxisW);
  const plotBottom = Math.max(80, height - timeAxisH);
  const gap = 8;
  const paneCount = studyPanes.length;
  const availableForStudies = Math.max(0, plotBottom - top - 90);
  const paneHeight = paneCount
    ? clamp(availableForStudies / paneCount - gap, 36, 112)
    : 0;
  const panes: StudyPaneRect[] = [];
  let paneBottom = plotBottom;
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
  const mainBottom = Math.max(top + 90, paneCount ? paneBottom : plotBottom);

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
    studyPanes: panes,
    volumeHeight: clamp((mainBottom - top) * 0.14, 26, 84),
  };
}

/**
 * Layout the pane stack for the current cell. Pane heights are normalized to
 * the available plot area; when their minimum heights overflow, the returned
 * scrollExtent tells the shell how far the stack can scroll.
 */
export function computePaneLayout(
  width: number,
  height: number,
  paneLayout: PaneLayoutState,
  maximizedPaneId: string | null = null,
  scrollTop = 0,
): ChartLayout {
  const timeAxisH = 28;
  const top = 8;
  const plotBottom = Math.max(80, height - timeAxisH);
  const visibleIds = new Set(visiblePaneIds(paneLayout, maximizedPaneId));
  const sourcePanes = paneLayout.panes.filter((pane) => visibleIds.has(pane.id));
  const metrics = normalizePaneHeights({ version: 1, panes: sourcePanes }, Math.max(0, plotBottom - top));
  const visiblePanes = metrics.layout.panes;
  const hasLeft = visiblePanes.some((pane) => !pane.collapsed && pane.scales.some((scale) => scale.side === "left"));
  const hasRight = visiblePanes.some((pane) => !pane.collapsed && pane.scales.some((scale) => scale.side === "right"));
  const axisW = width < 720 ? 56 : 64;
  const leftAxisW = hasLeft ? axisW : 0;
  const rightAxisW = hasRight ? axisW : 0;
  const plotLeft = leftAxisW;
  const plotRight = Math.max(plotLeft + 40, width - rightAxisW);
  const plotWidth = Math.max(1, plotRight - plotLeft);
  const scrollExtent = metrics.scrollExtent;
  const paneScrollTop = clamp(scrollTop, 0, scrollExtent);
  const panes: PaneLayoutRect[] = [];
  let cursor = top - paneScrollTop;
  for (const pane of visiblePanes) {
    const paneTop = cursor;
    const paneBottom = paneTop + pane.height;
    const visible = !pane.collapsed && paneBottom > top && paneTop < plotBottom;
    const scales: PaneScaleRect[] = pane.scales.map((scale) => ({
      id: scale.id,
      side: scale.side,
      mode: scale.mode,
      log: scale.log,
      min: scale.min,
      max: scale.max,
      top: paneTop,
      bottom: paneBottom,
      height: pane.height,
    }));
    panes.push({
      id: pane.id,
      main: pane.main,
      collapsed: pane.collapsed,
      visible,
      studyIds: [...pane.studyIds],
      scales,
      top: paneTop,
      bottom: paneBottom,
      height: pane.height,
      plotLeft,
      plotRight,
    });
    cursor = paneBottom;
  }
  const mainPane = panes.find((pane) => pane.main && pane.visible) ?? null;
  const main: PaneRect = mainPane
    ? { top: mainPane.top, bottom: mainPane.bottom, height: mainPane.height }
    : { top, bottom: top, height: 0 };
  const studyPanes: StudyPaneRect[] = panes
    .filter((pane) => !pane.main && pane.visible)
    .map((pane) => ({ id: pane.id, title: "", top: pane.top, bottom: pane.bottom, height: pane.height }));
  return {
    width,
    height,
    top,
    plotLeft,
    plotRight,
    plotWidth,
    plotBottom,
    priceAxisW: rightAxisW,
    leftAxisW,
    rightAxisW,
    timeAxisH,
    main,
    studyPanes,
    panes,
    volumeHeight: main.height ? clamp(main.height * 0.14, 26, 84) : 0,
    scrollExtent,
    paneScrollTop,
  };
}

export type LayerName = "grid" | "data" | "drawings" | "overlay";

interface Layer {
  readonly bound: BoundCanvas;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
}

export class LayerStack {
  readonly host: HTMLElement;
  readonly layers: Record<LayerName, Layer>;
  private _onBitmapChange: ((info: CanvasRenderingInfo) => void) | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    const grid = createLayer(host, "grid", (info) => this._notifyBitmapChange(info));
    const data = createLayer(host, "data", (info) => this._notifyBitmapChange(info));
    const drawings = createLayer(host, "drawings", (info) => this._notifyBitmapChange(info));
    const overlay = createLayer(host, "overlay", (info) => this._notifyBitmapChange(info));
    this.layers = { grid, data, drawings, overlay };
  }

  get overlayCanvas(): HTMLCanvasElement {
    return this.layers.overlay.canvas;
  }

  get rendering(): CanvasRenderingInfo {
    return this.layers.grid.bound.info;
  }

  get bitmapWidth(): number {
    return this.rendering.bitmapWidth;
  }

  get bitmapHeight(): number {
    return this.rendering.bitmapHeight;
  }

  get hpr(): number {
    return this.rendering.hpr;
  }

  get vpr(): number {
    return this.rendering.vpr;
  }

  get degraded(): boolean {
    return this.rendering.degraded;
  }

  set onBitmapChange(callback: ((info: CanvasRenderingInfo) => void) | null) {
    this._onBitmapChange = callback;
  }

  /**
   * Resize every layer to the host's CSS box. The third argument is a
   * backwards-compatible fallback DPR; the bound canvas still prefers its
   * device-pixel-content-box observation.
   */
  resize(width: number, height: number, fallbackDpr?: number): boolean {
    let changed = false;
    for (const layer of Object.values(this.layers)) {
      changed = layer.bound.resize(width, height, fallbackDpr) || changed;
    }
    return changed;
  }

  clear(name: LayerName, _width?: number, _height?: number): void {
    this.layers[name].bound.clear();
  }

  /** Immutable layer snapshots used by the registry's frame scope. */
  snapshot(): ReadonlyMap<LayerId, LayerSnapshot> {
    const map = new Map<LayerId, LayerSnapshot>();
    for (const name of Object.keys(this.layers) as LayerName[]) {
      const layer = this.layers[name];
      const info = layer.bound.info;
      map.set(name, {
        mediaSize: { width: info.mediaWidth, height: info.mediaHeight },
        bitmapSize: { width: info.bitmapWidth, height: info.bitmapHeight },
        hpr: info.hpr,
        vpr: info.vpr,
        degraded: info.degraded,
        context: layer.ctx,
      });
    }
    return map;
  }

  /** Remove the canvases this stack created. Safe to call more than once. */
  destroy(): void {
    for (const { bound } of Object.values(this.layers)) {
      bound.destroy();
    }
  }

  private _notifyBitmapChange(info: CanvasRenderingInfo): void {
    this._onBitmapChange?.(info);
  }
}

function createLayer(
  host: HTMLElement,
  name: LayerName,
  onBitmapChange: (info: CanvasRenderingInfo) => void,
): Layer {
  const bound = new BoundCanvas(host, {
    className: `atlas-canvas atlas-canvas--${name}`,
    onBitmapChange,
  });
  bound.canvas.style.pointerEvents = name === "overlay" ? "auto" : "none";
  return { bound, canvas: bound.canvas, ctx: bound.ctx };
}

function priceLabel(scale: PriceScale, price: number): string {
  return scale.label(scale.project(price));
}

function drawAlertTrash(ctx: CanvasRenderingContext2D, chip: AlertLineChip, color: string): void {
  const { x, y, width, height } = chip.trash;
  const centerX = x + width / 2;
  const top = y + 3;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(centerX - 3.5, top);
  ctx.lineTo(centerX + 3.5, top);
  ctx.moveTo(centerX - 1.5, top - 1);
  ctx.lineTo(centerX + 1.5, top - 1);
  ctx.stroke();
  ctx.strokeRect(centerX - 2.7, top + 1.5, 5.4, height - 4);
  ctx.beginPath();
  ctx.moveTo(centerX - 0.9, top + 3);
  ctx.lineTo(centerX - 0.9, y + height - 3);
  ctx.moveTo(centerX + 0.9, top + 3);
  ctx.lineTo(centerX + 0.9, y + height - 3);
  ctx.stroke();
}

export type GridPhase = "grid" | "axes";

export function drawGrid(ctx: CanvasRenderingContext2D, state: RenderState): void {
  drawGridPhase(ctx, state, "grid");
  drawGridPhase(ctx, state, "axes");
}

/**
 * Grid and axis labels share one historical painter. The registry splits them
 * into two sources while preserving the same pixels and order.
 */
export function drawGridPhase(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  phase: GridPhase,
): void {
  const { layout, theme, priceScale, timeScale, bars, visible, timeframe, timezone, symbol } = state;
  const { width, height, plotRight, plotBottom, main } = layout;
  const plotLeft = layout.plotLeft ?? 0;
  const leftAxisW = layout.leftAxisW ?? 0;
  const rightAxisW = layout.rightAxisW ?? layout.priceAxisW;
  const panes = layout.panes ?? [];
  const paneScales = state.paneScales;
  const drawBase = phase !== "axes";
  const drawLabels = phase !== "grid";

  if (drawBase) {
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);

    // Axis gutters and shared time-axis strip.
    ctx.fillStyle = theme.axis;
    if (leftAxisW > 0) ctx.fillRect(0, 0, leftAxisW, height);
    if (rightAxisW > 0) ctx.fillRect(plotRight, 0, rightAxisW, height);
    ctx.fillRect(0, plotBottom, width, height - plotBottom);

    for (const pane of panes) {
      if (!pane.visible || pane.top >= plotBottom) continue;
      const paneHeight = Math.max(0, Math.min(pane.bottom, plotBottom) - pane.top);
      // Every pane shares the chart canvas background. Scale gutters are the only
      // pane-scoped surfaces, and they are painted opaquely per pane segment.
      ctx.fillStyle = theme.axis;
      if (leftAxisW > 0) ctx.fillRect(0, pane.top, leftAxisW, paneHeight);
      if (rightAxisW > 0) ctx.fillRect(plotRight, pane.top, rightAxisW, paneHeight);
      ctx.strokeStyle = theme.separator;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(pane.top) + 0.5);
      ctx.lineTo(width, Math.round(pane.top) + 0.5);
      ctx.stroke();
    }

    // Watermark is a main-pane concern only.
    if (theme.watermarkVisible !== false && main.height > 0) {
      ctx.save();
      ctx.globalAlpha = theme.watermarkOpacity ?? 0.04;
      ctx.fillStyle = theme.watermarkColor ?? theme.text;
      ctx.font = `700 ${clamp(main.height * 0.24, 42, 92)}px ${FONT_STACK}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(symbol, plotLeft + (plotRight - plotLeft) * 0.5, main.top + main.height * 0.42);
      ctx.restore();
    }
  }

  ctx.font = `11px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;
  const gridDash = theme.gridStyle === "dashed" ? [5, 4] : theme.gridStyle === "dotted" ? [2, 4] : [];
  ctx.setLineDash(gridDash);

  const lastPriceY =
    state.showCurrentPrice && state.lastBar && main.height > 0
      ? clamp(priceScale.toY(state.lastBar.c), main.top + 8, main.bottom - 8)
      : null;

  // Each pane paints its primary scale grid, then labels every declared scale
  // on the correct side. Multiple shared scales are allowed.
  for (const pane of panes) {
    if (!pane.visible || !pane.scales.length) continue;
    const primary =
      pane.scales.find((scale) => scale.side === "right") ??
      pane.scales[0];
    if (!primary) continue;
    const primaryScale = paneScales?.get(primary.id) ?? (pane.main ? priceScale : null);
    if (!primaryScale) continue;
    const primaryTicks = primaryScale.ticks(Math.max(3, Math.floor(pane.height / 48)));
    const paneHeight = Math.max(0, Math.min(pane.bottom, plotBottom) - pane.top);
    if (drawBase && paneHeight > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotLeft, pane.top, plotRight - plotLeft, paneHeight);
      ctx.clip();
      for (const tick of primaryTicks) {
        if (tick.y < pane.top + 8 || tick.y > pane.bottom - 8 || tick.y > plotBottom - 8) continue;
        const y = Math.round(tick.y) + 0.5;
        if (theme.gridHorizontalVisible !== false) {
          ctx.strokeStyle = theme.grid;
          ctx.beginPath();
          ctx.moveTo(plotLeft, y);
          ctx.lineTo(plotRight, y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (!drawLabels) continue;
    for (const scaleRect of pane.scales) {
      const scale = paneScales?.get(scaleRect.id) ?? (pane.main ? priceScale : null);
      if (!scale) continue;
      const paneHeight = Math.max(0, Math.min(pane.bottom, plotBottom) - pane.top);
      if (paneHeight <= 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        scaleRect.side === "left" ? 0 : plotRight,
        pane.top,
        scaleRect.side === "left" ? leftAxisW : rightAxisW,
        paneHeight,
      );
      ctx.clip();
      for (const tick of scale.ticks(Math.max(3, Math.floor(pane.height / 48)))) {
        if (tick.y < pane.top + 8 || tick.y > pane.bottom - 8 || tick.y > plotBottom - 8) continue;
        if (
          scaleRect.side === "right" &&
          pane.main &&
          lastPriceY != null &&
          Math.abs(tick.y - lastPriceY) < 12
        ) {
          continue;
        }
        ctx.fillStyle = theme.muted;
        if (scaleRect.side === "left") {
          ctx.textAlign = "right";
          ctx.fillText(tick.label, plotLeft - 8, tick.y);
        } else {
          ctx.textAlign = "left";
          ctx.fillText(tick.label, plotRight + 8, tick.y);
        }
      }
      ctx.restore();
    }
  }

  if (drawBase && state.chartType === "drawdown" && main.height > 0) {
    const zeroY = Math.round(priceScale.toY(0)) + 0.5;
    if (zeroY >= main.top && zeroY <= main.bottom) {
      ctx.save();
      ctx.strokeStyle = theme.separator;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, zeroY);
      ctx.lineTo(plotRight, zeroY);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Vertical time grid + labels, aligned to calendar boundaries. The visible
  // range includes the projected past/future margins, not just loaded bars.
  const timelineVisible = {
    from: Math.max(-timeScale.limitLeft, Math.floor(timeScale.firstBar) - 1),
    to: Math.min(
      bars.length - 1 + timeScale.limitRight,
      Math.ceil(timeScale.firstBar + timeScale.visibleCount) + 1,
    ),
  };
  const ticks = timeTicks(timeScale, timelineVisible, 96, {
    bars,
    timeframe,
    session: state.session,
    timezone,
    timeAt: state.timeAt,
  });
  let previousYear: number | null = null;
  let lastLabelX = -Infinity;
  const topPane = panes.find((pane) => pane.visible);
  for (const tick of ticks) {
    const time = tick.time ?? bars[tick.index]?.t;
    if (time == null || !Number.isFinite(time)) continue;
    const year = new Date(time).getUTCFullYear();
    const withYear = isMonthOrLongerTimeframe(timeframe) || (previousYear !== null && year !== previousYear);
    previousYear = year;

    const x = Math.round(tick.x) + 0.5;
    const top = topPane?.top ?? layout.top;
    const bottom = plotBottom;
    if (drawBase && theme.gridVerticalVisible !== false) {
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }

    if (drawLabels && tick.x - lastLabelX >= 72 && tick.x > plotLeft + 8 && tick.x < plotRight - 8) {
      ctx.fillStyle = theme.muted;
      ctx.textAlign = "center";
      ctx.fillText(
        tick.label ?? formatAxisDate(time, timeframe, withYear, timezone),
        tick.x,
        plotBottom + 15,
      );
      lastLabelX = tick.x;
    }
  }

  // Frame edges.
  if (drawLabels) {
    ctx.setLineDash([]);
    ctx.strokeStyle = theme.separator;
    ctx.beginPath();
    if (leftAxisW > 0) {
      ctx.moveTo(leftAxisW + 0.5, 0);
      ctx.lineTo(leftAxisW + 0.5, height);
    }
    if (rightAxisW > 0) {
      ctx.moveTo(plotRight + 0.5, 0);
      ctx.lineTo(plotRight + 0.5, height);
    }
    ctx.moveTo(0, plotBottom + 0.5);
    ctx.lineTo(width, plotBottom + 0.5);
    ctx.stroke();
  }
}

function drawCompareOverlays(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  xFor: (index: number) => number,
  yFor: (price: number) => number,
): void {
  const { bars, visible, timeScale, priceScale } = state;
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    state.layout.plotLeft ?? 0,
    state.layout.main.top,
    state.layout.plotRight - (state.layout.plotLeft ?? 0),
    Math.max(0, Math.min(state.layout.main.bottom, state.layout.plotBottom) - state.layout.main.top),
  );
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const overlay of state.compareOverlays) {
    const byTime = new Map(overlay.bars?.map((bar) => [bar.t, bar]) ?? []);
    const closeByTime = new Map(overlay.points.map((point) => [point.t, point.value]));
    if (overlay.renderType === "line" || !overlay.renderType) {
      ctx.beginPath();
      let started = false;
      for (let index = visible.from; index <= visible.to; index += 1) {
        const bar = bars[index];
        if (!bar) continue;
        const value = closeByTime.get(bar.t);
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
      ctx.globalAlpha = 1;
      continue;
    }

    const width = Math.max(1, Math.round(barSlotWidth(timeScale.barSpacing)));
    for (let index = visible.from; index <= visible.to; index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      const point = byTime.get(bar.t);
      if (!point || point.close == null) continue;
      const x = xFor(index);

      if (overlay.renderType === "columns") {
        const baseline = overlay.baseline ?? priceScale.fromY(state.layout.main.bottom);
        const y = yFor(point.close);
        const yBase = yFor(baseline);
        ctx.fillStyle = overlay.color;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(x - width / 2, Math.min(y, yBase), width, Math.max(1, Math.abs(yBase - y)));
        ctx.globalAlpha = 1;
        continue;
      }

      if (point.open == null || point.high == null || point.low == null || point.close == null) continue;
      const tick = Math.max(2, Math.min(5, timeScale.barSpacing * 0.34));
      const rising = point.close >= point.open;
      ctx.strokeStyle = overlay.color;
      ctx.fillStyle = overlay.color;
      ctx.globalAlpha = 0.9;
      if (overlay.renderType === "ohlc") {
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, yFor(point.high));
        ctx.lineTo(Math.round(x) + 0.5, yFor(point.low));
        ctx.moveTo(Math.round(x) + 0.5 - tick, yFor(point.open));
        ctx.lineTo(Math.round(x) + 0.5, yFor(point.open));
        ctx.moveTo(Math.round(x) + 0.5, yFor(point.close));
        ctx.lineTo(Math.round(x) + 0.5 + tick, yFor(point.close));
        ctx.stroke();
      } else {
        const top = Math.round(Math.min(yFor(point.open), yFor(point.close)));
        const body = Math.max(1, Math.round(Math.abs(yFor(point.close) - yFor(point.open))));
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, yFor(point.high));
        ctx.lineTo(Math.round(x) + 0.5, yFor(point.low));
        ctx.stroke();
        if (rising) {
          ctx.strokeRect(Math.round(x - width / 2) + 0.5, top + 0.5, Math.max(1, width - 1), Math.max(1, body - 1));
        } else {
          ctx.fillRect(Math.round(x - width / 2), top, width, body);
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

export function drawData(ctx: CanvasRenderingContext2D, state: RenderState): void {
  drawStudyBackgrounds(ctx, state);
  drawStudyBands(ctx, state);
  drawSeriesAndCompare(ctx, state);
  drawStudyEvaluations(ctx, state);
}

/**
 * Synthetic study bars, the source price series and compare overlays. The
 * registry splits these from background/band/study-plot sources, but the
 * painter order and geometry are unchanged.
 */
export function drawSeriesAndCompare(ctx: CanvasRenderingContext2D, state: RenderState): void {
  drawSeriesPhase(ctx, state);
  drawComparePhase(ctx, state);
}

export function drawSeriesPhase(ctx: CanvasRenderingContext2D, state: RenderState): void {
  const { layout, theme, priceScale, timeScale, bars, series, options, chartType, visible } = state;
  const { plotRight, main } = layout;
  const plotLeft = layout.plotLeft ?? 0;

  const barColors: ReadonlyMap<number, StudyBarColorOverride> | undefined =
    resolvedStudyBarColors(state.studyEvaluations, series, visible);

  if (main.height > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeft, main.top, plotRight - plotLeft, Math.max(0, Math.min(main.bottom, layout.plotBottom) - main.top));
    ctx.clip();

    const xFor = (index: number): number => timeScale.xForIndex(index);
    const yFor = (price: number): number => priceScale.toY(price);

    drawStudySyntheticSeries(ctx, state);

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
      barColors,
    });

    ctx.restore();
  }
}

export function drawComparePhase(ctx: CanvasRenderingContext2D, state: RenderState): void {
  drawCompareOverlays(
    ctx,
    state,
    (index) => state.timeScale.xForIndex(index),
    (price) => state.priceScale.toY(price),
  );
}

function drawingIndexForTime(state: RenderState, time: number): number {
  const bars = state.bars;
  if (!bars.length) return -1;
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const bar = bars[mid];
    if (bar && bar.t < time) lo = mid + 1;
    else hi = mid;
  }
  const exact = bars[lo];
  if (exact && exact.t === time) return lo;
  if (lo <= 0) return 0;
  if (lo >= bars.length) return bars.length - 1;
  const before = bars[lo - 1];
  const after = bars[lo];
  if (!before || !after) return lo;
  return time - before.t <= after.t - time ? lo - 1 : lo;
}

function drawingProjection(state: RenderState, ctx?: CanvasRenderingContext2D): DrawingProjection {
  const { layout, timeScale, priceScale } = state;
  return {
    paneId: "main",
    pane: {
      left: layout.plotLeft ?? 0,
      top: layout.main.top,
      right: layout.plotRight,
      bottom: layout.main.bottom,
    },
    timeScale,
    priceScale,
    indexForTime: (time) => drawingIndexForTime(state, time),
    measureText: ctx
      ? (text, style) => {
          ctx.save();
          ctx.font = `${style.italic ? "italic " : ""}${style.bold ? "600 " : ""}${style.textSize}px ${FONT_STACK}`;
          const width = Math.max(44, ctx.measureText(text).width + 16);
          ctx.restore();
          return { width, height: style.textSize + 8 };
        }
      : undefined,
  };
}

function paintDrawingGeometry(
  ctx: CanvasRenderingContext2D,
  geometry: DrawingGeometry,
  style: DrawingStyle,
  theme: ChartTheme,
  selected: boolean,
  paintFill = true,
): void {
  const color = selected ? theme.selection : (style.color ?? theme.drawing);
  const dash = selected ? [] : style.dash === "dashed" ? [7, 5] : style.dash === "dotted" ? [2, 4] : [];
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (paintFill && !selected && geometry.fill) {
    ctx.save();
    ctx.globalAlpha = style.fillOpacity;
    ctx.fillStyle = style.fillColor ?? theme.accentSoft;
    ctx.beginPath();
    geometry.fill.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  for (const primitive of geometry.primitives) {
    paintDrawingPrimitive(ctx, primitive, style, theme, selected, dash, color);
  }
  ctx.restore();
}

function paintDrawingPrimitive(
  ctx: CanvasRenderingContext2D,
  primitive: DrawingPrimitive,
  style: DrawingStyle,
  theme: ChartTheme,
  selected: boolean,
  dash: number[],
  color: string,
): void {
  if (primitive.kind === "line") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected
      ? Math.max(7, style.width + 4)
      : primitive.role === "channel-median" || primitive.role === "channel-level"
        ? Math.max(1, style.width - 1)
        : style.width;
    ctx.setLineDash(selected || primitive.dashed ? [] : dash);
    ctx.beginPath();
    ctx.moveTo(primitive.a.x, primitive.a.y);
    ctx.lineTo(primitive.b.x, primitive.b.y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (primitive.kind === "polyline") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? Math.max(7, style.width + 4) : style.width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    primitive.points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    if (primitive.closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (primitive.kind === "ellipse") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? Math.max(7, style.width + 4) : style.width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.ellipse(
      primitive.center.x,
      primitive.center.y,
      Math.max(1, primitive.rx),
      Math.max(1, primitive.ry),
      primitive.rotation,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (primitive.kind === "arc") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? Math.max(7, style.width + 4) : style.width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(
      primitive.center.x,
      primitive.center.y,
      Math.max(1, primitive.radius),
      primitive.startAngle,
      primitive.endAngle,
      primitive.clockwise,
    );
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (primitive.kind === "box") {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? Math.max(7, style.width + 4) : style.width;
    ctx.setLineDash(dash);
    ctx.strokeRect(
      primitive.rect.left,
      primitive.rect.top,
      primitive.rect.right - primitive.rect.left,
      primitive.rect.bottom - primitive.rect.top,
    );
    ctx.restore();
    return;
  }
  if (primitive.kind === "arrow") {
    ctx.save();
    ctx.fillStyle = color;
    ctx.translate(primitive.tip.x, primitive.tip.y);
    ctx.rotate(primitive.angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-primitive.size, primitive.size / 2);
    ctx.lineTo(-primitive.size, -primitive.size / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
  if (primitive.kind === "text") {
    ctx.save();
    ctx.fillStyle = style.textColor ?? theme.text;
    ctx.textAlign = primitive.align;
    ctx.textBaseline = "top";
    ctx.font = `${style.italic ? "italic " : ""}${style.bold ? "600 " : ""}${style.textSize}px ${FONT_STACK}`;
    const x =
      primitive.align === "center"
        ? (primitive.rect.left + primitive.rect.right) / 2
        : primitive.align === "right"
          ? primitive.rect.right
          : primitive.rect.left;
    let y = primitive.rect.top;
    for (const line of primitive.lines) {
      if (style.textBackground) {
        const metrics = ctx.measureText(line);
        ctx.save();
        ctx.fillStyle = style.textBackground;
        const boxX = primitive.align === "center" ? x - metrics.width / 2 : primitive.align === "right" ? x - metrics.width : x;
        ctx.fillRect(boxX - 3, y - 2, metrics.width + 6, style.textSize + 6);
        ctx.restore();
        ctx.fillStyle = style.textColor ?? theme.text;
      }
      ctx.fillText(line, x, y);
      y += style.textSize + 3;
    }
    ctx.restore();
  }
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
  const { layout, theme, drawings, selectedId, hoveredHandle, pending, timeframe } = state;
  if (!drawings.length && !pending) return;

  const { main } = layout;
  const bottom = layout.plotBottom;
  if (main.height <= 0) return;
  const plotLeft = layout.plotLeft ?? 0;
  const projection = drawingProjection(state, ctx);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plotLeft, main.top, layout.plotRight - plotLeft, Math.max(0, Math.min(main.bottom, bottom) - main.top));
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const drawing of drawings) {
    if (drawing.hidden || !isDrawingVisibleForTimeframe(drawing, timeframe)) continue;
    const geometry = buildDrawingGeometry(drawing, projection);
    if (!geometry.visible) continue;
    const selected = drawing.id === selectedId;
    const style = effectiveDrawingStyle(drawing);
    const defaultColor = drawing.type === "hline" || drawing.type === "vline" ? theme.drawingAlt : theme.drawing;
    const paintStyle: DrawingStyle = { ...style, color: style.color ?? defaultColor };
    const capabilities = drawingCapabilities(drawing.type);
    const anchors = geometry.anchors;

    if (selected) paintDrawingGeometry(ctx, geometry, paintStyle, theme, true);
    paintDrawingGeometry(ctx, geometry, paintStyle, theme, false);

    if (capabilities.endpoints && anchors.length >= 2) {
      const first = anchors[0];
      const second = anchors[1];
      const last = anchors[anchors.length - 1];
      const previous = anchors[anchors.length - 2];
      if (first && second) drawEndpoint(ctx, first, second, style.endpointStart, paintStyle.color ?? defaultColor, style.arrowSize);
      if (drawing.type !== "arrow" && last && previous) {
        drawEndpoint(ctx, last, previous, style.endpointEnd, paintStyle.color ?? defaultColor, style.arrowSize);
      }
    }

    for (const stat of geometry.stats) {
      if (stat.kind === "anchor" && !style.showPriceLabels) continue;
      if (stat.kind === "middle" && !style.showMiddlePoint) continue;
      if (stat.kind === "range" && !style.showPriceRange) continue;
      if (stat.kind === "percent" && !style.showPercentChange) continue;
      drawStatsChip(ctx, stat.label, stat.point.x + 7, stat.point.y - 11, theme);
    }

    if (selected) {
      for (const handle of geometry.handles) {
        const hovered = hoveredHandle?.drawingId === drawing.id && hoveredHandle.index === handle.index;
        const radius = hovered ? 6.5 : 5;
        if (hovered) {
          ctx.beginPath();
          ctx.arc(handle.point.x, handle.point.y, radius + 3, 0, Math.PI * 2);
          ctx.strokeStyle = theme.selection;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(handle.point.x, handle.point.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = hovered ? theme.accent : theme.bg;
        ctx.fill();
        ctx.strokeStyle = hovered ? theme.text : theme.accent;
        ctx.lineWidth = hovered ? 2 : 1.5;
        ctx.stroke();
      }
    }
  }

  if (pending) {
    const preview: Drawing = {
      id: "__drawing-preview",
      type: pending.type,
      points: pending.anchors,
      color: theme.accent,
      width: 1.5,
      style: { dash: "dashed" },
    };
    const geometry = buildDrawingGeometry(preview, projection);
    if (geometry.visible && geometry.primitives.length) {
      paintDrawingGeometry(ctx, geometry, effectiveDrawingStyle(preview), theme, false, false);
    } else {
      const points = pending.anchors.map((anchor) => ({
        x: projection.timeScale.xForIndex(projection.indexForTime(anchor.t)),
        y: projection.priceScale.toY(anchor.price),
      }));
      ctx.save();
      ctx.strokeStyle = theme.accent;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      drawDrawingShape(ctx, pending.type, points, layout.plotRight, bottom);
      ctx.stroke();
      if (pending.type === "arrow" && points[1]) {
        drawArrowHead(ctx, points[0] ?? points[1], points[1]);
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Positioned indicator price-axis labels. Shared by the overlay painter and
 * plot hit-testing so a double-click targets exactly the chip that is drawn.
 */
export function resolvedStudyPriceLabels(state: RenderState): StudyPriceLabel[] {
  const { layout, theme, priceScale } = state;
  if (!state.lastBar) return [];
  const { main } = layout;
  const currentY = priceScale.toY(state.lastBar.c);
  const hoverNearCurrent =
    !!state.hover && state.hover.y >= main.top && state.hover.y <= main.bottom &&
    Math.abs(state.hover.y - currentY) < 22;
  const showPriceLabel =
    state.showCurrentPrice && theme.lastPriceVisible !== false && theme.lastPriceLabelVisible !== false;
  const reserved: { top: number; bottom: number }[] = [];
  if (showPriceLabel && !hoverNearCurrent) {
    const lastY = clamp(currentY, main.top + 8, main.bottom - 8);
    reserved.push({ top: lastY - 9, bottom: lastY + 9 });
  }
  return layoutStudyPriceLabels(
    studyPriceLabels(state.studyEvaluations, theme, state.visible, state.series, priceScale, layout),
    main.top + 8,
    main.bottom - 8,
    reserved,
  );
}

export type OverlayPhase = "price" | "crosshair";

export function drawOverlay(ctx: CanvasRenderingContext2D, state: RenderState): void {
  drawOverlayPhase(ctx, state, "price");
  drawOverlayPhase(ctx, state, "crosshair");
}

/**
 * Price-line/alert content and the crosshair are separate top-target sources.
 * The painter body is shared so their pixels and order stay identical.
 */
export function drawOverlayPhase(
  ctx: CanvasRenderingContext2D,
  state: RenderState,
  phase: OverlayPhase,
): void {
  const { layout, theme, priceScale, timeScale, hover, lastBar } = state;
  const { width, plotRight, plotBottom, main, priceAxisW } = layout;
  const plotLeft = layout.plotLeft ?? 0;
  if (!lastBar) return;
  const drawPrice = phase === "price";
  const drawCrosshair = phase === "crosshair";

  ctx.save();
  ctx.font = `11px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1;

  if (drawPrice) {
  // Current price line and label can be enabled independently.
  const mainVisible = main.height > 0;
  const currentY = mainVisible ? priceScale.toY(lastBar.c) : 0;
  const hoverNearCurrent =
    mainVisible && !!hover && hover.y >= main.top && hover.y <= main.bottom && Math.abs(hover.y - currentY) < 22;
  const lastPriceColor = theme.lastPriceColor ?? theme.accent;
  const showPriceLine =
    mainVisible && state.showCurrentPrice && theme.lastPriceVisible !== false && theme.priceLineVisible !== false;
  const showPriceLabel =
    mainVisible && state.showCurrentPrice && theme.lastPriceVisible !== false && theme.lastPriceLabelVisible !== false;
  if (showPriceLine || showPriceLabel) {
    const y = clamp(currentY, main.top + 8, main.bottom - 8);
    if (showPriceLine) {
      ctx.strokeStyle = lastPriceColor;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }

    if (showPriceLabel && !hoverNearCurrent) {
      const label = priceLabel(priceScale, lastBar.c);
      const chipW = Math.max(46, priceAxisW - 10);
      const chipH = 18;
      ctx.save();
      ctx.beginPath();
      ctx.rect(plotRight, main.top, priceAxisW, Math.min(main.bottom, layout.plotBottom) - main.top);
      ctx.clip();
      roundRect(ctx, plotRight + 5, y - chipH / 2, chipW, chipH, 3);
      ctx.fillStyle = lastPriceColor;
      ctx.fill();
      ctx.fillStyle = theme.accentText;
      ctx.textAlign = "center";
      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.fillText(label, plotRight + 5 + chipW / 2, y);
      ctx.font = `11px ${FONT_STACK}`;
      ctx.restore();
    }
  }

  // Indicator price labels are distinct from the last-price chip: a dark
  // axis chip with the plot color border/text, collision-adjusted vertically.
  const indicatorLabels = mainVisible ? resolvedStudyPriceLabels(state) : [];
  if (indicatorLabels.length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotRight, main.top, priceAxisW, Math.min(main.bottom, layout.plotBottom) - main.top);
    ctx.clip();
    for (const label of indicatorLabels) {
      const chipH = 14;
      const chipW = Math.max(48, priceAxisW - 10);
      const chipY = label.y - chipH / 2;
      roundRect(ctx, plotRight + 5, chipY, chipW, chipH, 3);
      ctx.fillStyle = theme.chip;
      ctx.fill();
      ctx.strokeStyle = label.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = label.color;
      ctx.textAlign = "center";
      ctx.font = `600 9.5px ${FONT_STACK}`;
      ctx.fillText(label.text, plotRight + 5 + chipW / 2, label.y);
      ctx.font = `11px ${FONT_STACK}`;
    }
    ctx.restore();
  }

  // Price alert levels come from the host provider and are painted here only.
  if (mainVisible && theme.alertLinesVisible !== false) {
    const alertDash =
      theme.alertLineStyle === "solid" ? [] : theme.alertLineStyle === "dotted" ? [1, 3] : [5, 4];
    for (const alert of state.alerts) {
      if (alert.display !== "priceLine") continue;
      const level = alertConstantLevel(alert);
      if (level == null) continue;
      const y = priceScale.toY(level);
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
        const chip = alertLineChip(level, priceScale, layout);
        if (!chip) continue;
        if (!alertLineChipVisible(chip, state.hover)) continue;
        ctx.save();
        roundRect(ctx, chip.x, chip.y, chip.width, chip.height, 3);
        ctx.fillStyle = theme.chip;
        ctx.globalAlpha = 0.94;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = theme.chipText;
        ctx.font = `600 10.5px ${FONT_STACK}`;
        ctx.textAlign = "left";
        ctx.fillText(chip.text, chip.x + 8, chip.y + chip.height / 2);
        drawAlertTrash(ctx, chip, theme.chipText);
        ctx.restore();
      }
    }
  }

  // Plot alert trigger markers are painted from provider-owned history.
  if (theme.alertLinesVisible !== false) {
    for (const marker of state.alertMarkers) {
      let pane: { top: number; bottom: number } | null = null;
      let scale: PriceScale | null = null;
      if (marker.paneId) {
        const paneRect = layout.panes?.find((item) => item.id === marker.paneId);
        if (!paneRect || !paneRect.visible) continue;
        pane = paneRect;
        scale = marker.scaleId
          ? state.paneScales?.get(marker.scaleId) ?? null
          : paneRect.main
            ? priceScale
            : null;
      } else {
        pane = layout.main;
        scale = marker.scaleId ? state.paneScales?.get(marker.scaleId) ?? null : priceScale;
      }
      if (!pane || !scale) continue;
      const displayIndex = state.series.displayIndexForTime(marker.time);
      if (displayIndex < 0) continue;
      const x = timeScale.xForIndex(displayIndex);
      if (x < plotLeft - 6 || x > plotRight + 6) continue;
      const y = scale.toY(marker.value);
      if (y < pane.top + 2 || y > Math.min(pane.bottom, plotBottom) - 2) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 5);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fillStyle = theme.accent;
      ctx.globalAlpha = 0.95;
      ctx.fill();
      ctx.strokeStyle = theme.chip;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  }

  if (drawCrosshair && hover && theme.crosshairVisible !== false) {
    const x = Math.round(Number.isFinite(hover.x) ? hover.x : timeScale.xForIndex(hover.index)) + 0.5;
    const topPane = layout.panes?.find((pane) => pane.visible);
    if (x >= plotLeft && x <= plotRight) {
      const crosshairDash = theme.crosshairStyle === "solid" ? [] : theme.crosshairStyle === "dotted" ? [1, 3] : [3, 3];
      ctx.strokeStyle = theme.crosshair;
      ctx.globalAlpha = 0.75;
      ctx.setLineDash(crosshairDash);
      ctx.beginPath();
      ctx.moveTo(x, topPane?.top ?? layout.top);
      ctx.lineTo(x, plotBottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const inMain = hover.y >= main.top && hover.y <= main.bottom;

      if (inMain) {
        ctx.strokeStyle = theme.crosshair;
        ctx.globalAlpha = 0.75;
        ctx.setLineDash(crosshairDash);
        ctx.beginPath();
        ctx.moveTo(plotLeft, hover.y);
        ctx.lineTo(plotRight, hover.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        const label = priceLabel(priceScale, priceScale.fromY(hover.y));

        const chipH = 18;
        const chipW = Math.max(52, priceAxisW - 10);
        const paneBottom = Math.min(main.bottom, layout.plotBottom);
        const chipY = clamp(hover.y - chipH / 2, main.top + 1, Math.max(main.top + 1, paneBottom - chipH - 1));
        ctx.save();
        ctx.beginPath();
        ctx.rect(plotRight, main.top, priceAxisW, paneBottom - main.top);
        ctx.clip();
        roundRect(ctx, plotRight + 5, chipY, chipW, chipH, 3);
        ctx.fillStyle = theme.crosshairLabelBackground ?? theme.chip;
        ctx.fill();
        ctx.fillStyle = theme.chipText;
        ctx.textAlign = "center";
        ctx.font = `600 10.5px ${FONT_STACK}`;
        ctx.fillText(label, plotRight + 5 + chipW / 2, chipY + chipH / 2);
        ctx.font = `11px ${FONT_STACK}`;
        ctx.restore();
      }

      const time = state.timeAt(hover.index);
      if (Number.isFinite(time)) {
        const text = formatCrosshairDate(time, state.timeframe, state.timezone);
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
