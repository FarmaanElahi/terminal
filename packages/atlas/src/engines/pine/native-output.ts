import type { Bar } from "../../core/types.js";
import type { NativeIndicatorOutput } from "../../core/indicator/NativeIndicator.js";
import type {
  CandleSeries,
  LineLikeKind,
  LineLikeSeries,
  MarkerPoint,
  MarkerSeries,
  SeriesPoint,
  SeriesSpec,
} from "../../core/indicator/model/series.js";
import type {
  Background,
  Fill,
  PriceLine,
} from "../../core/indicator/model/scene.js";
import type {
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingLinefill,
  DrawingPolyline,
  DrawingTable,
  TableCell,
  TableMerge,
} from "../../core/indicator/model/drawings.js";
import type {
  PreparedScript,
  ScriptIndicatorMeta,
} from "../../core/ports/ScriptingEngine.js";
import type { PinePlot, PinePlotPoint, PineRun } from "./normalize.js";
import { barCoordinate } from "./normalize.js";
import { DEFAULT_COLOR, INVISIBLE_COLOR, isVisibleColor, normColor } from "./colors.js";
import { IdentityMap } from "./ids.js";
import { asNumber, asString } from "./utils.js";

export interface PineNativeOutputResult {
  output: NativeIndicatorOutput;
  warnings: string[];
}

interface OutputContext {
  run: PineRun;
  prepared: PreparedScript;
  bars: readonly Bar[];
  ids: IdentityMap;
  overlay: boolean;
  paneId: string;
  seriesByKey: Map<string, SeriesSpec>;
  warnings: string[];
}

const VALUE_KINDS: Record<string, LineLikeKind> = {
  line: "line",
  "style_line": "line",
  "style_linebr": "line",
  "style_linebreaks": "line",
  "style_area": "area",
  "style_areabr": "area",
  "style_stepline": "step",
  "style_steplinebr": "step",
  "style_steplines": "step",
  "style_histogram": "histogram",
  "style_columns": "columns",
  "style_circles": "circles",
  "style_cross": "cross",
};

const MARKER_SHAPES: Record<string, string> = {
  circle: "circle",
  square: "square",
  diamond: "diamond",
  cross: "cross",
  xcross: "xcross",
  flag: "flag",
  arrowup: "arrowUp",
  arrowdown: "arrowDown",
  triangleup: "triangleUp",
  triangledown: "triangleDown",
  labelup: "labelUp",
  labeldown: "labelDown",
};

function plotStyle(plot: PinePlot): string {
  return (plot.style ?? asString(plot.options.style) ?? "line")
    .toLowerCase()
    .replace(/^style[._]/, "style_");
}

function styleKind(plot: PinePlot): LineLikeKind | null {
  const style = plotStyle(plot);
  if (VALUE_KINDS[style]) return VALUE_KINDS[style] ?? null;
  if (style === "area" || style === "step" || style === "line" || style === "histogram" || style === "columns" || style === "circles" || style === "cross") {
    return style as LineLikeKind;
  }
  return null;
}

function interval(bars: readonly Bar[]): number {
  for (let index = bars.length - 1; index > 0; index -= 1) {
    const current = bars[index];
    const previous = bars[index - 1];
    if (!current || !previous) continue;
    const diff = current.t - previous.t;
    if (Number.isFinite(diff) && diff > 0) return diff;
  }
  return 60_000;
}

function projectedTime(bars: readonly Bar[], index: number, step: number): number {
  const direct = bars[index];
  if (direct) return direct.t;
  const last = bars[bars.length - 1];
  if (!last) return 0;
  return last.t + (index - (bars.length - 1)) * step;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pointColor(point: PinePlotPoint | undefined): string | undefined {
  const raw = point?.options?.color;
  return isVisibleColor(raw) ? raw.trim() : undefined;
}

function seriesPoints(
  plot: PinePlot,
  bars: readonly Bar[],
  step: number,
): SeriesPoint[] {
  const offset = Math.trunc(asNumber(plot.options.offset) ?? 0);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  const length = Math.max(bars.length, bars.length + Math.max(0, offset));
  const values = new Array<number | null>(length).fill(null);
  const colors = new Array<string | undefined>(length).fill(undefined);
  const showLast = asNumber(plot.options.show_last);
  const first = showLast !== undefined && showLast > 0
    ? Math.max(0, bars.length - Math.floor(showLast))
    : 0;

  for (const point of plot.data) {
    const baseIndex = byTime.get(point.time);
    if (baseIndex === undefined) continue;
    const index = baseIndex + offset;
    if (index < 0 || index >= length) continue;
    if (index < first) continue;
    values[index] = finiteNumber(point.value);
    colors[index] = pointColor(point);
  }

  return values.map((value, index) => {
    const color = colors[index];
    if (color !== undefined && isVisibleColor(color)) {
      return { time: projectedTime(bars, index, step), value, color };
    }
    return { time: projectedTime(bars, index, step), value };
  });
}

function lineStyle(plot: PinePlot): "solid" | "dashed" | "dotted" {
  const style = (asString(plot.options.linestyle) ?? "").toLowerCase();
  if (style.includes("dot")) return "dotted";
  if (style.includes("dash")) return "dashed";
  return "solid";
}

function createSeries(plot: PinePlot, ctx: OutputContext): SeriesSpec | null {
  const kind = styleKind(plot);
  if (!kind) return null;
  const id = ctx.ids.next("series", plot.title ?? plot.key, plot.key);
  const color = normColor(plot.options.color) ?? DEFAULT_COLOR;
  const width = asNumber(plot.options.linewidth) ?? 1.5;
  const base = asNumber(plot.options.histbase);
  const series: LineLikeSeries = {
    id,
    title: plot.title ?? plot.key,
    paneId: ctx.paneId,
    kind,
    points: seriesPoints(plot, ctx.bars, interval(ctx.bars)),
    style: {
      color,
      width,
      lineStyle: lineStyle(plot),
      ...(base !== undefined && kind !== "line" && kind !== "step" && kind !== "area" ? { base } : {}),
    },
  };
  return series;
}

function createCandles(plot: PinePlot, ctx: OutputContext): CandleSeries | null {
  const id = ctx.ids.next("candle", plot.title ?? plot.key, plot.key);
  const step = interval(ctx.bars);
  const offset = Math.trunc(asNumber(plot.options.offset) ?? 0);
  const byTime = new Map(ctx.bars.map((bar, index) => [bar.t, index]));
  const bars = new Array(plot.data.length);
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index === undefined) continue;
    if (!Array.isArray(point.value)) continue;
    const [open, high, low, close] = point.value;
    if (![open, high, low, close].every((value) => finiteNumber(value) !== null)) continue;
    const target = index + offset;
    if (target < 0) continue;
    bars[target] = {
      time: projectedTime(ctx.bars, target, step),
      open: open as number,
      high: high as number,
      low: low as number,
      close: close as number,
      volume: 0,
    };
  }
  const valid = bars.filter((bar): bar is NonNullable<typeof bar> => Boolean(bar));
  if (!valid.length) return null;
  return {
    id,
    title: plot.title ?? plot.key,
    paneId: ctx.paneId,
    kind: plotStyle(plot) === "candle" ? "candle" : "bar",
    bars: valid,
    style: {
      up: normColor(plot.options.colorup) ?? normColor(plot.options.color) ?? "#089981",
      down: normColor(plot.options.colordown) ?? normColor(plot.options.color) ?? "#f23645",
    },
  };
}

function markerShape(value: unknown): string {
  const raw = (asString(value) ?? "circle").toLowerCase().replace(/^shape[._]/, "").replace(/[_\s]/g, "");
  return MARKER_SHAPES[raw] ?? "circle";
}

function markerPosition(value: unknown): MarkerPoint["position"] {
  const raw = (asString(value) ?? "abovebar").toLowerCase().replace(/^location[._]/, "");
  if (raw.includes("below")) return "belowBar";
  if (raw.includes("absolute")) return "aboveBar";
  return "aboveBar";
}

function createMarkers(plot: PinePlot, ctx: OutputContext): MarkerSeries | null {
  const id = ctx.ids.next("marker", plot.title ?? plot.key, plot.key);
  const byTime = new Map(ctx.bars.map((bar, index) => [bar.t, index]));
  const offset = Math.trunc(asNumber(plot.options.offset) ?? 0);
  const step = interval(ctx.bars);
  const markers: MarkerPoint[] = [];
  const configuredShape = asString(plot.options.shape);
  const position = markerPosition(plot.options.location);
  for (const point of plot.data) {
    if (point.value === false || point.value === null || point.value === 0) continue;
    const baseIndex = byTime.get(point.time);
    if (baseIndex === undefined) continue;
    const target = baseIndex + offset;
    if (target < 0) continue;
    const numeric = finiteNumber(point.value);
    const shape = markerShape(configuredShape ?? (numeric !== null && numeric < 0 ? "arrowdown" : "arrowup"));
    const text = asString(point.options?.text) ?? asString(point.options?.char) ?? asString(plot.options.text);
    const color = pointColor(point) ?? normColor(plot.options.color) ?? DEFAULT_COLOR;
    markers.push({
      time: projectedTime(ctx.bars, target, step),
      position,
      shape,
      color,
      ...(text ? { text } : {}),
    });
  }
  if (!markers.length) return null;
  return {
    id,
    title: plot.title ?? plot.key,
    paneId: ctx.paneId,
    kind: "markers",
    markers,
  };
}

function createFill(plot: PinePlot, ctx: OutputContext): Fill | null {
  const from = plot.plot1;
  const to = plot.plot2;
  if (!from || !to) return null;
  const fromSeries = ctx.seriesByKey.get(from);
  const toSeries = ctx.seriesByKey.get(to);
  if (!fromSeries || !toSeries) return null;
  const byTime = new Map(ctx.bars.map((bar, index) => [bar.t, index]));
  const colors = new Array<string | null>(ctx.bars.length).fill(null);
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index === undefined) continue;
    const raw = point.options?.color;
    colors[index] = isVisibleColor(raw) ? raw.trim() : null;
  }
  return {
    id: ctx.ids.next("fill", plot.title ?? plot.key, plot.key),
    paneId: ctx.paneId,
    fromSeriesId: fromSeries.id,
    toSeriesId: toSeries.id,
    ...(normColor(plot.options.color) ? { color: normColor(plot.options.color) } : {}),
    ...(colors.some((color) => color !== null) ? { colors } : {}),
  };
}

function createBackgrounds(plot: PinePlot, ctx: OutputContext): Background[] {
  const byTime = new Map(ctx.bars.map((bar, index) => [bar.t, index]));
  const step = interval(ctx.bars);
  const output: Background[] = [];
  let run: Background | null = null;
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index === undefined) continue;
    const color = isVisibleColor(point.options?.color) ? point.options?.color : undefined;
    if (!color) continue;
    const from = projectedTime(ctx.bars, index, step);
    const to = projectedTime(ctx.bars, index + 1, step);
    if (run && run.color === color && run.to === from) {
      run = {
        id: run.id,
        paneId: run.paneId,
        from: run.from,
        to,
        color: run.color,
      };
      output[output.length - 1] = run;
    } else {
      run = {
        id: ctx.ids.next("background", plot.title ?? plot.key, `${index}:${plot.key}`),
        paneId: ctx.paneId,
        from,
        to,
        color,
      };
      output.push(run);
    }
  }
  return output;
}

function createPriceLines(plot: PinePlot, ctx: OutputContext): PriceLine[] {
  const value = plot.data.map((point) => finiteNumber(point.value)).find((item) => item !== null);
  if (value == null) return [];
  return [{
    id: ctx.ids.next("priceLine", plot.title ?? plot.key, plot.key),
    paneId: ctx.paneId,
    price: value,
    ...(normColor(plot.options.color) ? { color: normColor(plot.options.color) } : {}),
    lineStyle: lineStyle(plot),
    ...(asNumber(plot.options.linewidth) !== undefined
      ? { width: asNumber(plot.options.linewidth) }
      : {}),
    ...(plot.title ? { title: plot.title } : {}),
  }];
}

function normalizeXLoc(value: unknown): "bar_index" | "bar_time" {
  const text = (asString(value) ?? "").toLowerCase();
  return text.includes("time") || text === "bt" ? "bar_time" : "bar_index";
}

function xIndex(bars: readonly Bar[], value: unknown, xloc: unknown): number {
  const x = asNumber(value);
  if (x === undefined) return Number.NaN;
  return barCoordinate(bars, x, xloc);
}

function drawingColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return isVisibleColor(value) ? value.trim() : INVISIBLE_COLOR;
}

function lineStyleFromValue(value: unknown): "solid" | "dashed" | "dotted" {
  const text = (asString(value) ?? "").toLowerCase();
  if (text.includes("dot")) return "dotted";
  if (text.includes("dash")) return "dashed";
  return "solid";
}

function createDrawings(
  plot: PinePlot,
  ctx: OutputContext,
): {
  lines: DrawingLine[];
  boxes: DrawingBox[];
  labels: DrawingLabel[];
  polylines: DrawingPolyline[];
  linefills: DrawingLinefill[];
  tables: DrawingTable[];
} {
  const lines: DrawingLine[] = [];
  const boxes: DrawingBox[] = [];
  const labels: DrawingLabel[] = [];
  const polylines: DrawingPolyline[] = [];
  const linefills: DrawingLinefill[] = [];
  const tables: DrawingTable[] = [];
  const values = plot.data[plot.data.length - 1]?.value;
  if (!Array.isArray(values)) return { lines, boxes, labels, polylines, linefills, tables };
  for (const raw of values as unknown as Record<string, unknown>[]) {
    if (raw._deleted === true) continue;
    const style = plotStyle(plot);
    if (style === "drawing_line") {
      const xloc = normalizeXLoc(raw.xloc);
      const x1 = xIndex(ctx.bars, raw.x1, xloc);
      const x2 = xIndex(ctx.bars, raw.x2, xloc);
      const y1 = asNumber(raw.y1);
      const y2 = asNumber(raw.y2);
      if (!Number.isFinite(x1) || !Number.isFinite(x2) || y1 === undefined || y2 === undefined) continue;
      const extend = (asString(raw.extend) ?? "").toLowerCase();
      lines.push({
        id: ctx.ids.next("line", plot.title ?? plot.key, raw.id),
        paneId: ctx.paneId,
        xloc,
        x1,
        y1,
        x2,
        y2,
        extend: extend.includes("both") ? "both" : extend.includes("left") ? "left" : extend.includes("right") ? "right" : "none",
        color: drawingColor(raw.color),
        invisible: drawingColor(raw.color) !== undefined,
        width: Math.max(1, asNumber(raw.width) ?? 1),
        style: lineStyleFromValue(raw.style),
        arrowLeft: String(raw.style ?? "").toLowerCase().includes("arrow_both") || String(raw.style ?? "").toLowerCase().includes("arrow_left"),
        arrowRight: String(raw.style ?? "").toLowerCase().includes("arrow_both") || String(raw.style ?? "").toLowerCase().includes("arrow_right"),
      });
    } else if (style === "drawing_box") {
      const xloc = normalizeXLoc(raw.xloc);
      const left = xIndex(ctx.bars, raw.left, xloc);
      const right = xIndex(ctx.bars, raw.right, xloc);
      const top = asNumber(raw.top);
      const bottom = asNumber(raw.bottom);
      if (!Number.isFinite(left) || !Number.isFinite(right) || top === undefined || bottom === undefined) continue;
      const extend = (asString(raw.extend) ?? "").toLowerCase();
      boxes.push({
        id: ctx.ids.next("box", plot.title ?? plot.key, raw.id),
        paneId: ctx.paneId,
        xloc,
        left: Math.min(left, right),
        right: Math.max(left, right),
        top,
        bottom,
        extend: extend.includes("both") ? "both" : extend.includes("left") ? "left" : extend.includes("right") ? "right" : "none",
        bgColor: drawingColor(raw.bgcolor),
        borderColor: drawingColor(raw.border_color),
        borderWidth: Math.max(0, asNumber(raw.border_width) ?? 1),
        borderStyle: lineStyleFromValue(raw.border_style),
        text: asString(raw.text),
        textColor: drawingColor(raw.text_color),
        textSize: "normal",
        hAlign: "center",
        vAlign: "center",
        wrap: false,
        fontFamily: "default",
        bold: false,
        italic: false,
      });
    } else if (style === "label") {
      const xloc = normalizeXLoc(raw.xloc);
      const x = xIndex(ctx.bars, raw.x, xloc);
      const y = asNumber(raw.y);
      if (!Number.isFinite(x) || y === undefined) continue;
      const yloc = (asString(raw.yloc) ?? "price").toLowerCase();
      labels.push({
        id: ctx.ids.next("label", plot.title ?? plot.key, raw.id),
        paneId: ctx.paneId,
        xloc,
        x,
        y,
        yloc: yloc.includes("above") ? "abovebar" : yloc.includes("below") ? "belowbar" : "price",
        text: asString(raw.text),
        style: "label_down",
        color: drawingColor(raw.color),
        textColor: drawingColor(raw.textcolor),
        size: "normal",
        textAlign: "center",
        fontFamily: "default",
        bold: false,
        italic: false,
      });
    } else if (style === "drawing_polyline") {
      const rawPoints = Array.isArray(raw.points) ? raw.points as Record<string, unknown>[] : [];
      const xloc = normalizeXLoc(raw.xloc);
      const points = rawPoints.flatMap((point) => {
        const price = asNumber(point.price);
        const x = xIndex(ctx.bars, xloc === "bar_time" ? point.time : point.index, xloc);
        return price !== undefined && Number.isFinite(x) ? [{ xloc, x, price }] : [];
      });
      if (points.length < 2) continue;
      polylines.push({
        id: ctx.ids.next("polyline", plot.title ?? plot.key, raw.id),
        paneId: ctx.paneId,
        points,
        curved: raw.curved === true,
        closed: raw.closed === true,
        lineColor: drawingColor(raw.line_color),
        fillColor: drawingColor(raw.fill_color),
        lineWidth: Math.max(1, asNumber(raw.line_width) ?? 1),
        lineStyle: lineStyleFromValue(raw.line_style),
        arrowLeft: false,
        arrowRight: false,
      });
    } else if (style === "linefill") {
      const raw1 = raw.line1 as Record<string, unknown> | undefined;
      const raw2 = raw.line2 as Record<string, unknown> | undefined;
      if (!raw1 || !raw2) continue;
      const toLine = (line: Record<string, unknown>, suffix: string): DrawingLine | null => {
        const xloc = normalizeXLoc(line.xloc);
        const x1 = xIndex(ctx.bars, line.x1, xloc);
        const x2 = xIndex(ctx.bars, line.x2, xloc);
        const y1 = asNumber(line.y1);
        const y2 = asNumber(line.y2);
        if (!Number.isFinite(x1) || !Number.isFinite(x2) || y1 === undefined || y2 === undefined) return null;
        return {
          id: ctx.ids.next("linefill-line", plot.title ?? plot.key, `${raw.id ?? "fill"}:${suffix}`),
          paneId: ctx.paneId,
          xloc,
          x1,
          y1,
          x2,
          y2,
          extend: "none",
          color: drawingColor(line.color),
          invisible: false,
          width: Math.max(1, asNumber(line.width) ?? 1),
          style: lineStyleFromValue(line.style),
          arrowLeft: false,
          arrowRight: false,
        };
      };
      const line1 = toLine(raw1, "a");
      const line2 = toLine(raw2, "b");
      if (line1 && line2) {
        linefills.push({
          id: ctx.ids.next("linefill", plot.title ?? plot.key, raw.id),
          paneId: ctx.paneId,
          line1,
          line2,
          color: drawingColor(raw.color),
        });
      }
    } else if (style === "table") {
      const rawCells = Array.isArray(raw.cells) ? raw.cells as unknown[][] : [];
      const columns = Math.max(1, Math.round(asNumber(raw.columns) ?? 1));
      const rows = Math.max(1, Math.round(asNumber(raw.rows) ?? 1));
      const cells: Array<Array<TableCell | null>> = Array.from(
        { length: rows },
        () => Array.from({ length: columns }, () => null),
      );
      const merges: TableMerge[] = [];
      for (let row = 0; row < rawCells.length; row += 1) {
        const rawRow = rawCells[row];
        if (!Array.isArray(rawRow)) continue;
        for (let column = 0; column < rawRow.length; column += 1) {
          const cell = rawRow[column];
          if (!cell || typeof cell !== "object") continue;
          const value = cell as Record<string, unknown>;
          if (value._merged === true) continue;
          const text = asString(value.text);
          if (!text && asNumber(value.startCol) === undefined) continue;
          const targetRow = cells[row];
          if (!targetRow) continue;
          targetRow[column] = {
            ...(text ? { text } : {}),
            ...(drawingColor(value.text_color) ? { textColor: drawingColor(value.text_color) } : {}),
            ...(drawingColor(value.bgcolor) ? { bgColor: drawingColor(value.bgcolor) } : {}),
            hAlign: "center",
            vAlign: "center",
            textSize: "normal",
            fontFamily: "default",
            bold: false,
            italic: false,
          };
        }
      }
      const position = (asString(raw.position) ?? "top_right").toLowerCase().replace(/^position[._]/, "");
      tables.push({
        id: ctx.ids.next("table", plot.title ?? plot.key, raw.id),
        paneId: ctx.paneId,
        position: "top_right",
        columns,
        rows,
        ...(drawingColor(raw.bgcolor) ? { bgColor: drawingColor(raw.bgcolor) } : {}),
        ...(drawingColor(raw.frame_color) ? { frameColor: drawingColor(raw.frame_color) } : {}),
        frameWidth: Math.max(0, asNumber(raw.frame_width) ?? 1),
        ...(drawingColor(raw.border_color) ? { borderColor: drawingColor(raw.border_color) } : {}),
        borderWidth: Math.max(0, asNumber(raw.border_width) ?? 1),
        cells,
        merges,
        ...(position === "top_left" || position === "top_center" || position === "middle_left" || position === "middle_center" || position === "middle_right" || position === "bottom_left" || position === "bottom_center" || position === "bottom_right"
          ? { position: position as DrawingTable["position"] }
          : {}),
      });
    }
  }
  return { lines, boxes, labels, polylines, linefills, tables };
}

export function toNativeOutput(
  run: PineRun,
  prepared: PreparedScript,
  bars: readonly Bar[],
): PineNativeOutputResult {
  const overlay = run.meta.overlay || prepared.meta.overlay;
  const paneId = overlay ? "main" : "study";
  const ids = new IdentityMap();
  const seriesByKey = new Map<string, SeriesSpec>();
  const series: SeriesSpec[] = [];
  const fills: Fill[] = [];
  const backgrounds: Background[] = [];
  const priceLines: PriceLine[] = [];
  const lines: DrawingLine[] = [];
  const barColors: NonNullable<NativeIndicatorOutput["barColors"]> = [];
  const boxes: DrawingBox[] = [];
  const labels: DrawingLabel[] = [];
  const polylines: DrawingPolyline[] = [];
  const linefills: DrawingLinefill[] = [];
  const tables: DrawingTable[] = [];
  const warnings: string[] = [];
  const ctx: OutputContext = {
    run,
    prepared,
    bars,
    ids,
    overlay,
    paneId,
    seriesByKey,
    warnings,
  };

  for (const plot of run.plots) {
    const style = plotStyle(plot);
    if (style === "fill") {
      const fill = createFill(plot, ctx);
      if (fill) fills.push(fill);
      continue;
    }
    if (style === "hline") {
      priceLines.push(...createPriceLines(plot, ctx));
      continue;
    }
    if (style === "background" || style === "barcolor") {
      if (style === "background") backgrounds.push(...createBackgrounds(plot, ctx));
      else {
        const byTime = new Map(bars.map((bar, index) => [bar.t, bar]));
        for (const point of plot.data) {
          if (!byTime.has(point.time)) continue;
          const color = isVisibleColor(point.options?.color)
            ? point.options?.color
            : normColor(plot.options.color);
          if (!color) continue;
          barColors.push({ time: point.time, color });
        }
      }
      continue;
    }
    if (style === "shape" || style === "char") {
      const markers = createMarkers(plot, ctx);
      if (markers) {
        series.push(markers);
        seriesByKey.set(plot.key, markers);
      }
      continue;
    }
    if (style === "candle" || style === "ohlc" || style === "bar") {
      const candles = createCandles(plot, ctx);
      if (candles) {
        series.push(candles);
        seriesByKey.set(plot.key, candles);
      }
      continue;
    }
    if (style.startsWith("drawing_") || style === "label" || style === "linefill" || style === "table") {
      const drawings = createDrawings(plot, ctx);
      lines.push(...drawings.lines);
      boxes.push(...drawings.boxes);
      labels.push(...drawings.labels);
      polylines.push(...drawings.polylines);
      linefills.push(...drawings.linefills);
      tables.push(...drawings.tables);
      continue;
    }
    const mapped = createSeries(plot, ctx);
    if (mapped) {
      series.push(mapped);
      seriesByKey.set(plot.key, mapped);
    }
  }

  if (run.trades?.length) {
    const markers: MarkerPoint[] = [];
    for (const trade of run.trades) {
      markers.push({
        time: trade.entryTime,
        position: trade.side === "long" ? "belowBar" : "aboveBar",
        shape: trade.side === "long" ? "arrowUp" : "arrowDown",
        color: trade.side === "long" ? "#089981" : "#f23645",
        text: trade.side === "long" ? "Long" : "Short",
      });
      if (trade.exitTime !== undefined) {
        markers.push({
          time: trade.exitTime,
          position: trade.side === "long" ? "aboveBar" : "belowBar",
          shape: trade.side === "long" ? "arrowDown" : "arrowUp",
          color: "#787b86",
          text: "Exit",
        });
      }
    }
    if (markers.length) {
      series.push({
        id: ids.next("marker", "trades", "strategy"),
        title: "Trades",
        paneId,
        kind: "markers",
        markers,
      });
    }
  }

  return {
    output: {
      series,
      ...(fills.length ? { fills } : {}),
      ...(backgrounds.length ? { backgrounds } : {}),
      ...(priceLines.length ? { priceLines } : {}),
      ...(lines.length ? { lines } : {}),
      ...(boxes.length ? { boxes } : {}),
      ...(labels.length ? { labels } : {}),
      ...(polylines.length ? { polylines } : {}),
      ...(linefills.length ? { linefills } : {}),
      ...(tables.length ? { tables } : {}),
      ...(barColors.length ? { barColors } : {}),
    },
    warnings,
  };
}

export function outputMeta(
  run: PineRun,
  prepared: PreparedScript,
): ScriptIndicatorMeta {
  const title = run.meta.title || prepared.meta.title;
  const shorttitle = run.meta.shorttitle &&
    run.meta.shorttitle !== prepared.reference.scriptId &&
    run.meta.shorttitle !== prepared.meta.title
    ? run.meta.shorttitle
    : title;
  return {
    title,
    ...(shorttitle ? { shorttitle } : {}),
    overlay: run.meta.overlay || prepared.meta.overlay,
    ...(run.meta.precision !== undefined ? { precision: run.meta.precision } : {}),
    ...(run.meta.format !== undefined ? { format: run.meta.format } : {}),
  };
}
