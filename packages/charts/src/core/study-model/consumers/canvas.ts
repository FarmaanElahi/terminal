import type { PriceScale } from "../../scale.js";
import type { ChartLayout, ChartTheme, PaneRect, VisibleRange } from "../../types.js";
import type {
  BackgroundOutput,
  BandOutput,
  BarColorOutput,
  CandleSeriesOutput,
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingLinefill,
  DrawingPolyline,
  DrawingTable,
  FillOutput,
  MarkerOutput,
  PriceLineOutput,
  ProfileOutput,
  StudyBar,
  TradeOutput,
  ValueSeriesOutput,
} from "../types.js";
import type { StudyRenderLayer, StudyRenderScene, StudyRenderTarget, StudyRenderFamily } from "./renderer.js";
import { resolveStudyColor } from "../../study-definitions.js";
import {
  fitStudyBoxFontSize,
  studyBoxTextMetrics,
  studyFont,
  studyFontFamily,
  studyLabelFontSize,
  studyLabelPresetFontSize,
  studyLabelTextMetrics,
  studyTableFontSize,
  studyTableCellMetrics,
  studyTableLayout,
  studyTablePresetFontSize,
} from "../../../render/study-text.js";
import type { StudyTimeline } from "./timeline.js";

export interface StudyCanvasState {
  ctx: CanvasRenderingContext2D;
  scene: StudyRenderScene;
  layout: ChartLayout;
  theme: ChartTheme;
  timeline: StudyTimeline;
  visible: VisibleRange;
  timeScale: { xForIndex(index: number): number; barSpacing: number };
  paneForPane: (paneId: string) => PaneRect | null;
  scaleForPane: (paneId: string) => PriceScale | null;
  /** Optional per-layer scale resolution when a pane has multiple scales. */
  scaleForLayer?: (layer: StudyRenderLayer) => PriceScale | null;
  /** Primary bars, used by relative markers and trades. */
  bars?: readonly StudyBar[];
  /** Main-chart candle recoloring remains a host layer operation. */
  applyBarColors?: (layer: StudyRenderLayer) => void;
  /** Test/instrumentation hook, called before a visible layer paints. */
  onLayerPaintStart?: (layer: StudyRenderLayer) => void;
  /** Test/instrumentation hook, called after each visible layer is painted. */
  onLayerPaint?: (layer: StudyRenderLayer) => void;
}

export class StudyCanvasTarget implements StudyRenderTarget {
  private readonly layers = new Map<string, StudyRenderLayer>();
  private readonly meta: Omit<StudyRenderScene, "layers">;

  constructor(scene: StudyRenderScene) {
    this.meta = {
      instanceId: scene.instanceId,
      paneId: scene.paneId,
      scaleId: scene.scaleId,
      pricePaneId: scene.pricePaneId,
      priceScaleId: scene.priceScaleId,
      paneAxis: scene.paneAxis,
      barSpace: scene.barSpace,
    };
    for (const layer of scene.layers) {
      this.layers.set(layer.id, layer);
    }
  }

  mount(layer: StudyRenderLayer): void {
    this.layers.set(layer.id, layer);
  }

  update(layer: StudyRenderLayer, _patch: "values" | "replace"): void {
    this.layers.set(layer.id, layer);
  }

  unmount(layerId: string, _family: StudyRenderFamily): void {
    this.layers.delete(layerId);
  }

  replaceSet(family: StudyRenderFamily, layers: readonly StudyRenderLayer[]): void {
    for (const [id, layer] of this.layers) {
      if (layer.family === family) this.layers.delete(id);
    }
    for (const layer of layers) {
      this.layers.set(layer.id, layer);
    }
  }

  setPaneAxis(paneAxis: StudyRenderScene["paneAxis"]): void {
    this.meta.paneAxis = paneAxis;
  }

  setSceneMeta(meta: Omit<StudyRenderScene, "layers">): void {
    this.meta.instanceId = meta.instanceId;
    this.meta.paneId = meta.paneId;
    this.meta.scaleId = meta.scaleId;
    this.meta.pricePaneId = meta.pricePaneId;
    this.meta.priceScaleId = meta.priceScaleId;
    this.meta.paneAxis = meta.paneAxis;
    this.meta.barSpace = meta.barSpace;
  }

  scene(): StudyRenderScene {
    return {
      ...this.meta,
      layers: [...this.layers.values()].sort((left, right) => left.order - right.order),
    };
  }

  paint(state: Omit<StudyCanvasState, "scene">): void {
    paintStudyRenderScene({ ...state, scene: this.scene() });
  }
}

/**
 * Paint one validated, projected study scene.
 *
 * This is intentionally a renderer adapter, not a study engine: it never reads
 * an engine context and never infers a family from values.
 */
export function paintStudyRenderScene(state: StudyCanvasState): void {
  const { ctx } = state;
  const seriesById = new Map<string, ValueSeriesOutput | CandleSeriesOutput>();
  const priceLineById = new Map<string, PriceLineOutput>();
  for (const layer of state.scene.layers) {
    if (layer.family === "value" || layer.family === "candle") {
      seriesById.set(layer.id, layer.element as ValueSeriesOutput | CandleSeriesOutput);
    } else if (layer.family === "priceLine") {
      priceLineById.set(layer.id, layer.element as PriceLineOutput);
    }
  }

  const behind = state.scene.layers.filter(
    (layer) =>
      layer.visible &&
      layer.paneIntent === "price" &&
      (layer.family === "background" || layer.family === "fill"),
  );
  if (behind.length > 0) {
    for (let index = behind.length - 1; index >= 0; index -= 1) {
      const layer = behind[index];
      if (layer === undefined) continue;
      const pane = state.paneForPane(layer.paneId);
      if (pane === null) continue;
      ctx.save();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.rect(state.layout.plotLeft, pane.top, Math.max(1, state.layout.plotRight - state.layout.plotLeft), pane.height);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-over";
      state.onLayerPaintStart?.(layer);
      if (layer.family === "background") {
        paintBackground(ctx, layer.element as BackgroundOutput, layer, state);
      } else {
        paintFill(ctx, layer.element as FillOutput, layer, state, seriesById, priceLineById);
      }
      ctx.restore();
      state.onLayerPaint?.(layer);
    }
  }

  for (const layer of state.scene.layers) {
    if (!layer.visible) {
      continue;
    }
    if (
      layer.paneIntent === "price" &&
      (layer.family === "background" || layer.family === "fill")
    ) {
      continue;
    }
    const pane = state.paneForPane(layer.paneId);
    if (pane === null) {
      continue;
    }
    const scale = state.scaleForLayer?.(layer) ?? state.scaleForPane(layer.paneId);
    const needsScale =
      layer.family !== "background" &&
      layer.family !== "barColor" &&
      layer.family !== "table";
    if (needsScale && scale === null) {
      continue;
    }
    ctx.save();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.rect(state.layout.plotLeft, pane.top, Math.max(1, state.layout.plotRight - state.layout.plotLeft), pane.height);
    ctx.clip();
    ctx.globalAlpha = 1;
    state.onLayerPaintStart?.(layer);
    switch (layer.family) {
      case "background":
        paintBackground(ctx, layer.element as BackgroundOutput, layer, state);
        break;
      case "fill":
        paintFill(ctx, layer.element as FillOutput, layer, state, seriesById, priceLineById);
        break;
      case "band":
        if (scale !== null) paintBand(ctx, layer.element as BandOutput, layer, scale, state);
        break;
      case "value":
        if (scale !== null) paintValue(ctx, layer.element as ValueSeriesOutput, layer, scale, state);
        break;
      case "candle":
        if (scale !== null) paintCandle(ctx, layer.element as CandleSeriesOutput, layer, scale, state);
        break;
      case "marker":
        if (scale !== null) paintMarker(ctx, layer.element as MarkerOutput, layer, scale, state);
        break;
      case "priceLine":
        if (scale !== null) paintPriceLine(ctx, layer.element as PriceLineOutput, layer, scale, state);
        break;
      case "drawing":
        if (scale !== null) paintDrawing(ctx, layer, scale, state);
        break;
      case "barColor":
        state.applyBarColors?.(layer);
        break;
      case "trade":
        if (scale !== null) paintTrade(ctx, layer.element as TradeOutput, layer, scale, state);
        break;
      case "table":
        paintTable(ctx, layer.element as DrawingTable, layer, state);
        break;
      case "profile":
        if (scale !== null) paintProfile(ctx, layer.element as ProfileOutput, layer, scale, state);
        break;
    }
    ctx.restore();
    state.onLayerPaint?.(layer);
  }
}

function timeToX(state: StudyCanvasState, time: number): number | null {
  const index = state.timeline.indexAt(time);
  if (index !== null) {
    return state.timeScale.xForIndex(index);
  }
  const lastIndex = state.timeline.barTimes.length - 1;
  const last = state.timeline.barTimes[lastIndex];
  if (last !== undefined && time > last) {
    const slots = (time - last) / state.scene.barSpace.intervalMs;
    return state.timeScale.xForIndex(lastIndex + slots);
  }
  const first = state.timeline.barTimes[0];
  if (first !== undefined && time < first) {
    const slots = (time - first) / state.scene.barSpace.intervalMs;
    return state.timeScale.xForIndex(slots);
  }
  return null;
}

function coordToX(
  state: StudyCanvasState,
  xloc: "bar_index" | "bar_time",
  value: number,
): number | null {
  if (xloc === "bar_time") {
    return timeToX(state, value);
  }
  return state.timeScale.xForIndex(state.scene.barSpace.startIndex + value);
}

function setDash(ctx: CanvasRenderingContext2D, style: "solid" | "dashed" | "dotted" | undefined): void {
  if (style === "dashed") ctx.setLineDash([5, 3]);
  else if (style === "dotted") ctx.setLineDash([1, 3]);
  else ctx.setLineDash([]);
}

function paintColor(theme: ChartTheme, color: string | undefined, fallback: string): string {
  return color === undefined ? fallback : resolveStudyColor(theme, color);
}

function measureStudyText(ctx: CanvasRenderingContext2D, text: string, font: string): number {
  const previous = ctx.font;
  ctx.font = font;
  const width = ctx.measureText(text).width;
  ctx.font = previous;
  return width;
}

function paintStudyLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly string[],
  x: number,
  firstLineCenterY: number,
  lineStep: number,
): void {
  for (let index = 0; index < lines.length; index += 1) {
    ctx.fillText(lines[index]!, x, firstLineCenterY + index * lineStep);
  }
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  background: BackgroundOutput,
  layer: StudyRenderLayer,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  for (const run of background.runs) {
    const x1 = timeToX(state, run.from);
    const x2 = timeToX(state, run.to);
    if (x1 === null || x2 === null) continue;
    const half = state.timeScale.barSpacing / 2;
    ctx.fillStyle = paintColor(state.theme, run.color, state.theme.series);
    ctx.fillRect(x1 - half, pane.top, Math.max(1, x2 - x1), pane.height);
  }
}

function paintValue(
  ctx: CanvasRenderingContext2D,
  series: ValueSeriesOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  const baseline = series.baseline ?? 0;
  const color = paintColor(state.theme, series.style.color, state.theme.series);
  const width = Math.max(1, series.style.width);
  const isColumns = series.render === "histogram" || series.render === "columns";
  const isGlyph = series.render === "circles" || series.render === "cross";
  const isArea = series.render === "area" || series.render === "areaBreaks";
  const isStep = series.render === "step" || series.render === "stepBreaks" || series.render === "stepDiamonds";
  const points = series.points;

  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.fillStyle = paintColor(state.theme, series.style.fillColor, color);
  ctx.globalAlpha = series.style.opacity ?? 1;
  setDash(ctx, series.style.lineStyle);

  if (isColumns) {
    const barWidth = Math.max(1, state.timeScale.barSpacing * (series.style.slotWidth ? 0.9 : 0.62));
    for (const point of points) {
      if (point.value === null || point.paint === false) continue;
      const x = timeToX(state, point.time);
      if (x === null) continue;
      const y = scale.toY(point.value);
      const baseY = scale.toY(baseline);
      ctx.fillStyle = paintColor(
        state.theme,
        point.color,
        series.style.colorByDirection
          ? point.value >= baseline ? state.theme.up : state.theme.down
          : color,
      );
      ctx.globalAlpha = (series.style.opacity ?? 1) * (series.style.fillOpacity ?? 0.85);
      ctx.fillRect(x - barWidth / 2, Math.min(y, baseY), barWidth, Math.max(1, Math.abs(y - baseY)));
    }
    return;
  }

  if (isGlyph) {
    for (const point of points) {
      if (point.value === null || point.paint === false) continue;
      const x = timeToX(state, point.time);
      if (x === null) continue;
      const y = scale.toY(point.value);
      const radius = series.style.pointSize ?? 4;
      ctx.fillStyle = paintColor(state.theme, point.color, color);
      if (series.render === "circles") {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x - radius, y - radius);
        ctx.lineTo(x + radius, y + radius);
        ctx.moveTo(x + radius, y - radius);
        ctx.lineTo(x - radius, y + radius);
        ctx.stroke();
      }
    }
    return;
  }

  const path: Array<{ x: number; y: number; color?: string; dash?: readonly number[] }> = [];
  let previousY: number | null = null;
  for (const point of points) {
    if (point.value === null || point.paint === false) {
      previousY = null;
      path.push({ x: Number.NaN, y: Number.NaN });
      continue;
    }
    const x = timeToX(state, point.time);
    if (x === null) continue;
    const y = scale.toY(point.value);
    if (isStep && previousY !== null) {
      path.push({ x, y: previousY, color: point.color, dash: point.dash });
    }
    path.push({ x, y, color: point.color, dash: point.dash });
    previousY = y;
  }

  const segments: Array<Array<{ x: number; y: number; color?: string; dash?: readonly number[] }>> = [];
  let current: Array<{ x: number; y: number; color?: string; dash?: readonly number[] }> = [];
  for (const point of path) {
    if (Number.isNaN(point.x)) {
      if (current.length > 0) segments.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length > 0) segments.push(current);

  for (const segment of segments) {
    if (segment.length === 0) continue;
    const first = segment[0];
    if (first === undefined) continue;
    if (isArea) {
      const last = segment[segment.length - 1];
      if (last !== undefined) {
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (let index = 1; index < segment.length; index += 1) {
          const point = segment[index];
          if (point !== undefined) ctx.lineTo(point.x, point.y);
        }
        ctx.lineTo(last.x, scale.toY(baseline));
        ctx.lineTo(first.x, scale.toY(baseline));
        ctx.closePath();
        ctx.fillStyle = paintColor(state.theme, series.style.fillColor, color);
        ctx.globalAlpha = (series.style.opacity ?? 1) * (series.style.fillOpacity ?? 0.16);
        ctx.fill();
        ctx.globalAlpha = series.style.opacity ?? 1;
      }
    }
    for (let index = 1; index < segment.length; index += 1) {
      const previous = segment[index - 1];
      const point = segment[index];
      if (previous === undefined || point === undefined) continue;
      ctx.beginPath();
      ctx.strokeStyle = paintColor(state.theme, point.color, color);
      ctx.setLineDash(point.dash !== undefined ? [...point.dash] : series.style.lineStyle === "dashed" ? [5, 3] : series.style.lineStyle === "dotted" ? [1, 3] : []);
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(point.x, point.y);
      ctx.stroke();
    }
    if (series.render === "stepDiamonds") {
      ctx.setLineDash([]);
      for (const point of segment) {
        ctx.fillStyle = paintColor(state.theme, point.color, color);
        ctx.beginPath();
        ctx.moveTo(point.x, point.y - 3);
        ctx.lineTo(point.x + 3, point.y);
        ctx.lineTo(point.x, point.y + 3);
        ctx.lineTo(point.x - 3, point.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  void pane;
}

function paintCandle(
  ctx: CanvasRenderingContext2D,
  series: CandleSeriesOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const barWidth = Math.max(1, Math.round(state.timeScale.barSpacing * 0.62));
  setDash(ctx, "solid");
  ctx.lineWidth = 1;
  for (const point of series.points) {
    const x = timeToX(state, point.time);
    if (x === null) continue;
    const bodyColor = paintColor(
      state.theme,
      point.color,
      paintColor(state.theme, point.close >= point.open ? series.style.up : series.style.down, state.theme.text),
    );
    const wickColor = paintColor(state.theme, point.wickColor, bodyColor);
    const high = scale.toY(point.high);
    const low = scale.toY(point.low);
    const open = scale.toY(point.open);
    const close = scale.toY(point.close);
    const half = Math.max(1, Math.floor(barWidth / 2));
    ctx.strokeStyle = wickColor;
    ctx.beginPath();
    ctx.moveTo(x, high);
    ctx.lineTo(x, low);
    ctx.stroke();

    if (series.render === "ohlcBar") {
      ctx.strokeStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(x - half, open);
      ctx.lineTo(x, open);
      ctx.moveTo(x - half, close);
      ctx.lineTo(x, close);
      ctx.stroke();
    } else {
      const top = Math.min(open, close);
      const height = Math.max(1, Math.abs(close - open));
      ctx.fillStyle = bodyColor;
      ctx.fillRect(x - half, top, barWidth, height);
    }
  }
  void layer;
}

function paintMarker(
  ctx: CanvasRenderingContext2D,
  marker: MarkerOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  for (const point of marker.points) {
    if (point.paint === false) continue;
    const x = timeToX(state, point.time);
    if (x === null) continue;
    let y: number | null = null;
    if (point.position === "absolute") {
      y = point.price !== undefined ? scale.toY(point.price) : null;
    } else if (point.position === "top") {
      y = pane.top + 12;
    } else if (point.position === "bottom") {
      y = pane.bottom - 12;
    } else {
      const barIndex = state.timeline.indexAt(point.time);
      const bar = barIndex === null ? undefined : state.bars?.[barIndex];
      if (bar !== undefined) {
        if (point.position === "aboveBar") y = scale.toY(bar.high) - 10;
        else if (point.position === "belowBar") y = scale.toY(bar.low) + 10;
        else y = scale.toY(bar.close);
      }
    }
    if (y === null) continue;
    drawMarkerShape(
      ctx,
      x,
      y,
      point.shape ?? marker.style.shape,
      point.size ?? marker.style.size ?? "normal",
      paintColor(state.theme, point.color ?? marker.style.color, state.theme.accent),
    );
    if (point.text !== undefined && point.text.length > 0) {
      ctx.fillStyle = paintColor(state.theme, marker.style.textColor, state.theme.text);
      const metrics = studyLabelTextMetrics(
        point.text,
        11,
        studyFontFamily(undefined),
        (line, font) => measureStudyText(ctx, line, font),
      );
      ctx.font = metrics.font;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      paintStudyLines(
        ctx,
        metrics.lines,
        x,
        y - 10 - (metrics.lines.length - 1) * metrics.lineStep,
        metrics.lineStep,
      );
    }
  }
}

function drawMarkerShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  shape: string,
  size: "tiny" | "small" | "normal" | "large" | "huge",
  color: string,
): void {
  const radius = size === "tiny" ? 3 : size === "small" ? 4 : size === "large" ? 7 : size === "huge" ? 9 : 5;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  if (shape === "arrowUp" || shape === "triangleUp" || shape === "labelUp") {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.closePath();
    ctx.fill();
  } else if (shape === "arrowDown" || shape === "triangleDown" || shape === "labelDown") {
    ctx.moveTo(x, y + radius);
    ctx.lineTo(x - radius, y - radius);
    ctx.lineTo(x + radius, y - radius);
    ctx.closePath();
    ctx.fill();
  } else if (shape === "square") {
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  } else if (shape === "diamond") {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
    ctx.fill();
  } else if (shape === "cross" || shape === "xcross") {
    ctx.moveTo(x - radius, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.moveTo(x + radius, y - radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.stroke();
  } else if (shape === "flag") {
    ctx.moveTo(x, y + radius);
    ctx.lineTo(x, y - radius);
    ctx.lineTo(x + radius, y - radius + 2);
    ctx.lineTo(x, y - 1);
    ctx.stroke();
  } else if (shape !== "none") {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintFill(
  ctx: CanvasRenderingContext2D,
  fill: FillOutput,
  layer: StudyRenderLayer,
  state: StudyCanvasState,
  seriesById: ReadonlyMap<string, ValueSeriesOutput | CandleSeriesOutput>,
  priceLineById: ReadonlyMap<string, PriceLineOutput>,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  const scale = state.scaleForLayer?.(layer) ?? state.scaleForPane(layer.paneId);
  if (scale === null || scale === undefined) return;

  const seriesValues = new Map<string, Map<number, number | null>>();
  const times = new Set<number>();
  const addSeries = (seriesId: string): Map<number, number | null> | null => {
    const series = seriesById.get(seriesId);
    if (series === undefined) return null;
    let values = seriesValues.get(seriesId);
    if (values === undefined) {
      values = new Map<number, number | null>();
      if (series.family === "value") {
        for (const point of series.points) {
          values.set(point.time, point.value);
          times.add(point.time);
        }
      } else {
        for (const point of series.points) {
          values.set(point.time, point.close);
          times.add(point.time);
        }
      }
      seriesValues.set(seriesId, values);
    }
    return values;
  };

  if (fill.from.kind === "series") addSeries(fill.from.seriesId);
  if (fill.to.kind === "series") addSeries(fill.to.seriesId);
  for (const point of fill.points ?? []) times.add(point.time);
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const time = state.timeline.timeAt(index);
    if (time !== null) times.add(time);
  }

  const visibleFrom = state.timeline.timeAt(state.visible.from) ?? -Infinity;
  const visibleTo = state.timeline.timeAt(state.visible.to) ?? Infinity;
  const futureLimit = state.scene.barSpace.endTime +
    (state.scene.barSpace.maxFutureBars ?? 500) * state.scene.barSpace.intervalMs;
  const orderedTimes = [...times]
    .filter((time) => time >= visibleFrom && time <= Math.max(visibleTo, futureLimit))
    .sort((left, right) => left - right);

  const styleByTime = new Map((fill.points ?? []).map((point) => [point.time, point]));
  const anchorValue = (anchor: FillOutput["from"], time: number): number | null => {
    if (anchor.kind === "price") return anchor.price;
    if (anchor.kind === "priceLine") return priceLineById.get(anchor.priceLineId)?.price ?? null;
    const values = addSeries(anchor.seriesId);
    return values?.get(time) ?? null;
  };

  for (let index = 0; index < orderedTimes.length - 1; index += 1) {
    const time = orderedTimes[index];
    const nextTime = orderedTimes[index + 1];
    if (time === undefined || nextTime === undefined) continue;
    const style = styleByTime.get(time);
    if (style?.paint === false) continue;
    const from = anchorValue(fill.from, time);
    const to = anchorValue(fill.to, time);
    const nextFrom = anchorValue(fill.from, nextTime);
    const nextTo = anchorValue(fill.to, nextTime);
    if (from === null || to === null || nextFrom === null || nextTo === null) continue;
    const x = timeToX(state, time);
    const nextX = timeToX(state, nextTime);
    if (x === null || nextX === null) continue;

    const y1 = scale.toY(style?.topValue ?? from);
    const y2 = scale.toY(style?.bottomValue ?? to);
    const nextStyle = styleByTime.get(nextTime);
    const nextY1 = scale.toY(nextStyle?.topValue ?? nextFrom);
    const nextY2 = scale.toY(nextStyle?.bottomValue ?? nextTo);

    ctx.beginPath();
    ctx.moveTo(x, y1);
    ctx.lineTo(nextX, nextY1);
    ctx.lineTo(nextX, nextY2);
    ctx.lineTo(x, y2);
    ctx.closePath();
    if (style?.topColor !== undefined && style?.bottomColor !== undefined) {
      const gradient = ctx.createLinearGradient(0, y1, 0, y2);
      gradient.addColorStop(0, paintColor(state.theme, style.topColor, state.theme.accentSoft));
      gradient.addColorStop(1, paintColor(state.theme, style.bottomColor, state.theme.accentSoft));
      ctx.fillStyle = gradient;
    } else {
      ctx.fillStyle = paintColor(state.theme, style?.color ?? fill.color, state.theme.accentSoft);
    }
    ctx.globalAlpha = fill.opacity ?? 0.2;
    ctx.fill();
  }
}

function paintBand(
  ctx: CanvasRenderingContext2D,
  band: BandOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const upper = scale.toY(band.upper);
  const lower = scale.toY(band.lower);
  const x1 = state.layout.plotLeft;
  const x2 = state.layout.plotRight;
  ctx.fillStyle = paintColor(state.theme, band.fillColor, state.theme.accentSoft);
  ctx.globalAlpha = band.opacity ?? 0.1;
  ctx.fillRect(x1, Math.min(upper, lower), Math.max(1, x2 - x1), Math.max(1, Math.abs(lower - upper)));
  ctx.globalAlpha = 1;
  ctx.strokeStyle = paintColor(state.theme, band.lineColor, state.theme.accent);
  ctx.lineWidth = band.width ?? 1;
  setDash(ctx, "solid");
  ctx.beginPath();
  ctx.moveTo(x1, upper);
  ctx.lineTo(x2, upper);
  ctx.moveTo(x1, lower);
  ctx.lineTo(x2, lower);
  ctx.stroke();
  if (band.label !== undefined) {
    ctx.fillStyle = state.theme.text;
    ctx.font = studyFont(11, studyFontFamily(undefined));
    ctx.textAlign = "left";
    ctx.fillText(band.label, x1 + 4, upper - 4);
  }
  void layer;
}

function paintPriceLine(
  ctx: CanvasRenderingContext2D,
  priceLine: PriceLineOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  const y = scale.toY(priceLine.price);
  ctx.strokeStyle = paintColor(state.theme, priceLine.color, state.theme.muted);
  ctx.lineWidth = priceLine.width ?? 1;
  setDash(ctx, priceLine.lineStyle);
  ctx.beginPath();
  ctx.moveTo(state.layout.plotLeft, y);
  ctx.lineTo(state.layout.plotRight, y);
  ctx.stroke();
  if (priceLine.axisLabel === true) {
    ctx.fillStyle = state.theme.text;
    ctx.font = studyFont(11, studyFontFamily(undefined));
    ctx.textAlign = "right";
    ctx.fillText(priceLine.price.toFixed(2), state.layout.plotRight - 4, y - 4);
  }
}

function paintDrawing(
  ctx: CanvasRenderingContext2D,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const drawing = layer.element as DrawingLine | DrawingBox | DrawingLabel | DrawingPolyline | DrawingLinefill;
  if (drawing.family === "line") {
    paintDrawingLine(ctx, drawing, scale, state);
  } else if (drawing.family === "box") {
    paintDrawingBox(ctx, drawing, scale, state);
  } else if (drawing.family === "label") {
    paintDrawingLabel(ctx, drawing, layer, scale, state);
  } else if (drawing.family === "polyline") {
    paintPolyline(ctx, drawing, scale, state);
  } else if (drawing.family === "linefill") {
    paintLinefill(ctx, drawing, scale, state);
  }
}

function paintDrawingLine(
  ctx: CanvasRenderingContext2D,
  line: DrawingLine,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  if (line.invisible === true || line.xloc === undefined) return;
  const x1 = coordToX(state, line.xloc, line.x1);
  const x2 = coordToX(state, line.xloc, line.x2);
  if (x1 === null || x2 === null) return;
  ctx.strokeStyle = paintColor(state.theme, line.color, state.theme.drawing);
  ctx.lineWidth = line.width;
  setDash(ctx, line.style);
  ctx.beginPath();
  ctx.moveTo(x1, scale.toY(line.y1));
  ctx.lineTo(x2, scale.toY(line.y2));
  ctx.stroke();
}

function paintDrawingBox(
  ctx: CanvasRenderingContext2D,
  box: DrawingBox,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  if (box.xloc === undefined) return;
  const rawLeft = coordToX(state, box.xloc, box.left);
  const rawRight = coordToX(state, box.xloc, box.right);
  if (rawLeft === null || rawRight === null) return;
  const rawTop = scale.toY(box.top);
  const rawBottom = scale.toY(box.bottom);
  const left = Math.min(rawLeft, rawRight);
  const right = Math.max(rawLeft, rawRight);
  const top = Math.min(rawTop, rawBottom);
  const bottom = Math.max(rawTop, rawBottom);
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  if (box.bgColor !== undefined) {
    ctx.fillStyle = paintColor(state.theme, box.bgColor, state.theme.bg);
    ctx.fillRect(left, top, width, height);
  }
  if (box.borderColor !== undefined) {
    ctx.strokeStyle = paintColor(state.theme, box.borderColor, state.theme.separator);
    ctx.lineWidth = box.borderWidth;
    setDash(ctx, box.borderStyle);
    ctx.strokeRect(left, top, width, height);
  }
  if (box.text !== undefined) {
    ctx.fillStyle = paintColor(state.theme, box.textColor, state.theme.text);
    const family = studyFontFamily(box.fontFamily);
    const measure = (line: string, font: string): number => measureStudyText(ctx, line, font);
    const size = box.textSize === "auto"
      ? fitStudyBoxFontSize(
        box.text,
        width,
        height,
        family,
        measure,
        box.bold,
        box.italic,
        box.wrap === true,
      )
      : studyTablePresetFontSize(box.textSize);
    const metrics = studyBoxTextMetrics(
      box.text,
      size,
      family,
      width,
      measure,
      box.bold,
      box.italic,
      box.wrap === true,
    );
    ctx.font = metrics.font;
    ctx.textAlign = box.hAlign;
    ctx.textBaseline = "middle";
    const textX = box.hAlign === "left"
      ? left + metrics.padding
      : box.hAlign === "right"
        ? right - metrics.padding
        : (left + right) / 2;
    const blockHeight = metrics.textHeight;
    const firstCenter = box.vAlign === "top"
      ? top + metrics.padding + metrics.fontSize / 2
      : box.vAlign === "bottom"
        ? bottom - metrics.padding - blockHeight + metrics.fontSize / 2
        : top + (height - blockHeight) / 2 + metrics.fontSize / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();
    paintStudyLines(ctx, metrics.lines, textX, firstCenter, metrics.lineHeight);
    ctx.restore();
  }
}

function paintDrawingLabel(
  ctx: CanvasRenderingContext2D,
  label: DrawingLabel,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  if (label.xloc === undefined) return;
  const x = coordToX(state, label.xloc, label.x);
  if (x === null) return;
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  let y = scale.toY(label.y);
  if (label.yloc === "top") {
    y = pane.top + 12;
  } else if (label.yloc === "bottom") {
    y = pane.bottom - 12;
  } else if (label.yloc === "abovebar" || label.yloc === "belowbar") {
    const chartIndex = label.xloc === "bar_index"
      ? state.scene.barSpace.startIndex + label.x
      : state.timeline.indexAt(label.x);
    const bar = chartIndex === null ? undefined : state.bars?.[chartIndex];
    if (bar !== undefined) {
      y = label.yloc === "abovebar" ? scale.toY(bar.high) - 12 : scale.toY(bar.low) + 12;
    }
  }
  const text = label.text ?? "";
  const size = studyLabelFontSize(studyLabelPresetFontSize(label.size), state.timeScale.barSpacing);
  const family = studyFontFamily(label.fontFamily);
  const metrics = studyLabelTextMetrics(
    text,
    size,
    family,
    (line, font) => measureStudyText(ctx, line, font),
    label.bold,
    label.italic,
  );
  ctx.font = metrics.font;
  const width = Math.max(4, metrics.textWidth + metrics.stepX * 2);
  const height = metrics.textHeight + metrics.stepY * 2;
  if (label.noFill !== true) {
    ctx.fillStyle = paintColor(state.theme, label.color, state.theme.drawing);
    ctx.fillRect(x - width / 2, y - height - 4, width, height);
  }
  ctx.fillStyle = paintColor(state.theme, label.textColor, state.theme.text);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  paintStudyLines(
    ctx,
    metrics.lines,
    x,
    y - height - 4 + metrics.stepY + metrics.fontSize / 2,
    metrics.lineStep,
  );
}

function paintPolyline(
  ctx: CanvasRenderingContext2D,
  drawing: DrawingPolyline,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const points: Array<{ x: number; y: number }> = [];
  for (const point of drawing.points) {
    const x = coordToX(state, point.xloc, point.x);
    if (x !== null) points.push({ x, y: scale.toY(point.price) });
  }
  const first = points[0];
  if (first === undefined) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point !== undefined) ctx.lineTo(point.x, point.y);
  }
  if (drawing.closed) ctx.closePath();
  if (drawing.fillColor !== undefined) {
    ctx.fillStyle = paintColor(state.theme, drawing.fillColor, state.theme.accentSoft);
    ctx.fill();
  }
  ctx.strokeStyle = paintColor(state.theme, drawing.lineColor, state.theme.drawing);
  ctx.lineWidth = drawing.lineWidth;
  setDash(ctx, drawing.lineStyle);
  ctx.stroke();
}

function paintLinefill(
  ctx: CanvasRenderingContext2D,
  linefill: DrawingLinefill,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const line = (drawing: DrawingLine): { x1: number; x2: number; y1: number; y2: number } | null => {
    if (drawing.xloc === undefined) return null;
    const x1 = coordToX(state, drawing.xloc, drawing.x1);
    const x2 = coordToX(state, drawing.xloc, drawing.x2);
    return x1 === null || x2 === null ? null : { x1, x2, y1: scale.toY(drawing.y1), y2: scale.toY(drawing.y2) };
  };
  const first = line(linefill.line1);
  const second = line(linefill.line2);
  if (first === null || second === null) return;
  ctx.beginPath();
  ctx.moveTo(first.x1, first.y1);
  ctx.lineTo(first.x2, first.y2);
  ctx.lineTo(second.x2, second.y2);
  ctx.lineTo(second.x1, second.y1);
  ctx.closePath();
  ctx.fillStyle = paintColor(state.theme, linefill.color, state.theme.accentSoft);
  ctx.fill();
}

function paintTable(
  ctx: CanvasRenderingContext2D,
  table: DrawingTable,
  layer: StudyRenderLayer,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  const width = Math.min(240, Math.max(80, (state.layout.plotRight - state.layout.plotLeft) * 0.4));
  const cellWidth = width / Math.max(1, table.columns);
  let x = state.layout.plotLeft + 8;
  if (table.position.includes("right")) x = state.layout.plotRight - width - 8;
  else if (table.position.includes("center")) x = state.layout.plotLeft + (state.layout.plotRight - state.layout.plotLeft - width) / 2;

  const mergeAt = (row: number, column: number): { row: number; column: number; columnSpan: number; rowSpan: number } | null => {
    for (const merge of table.merges) {
      if (
        row >= merge.startRow &&
        row <= merge.endRow &&
        column >= merge.startCol &&
        column <= merge.endCol
      ) {
        return {
          row: merge.startRow,
          column: merge.startCol,
          columnSpan: merge.endCol - merge.startCol + 1,
          rowSpan: merge.endRow - merge.startRow + 1,
        };
      }
    }
    return null;
  };

  const { height, rowHeights, rowTops } = studyTableLayout(table);

  let y = pane.top + 8;
  if (table.position.startsWith("middle")) y = pane.top + (pane.height - height) / 2;
  else if (table.position.startsWith("bottom")) y = pane.bottom - height - 8;

  ctx.fillStyle = paintColor(state.theme, table.bgColor, state.theme.bg);
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = paintColor(state.theme, table.frameColor, state.theme.separator);
  ctx.lineWidth = table.frameWidth;
  ctx.strokeRect(x, y, width, height);

  for (let row = 0; row < table.rows; row += 1) {
    for (let column = 0; column < table.columns; column += 1) {
      const merge = mergeAt(row, column);
      if (merge !== null && (merge.row !== row || merge.column !== column)) {
        continue;
      }
      const cell = table.cells[row]?.[column];
      if (cell === null || cell === undefined) continue;
      const spanColumns = merge?.columnSpan ?? 1;
      const spanRows = merge?.rowSpan ?? 1;
      const cx = x + column * cellWidth;
      const cy = y + (rowTops[row] ?? 0);
      const cw = cellWidth * spanColumns;
      const ch = Array.from({ length: spanRows }, (_, index) => rowHeights[row + index] ?? 0)
        .reduce((sum, value) => sum + value, 0);
      if (cell.bgColor !== undefined) {
        ctx.fillStyle = paintColor(state.theme, cell.bgColor, state.theme.bg);
        ctx.fillRect(cx, cy, cw, ch);
      }
      ctx.strokeStyle = paintColor(state.theme, table.borderColor, state.theme.separator);
      ctx.lineWidth = table.borderWidth;
      ctx.setLineDash([]);
      ctx.strokeRect(cx, cy, cw, ch);
      if (cell.text !== undefined) {
        ctx.fillStyle = paintColor(state.theme, cell.textColor, state.theme.text);
        const size = studyTableFontSize(
          typeof cell.textSize === "number" ? cell.textSize : studyTablePresetFontSize(cell.textSize),
        );
        const metrics = studyTableCellMetrics(
          cell.text,
          size,
          studyFontFamily(cell.fontFamily),
          table.borderWidth,
          (line, font) => measureStudyText(ctx, line, font),
          cell.bold,
          cell.italic,
        );
        ctx.font = metrics.font;
        ctx.textAlign = cell.hAlign;
        ctx.textBaseline = "middle";
        const textX = cell.hAlign === "left"
          ? cx + metrics.padding
          : cell.hAlign === "right"
            ? cx + cw - metrics.padding
            : cx + cw / 2;
        const firstCenter = cell.vAlign === "top"
          ? cy + metrics.padding + metrics.fontSize / 2
          : cell.vAlign === "bottom"
            ? cy + ch - metrics.padding - metrics.textHeight + metrics.fontSize / 2
            : cy + (ch - metrics.textHeight) / 2 + metrics.fontSize / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx, cy, cw, ch);
        ctx.clip();
        paintStudyLines(ctx, metrics.lines, textX, firstCenter, metrics.lineHeight);
        ctx.restore();
      }
    }
  }
}

function paintTrade(
  ctx: CanvasRenderingContext2D,
  trade: TradeOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const x = timeToX(state, trade.time);
  if (x === null) return;
  const y = scale.toY(trade.price);
  const color = trade.side === "buy" ? state.theme.up : state.theme.down;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (trade.side === "buy") {
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x - 5, y + 3);
    ctx.lineTo(x + 5, y + 3);
  } else {
    ctx.moveTo(x, y + 7);
    ctx.lineTo(x - 5, y - 3);
    ctx.lineTo(x + 5, y - 3);
  }
  ctx.closePath();
  ctx.fill();
  if (trade.label !== undefined) {
    ctx.fillStyle = state.theme.text;
    ctx.font = studyFont(10, studyFontFamily(undefined));
    ctx.textAlign = "center";
    ctx.fillText(trade.label, x, y + (trade.side === "buy" ? 14 : -10));
  }
  void layer;
}

function paintProfile(
  ctx: CanvasRenderingContext2D,
  profile: ProfileOutput,
  layer: StudyRenderLayer,
  scale: PriceScale,
  state: StudyCanvasState,
): void {
  const pane = state.paneForPane(layer.paneId);
  if (pane === null) return;
  const plotWidth = state.layout.plotRight - state.layout.plotLeft;
  const width = Math.max(1, plotWidth * (profile.width / 100));
  let maxVolume = 1;
  for (const bin of profile.bins) {
    if (Number.isFinite(bin.volume) && bin.volume > maxVolume) maxVolume = bin.volume;
  }
  for (const bin of profile.bins) {
    const y = scale.toY(bin.price);
    const barWidth = width * (bin.volume / maxVolume);
    const x = profile.side === "right" ? state.layout.plotRight - barWidth : state.layout.plotLeft;
    ctx.fillStyle = state.theme.accentSoft;
    ctx.globalAlpha = profile.opacity ?? 0.5;
    ctx.fillRect(x, y - 1, barWidth, 2);
  }
  if (profile.pointOfControl !== null) {
    ctx.globalAlpha = 1;
    const y = scale.toY(profile.pointOfControl);
    ctx.strokeStyle = state.theme.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(profile.side === "right" ? state.layout.plotRight - width : state.layout.plotLeft, y);
    ctx.lineTo(profile.side === "right" ? state.layout.plotRight : state.layout.plotLeft + width, y);
    ctx.stroke();
  }
  void pane;
}

