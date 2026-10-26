import type {
  Bar,
  PreparedScript,
  StudyFillSchema,
  StudyLabelStyle,
  StudyBand,
  StudyLevel,
  StudyMarkerLocation,
  StudyMarkerShape,
  StudyPlotSchema,
  StudyPlotType,
  StudySchema,
} from "@terminal/charts/core";
import { StudyPlotDisplayTarget } from "@terminal/charts/core";
import type { PineSceneResult, PineSceneSeries, StudyDrawing, StudyLabelDrawing, StudyLabelYLoc, StudyLineDrawing, StudyMarker, StudyTableCell, StudyTableDrawing, StudyTablePosition } from "./scene-types.js";
import { DEFAULT_COLOR, INVISIBLE_COLOR, isVisibleColor, normColor } from "./colors.js";
import { IdentityMap } from "./ids.js";
import type { PinePlot, PinePlotPoint, PineRun } from "./normalize.js";
import { barCoordinate, displayIncludesPane } from "./normalize.js";
import { asNumber, asString } from "./utils.js";

const STYLE_TO_TYPE: Record<string, StudyPlotType> = {
  line: "line",
  style_line: "line",
  style_linebr: "line-breaks",
  style_area: "area",
  style_areabr: "area-breaks",
  style_stepline: "stepline",
  style_steplinebr: "step-breaks",
  style_stepline_diamond: "step-diamonds",
  style_histogram: "histogram",
  style_columns: "columns",
  style_circles: "circles",
  style_cross: "cross",
};

const SERIES_STYLES = new Set(["line", "style_line", "style_linebr", "style_area", "style_areabr", "style_stepline", "style_steplinebr", "style_stepline_diamond", "style_histogram", "style_columns", "style_circles", "style_cross"]);

const MARKER_SHAPES: Record<string, StudyMarkerShape> = {
  circle: "circle",
  square: "square",
  diamond: "diamond",
  cross: "cross",
  xcross: "xcross",
  flag: "flag",
  arrowup: "arrow_up",
  arrowdown: "arrow_down",
  triangleup: "triangle_up",
  triangledown: "triangle_down",
  labelup: "label_up",
  labeldown: "label_down",
};

const LABEL_STYLE_NAMES: Record<string, StudyLabelStyle> = {
  labelup: "label_up",
  labeldown: "label_down",
  labelleft: "label_left",
  labelright: "label_right",
  labelcenter: "label_center",
  labellowerleft: "label_lower_left",
  labellowerright: "label_lower_right",
  labelupperleft: "label_upper_left",
  labelupperright: "label_upper_right",
  arrowup: "arrow_up",
  arrowdown: "arrow_down",
  triangleup: "triangle_up",
  triangledown: "triangle_down",
  circle: "circle",
  cross: "cross",
  xcross: "xcross",
  diamond: "diamond",
  flag: "flag",
  square: "square",
  textoutline: "text_outline",
  none: "none",
};

const TABLE_POSITIONS = new Set<StudyTablePosition>([
  "top_left", "top_center", "top_right",
  "middle_left", "middle_center", "middle_right",
  "bottom_left", "bottom_center", "bottom_right",
]);

function labelStyle(value: unknown): StudyLabelStyle {
  const name = (asString(value) ?? "label_down")
    .toLowerCase()
    .replace(/^style[._]/, "")
    .replace(/[_\s]/g, "");
  return LABEL_STYLE_NAMES[name] ?? "label_down";
}

function labelYLoc(value: unknown): StudyLabelYLoc {
  const name = (asString(value) ?? "").toLowerCase();
  if (name.includes("above") || name === "ab") return "abovebar";
  if (name.includes("below") || name === "bl") return "belowbar";
  if (name.includes("auto")) return "auto";
  return "price";
}

function labelSize(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  switch ((asString(value) ?? "").toLowerCase().replace(/^size[._]/, "")) {
    case "auto": return 0;
    case "tiny": return 7.2;
    case "small": return 9.6;
    case "normal": return 12;
    case "large": return 18;
    case "huge": return 24;
    default: return 12;
  }
}

function tableTextSize(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  switch ((asString(value) ?? "").toLowerCase().replace(/^size[._]/, "")) {
    case "auto": return 14;
    case "tiny": return 8;
    case "small": return 10;
    case "normal": return 14;
    case "large": return 20;
    case "huge": return 36;
    default: return 14;
  }
}

function boxTextSize(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  switch ((asString(value) ?? "").toLowerCase().replace(/^size[._]/, "")) {
    case "auto": return 0;
    case "tiny": return 8;
    case "small": return 10;
    case "normal": return 14;
    case "large": return 20;
    case "huge": return 36;
    default: return 14;
  }
}

function textFormatting(value: unknown): { bold?: boolean; italic?: boolean } {
  const text = (asString(value) ?? "").toLowerCase();
  return {
    ...(text.includes("bold") ? { bold: true } : {}),
    ...(text.includes("italic") ? { italic: true } : {}),
  };
}

function textFontType(value: unknown): "default" | "monospace" | undefined {
  const text = (asString(value) ?? "").toLowerCase();
  if (!text) return undefined;
  return text.includes("mono") ? "monospace" : "default";
}

function nullSeries(length: number): (number | null)[] {
  return new Array<number | null>(length).fill(null);
}

function pointIndex(bars: readonly Bar[], time: number): number {
  let low = 0;
  let high = bars.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const value = bars[middle]!.t;
    if (value === time) return middle;
    if (value < time) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

function representativeColor(plot: PinePlot): string | undefined {
  for (const point of plot.data) {
    const color = normColor(point.options?.color);
    if (color) return color;
  }
  return normColor(plot.options.color);
}

function firstIndex(plot: PinePlot): number {
  const showLast = asNumber(plot.options.show_last);
  if (showLast === undefined || showLast <= 0) return 0;
  return Math.max(0, plot.data.length - Math.floor(showLast));
}

function normDrawingColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return isVisibleColor(value) ? value.trim() : INVISIBLE_COLOR;
}

function pointColor(point: PinePlotPoint | undefined, fallback: string | undefined): string | undefined {
  if (point?.options && "color" in point.options) {
    const raw = point.options.color;
    return isVisibleColor(raw) ? raw.trim() : INVISIBLE_COLOR;
  }
  return fallback;
}

function hasPerBarColor(plot: PinePlot): boolean {
  return plot.data.some((point) => point.options && point.options.color !== undefined);
}

function colorSeries(plot: PinePlot, bars: readonly Bar[], fallback?: string): (string | null)[] | undefined {
  if (!hasPerBarColor(plot) && !fallback) return undefined;
  const colors = new Array<string | null>(bars.length).fill(null);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index == null) continue;
    const raw = point.options && "color" in point.options ? point.options.color : fallback;
    colors[index] = isVisibleColor(raw) ? raw.trim() : INVISIBLE_COLOR;
  }
  return colors;
}

function mapFillStyle(
  fill: PinePlot,
  bars: readonly Bar[],
): Pick<StudyFillSchema, "color" | "colors" | "gradient" | "fillgaps" | "showLast"> {
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  const isGradient = fill.options.gradient === true || fill.data.some((point) =>
    point.options && (typeof point.options.top_color === "string" || typeof point.options.bottom_color === "string")
  );
  const gradient = new Array<NonNullable<StudyFillSchema["gradient"]>[number]>(bars.length).fill(null);
  const colors = new Array<string | null>(bars.length).fill(null);
  let hasGradient = false;
  let hasColor = false;
  for (const point of fill.data) {
    const index = byTime.get(point.time);
    if (index == null) continue;
    const options = point.options ?? {};
    if (isGradient) {
      const topValue = asNumber(options.top_value);
      const bottomValue = asNumber(options.bottom_value);
      if (topValue === undefined || bottomValue === undefined) continue;
      const topColor = asString(options.top_color) ?? "rgba(0,0,0,0)";
      const bottomColor = asString(options.bottom_color) ?? "rgba(0,0,0,0)";
      gradient[index] = { topValue, bottomValue, topColor, bottomColor };
      hasGradient = true;
      continue;
    }
    const color = normColor(options.color);
    if (color) {
      colors[index] = color;
      hasColor = true;
    } else if (options.color === null || options.color === "na") {
      colors[index] = null;
      hasColor = true;
    }
  }
  const showLast = asNumber(fill.options.show_last);
  return {
    color: representativeColor(fill) ?? DEFAULT_COLOR,
    ...(hasColor ? { colors } : {}),
    ...(hasGradient ? { gradient } : {}),
    ...(fill.options.fillgaps === true ? { fillgaps: true } : {}),
    ...(showLast !== undefined && showLast > 0 ? { showLast: Math.floor(showLast) } : {}),
  };
}

function mapDisplay(value: unknown): number | undefined {
  const raw = asString(value);
  if (raw === undefined) return undefined;
  let text = raw.toLowerCase().replace(/^display[._]/, "");
  if (text.includes("none")) return 0;
  if (!text || text.includes("all")) return StudyPlotDisplayTarget.All;
  const tokens: Array<[string, number]> = [
    ["data_window", StudyPlotDisplayTarget.DataWindow],
    ["price_scale", StudyPlotDisplayTarget.PriceScale],
    ["status_line", StudyPlotDisplayTarget.StatusLine],
    ["pane", StudyPlotDisplayTarget.Pane],
  ];
  let display = 0;
  let index = 0;
  while (index < text.length) {
    const found = tokens.find(([token]) => text.startsWith(token, index));
    if (!found) return undefined;
    display |= found[1];
    index += found[0].length;
  }
  return display || undefined;
}

function mapSeries(
  plot: PinePlot,
  bars: readonly Bar[],
  id: string,
  type: StudyPlotType,
): { schema: StudyPlotSchema; result: PineSceneSeries } {
  const values = nullSeries(bars.length);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index == null) continue;
    values[index] = typeof point.value === "number" && Number.isFinite(point.value) ? point.value : null;
  }
  const first = firstIndex(plot);
  if (first > 0) for (let index = 0; index < first; index += 1) values[index] = null;
  const fallback = representativeColor(plot) ?? DEFAULT_COLOR;
  const colors = colorSeries(plot, bars);
  const offset = asNumber(plot.options.offset);
  const width = asNumber(plot.options.linewidth);
  const base = asNumber(plot.options.histbase);
  const baseline = base ?? (type === "columns" || type === "histogram" ? 0 : undefined);
  const display = mapDisplay(plot.options.display);
  return {
    schema: {
      id,
      title: plot.title ?? plot.key,
      type,
      color: fallback,
      width: width ?? 1.5,
      ...(plot.options.force_overlay === true ? { overlay: true } : {}),
      ...(offset !== undefined && offset !== 0 ? { offset: Math.trunc(offset) } : {}),
      ...(baseline !== undefined ? { baseline } : {}),
      ...(display !== undefined ? { display } : {}),
    },
    result: {
      values,
      ...(colors ? { colors } : {}),
    },
  };
}

function mapCandle(
  plot: PinePlot,
  bars: readonly Bar[],
  id: string,
  type: "candle" | "ohlc",
): { schema: StudyPlotSchema; result: PineSceneSeries } {
  const candles = new Array<Extract<PineSceneSeries["candles"], readonly unknown[]>[number]>(bars.length).fill(null);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  const first = firstIndex(plot);
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index == null || index < first || !Array.isArray(point.value)) continue;
    const [o, h, l, c] = point.value as unknown[];
    if (![o, h, l, c].every((value) => typeof value === "number" && Number.isFinite(value))) continue;
    const body = normColor(point.options?.color);
    const wick = normColor(point.options?.wickcolor);
    const border = normColor(point.options?.bordercolor);
    candles[index] = {
      time: bars[index]!.t,
      open: o as number,
      high: h as number,
      low: l as number,
      close: c as number,
      ...(body ? { color: body } : {}),
      ...(wick ? { wickColor: wick } : {}),
      ...(border ? { borderColor: border } : {}),
    };
  }
  return {
    schema: {
      id,
      title: plot.title ?? plot.key,
      type,
      color: representativeColor(plot) ?? DEFAULT_COLOR,
      ...(plot.options.force_overlay === true ? { overlay: true } : {}),
      ...(asNumber(plot.options.offset) ? { offset: Math.trunc(asNumber(plot.options.offset)!) } : {}),
      ...(mapDisplay(plot.options.display) !== undefined ? { display: mapDisplay(plot.options.display) } : {}),
    },
    result: {
      values: nullSeries(bars.length),
      candles,
    },
  };
}

function mapBackground(plot: PinePlot, bars: readonly Bar[], id: string, type: "bgcolor" | "barcolor"): { schema: StudyPlotSchema; result: PineSceneSeries } {
  const values = nullSeries(bars.length);
  const colors = new Array<string | null>(bars.length).fill(null);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  const first = firstIndex(plot);
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index == null || index < first) continue;
    const active = point.value === true || (typeof point.value === "number" && Number.isFinite(point.value) && point.value !== 0);
    const color = normColor(point.options?.color) ?? normColor(plot.options.color);
    if (active && color) {
      values[index] = 1;
      colors[index] = color;
    }
  }
  return {
    schema: {
      id,
      title: plot.title ?? plot.key,
      type,
      color: representativeColor(plot) ?? DEFAULT_COLOR,
      ...(plot.options.force_overlay === true ? { overlay: true } : {}),
      ...(asNumber(plot.options.offset) ? { offset: Math.trunc(asNumber(plot.options.offset)!) } : {}),
      ...(mapDisplay(plot.options.display) !== undefined ? { display: mapDisplay(plot.options.display) } : {}),
    },
    result: { values, colors },
  };
}

function markerShape(value: unknown): StudyMarkerShape {
  const name = (asString(value) ?? "").toLowerCase().replace(/^shape[._]/, "").replace(/_/g, "");
  return MARKER_SHAPES[name] ?? "circle";
}

function markerLocation(value: unknown): StudyMarkerLocation {
  const name = (asString(value) ?? "").toLowerCase().replace(/^location[._]/, "");
  if (name === "absolute") return "absolute";
  if (name === "top") return "top";
  if (name === "bottom") return "bottom";
  if (name.includes("below")) return "below_bar";
  return "above_bar";
}

function markerSize(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(4, value);
  switch ((asString(value) ?? "").toLowerCase().replace(/^size[._]/, "")) {
    case "tiny": return 8;
    case "small": return 10;
    case "normal": return 13;
    case "large": return 17;
    case "huge": return 22;
    default: return 10;
  }
}

function mapMarkers(plot: PinePlot, bars: readonly Bar[], id: string, style: "shape" | "char"): { schema: StudyPlotSchema; result: PineSceneSeries } {
  const values = nullSeries(bars.length);
  const colors = new Array<string | null>(bars.length).fill(null);
  const texts = new Array<string | null>(bars.length).fill(null);
  const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
  const first = firstIndex(plot);
  for (const point of plot.data) {
    const index = byTime.get(point.time);
    if (index == null || index < first) continue;
    const value = point.value;
    const visible = value === true || (typeof value === "number" && Number.isFinite(value) && value !== 0);
    if (!visible) continue;
    values[index] = typeof value === "number" ? value : 1;
    const rawColor = point.options && "color" in point.options ? point.options.color : plot.options.color;
    const fallback = representativeColor(plot) ?? DEFAULT_COLOR;
    colors[index] = isVisibleColor(rawColor)
      ? rawColor.trim()
      : rawColor === undefined || rawColor === null
        ? fallback
        : INVISIBLE_COLOR;
    const char = asString(point.options?.char) ?? asString(plot.options.char);
    const text = asString(point.options?.text) ?? asString(plot.options.text);
    texts[index] = style === "char" ? (char ?? text ?? "●") : (text ?? null);
  }
  const shape = style === "char" ? "chars" : "marker";
  const location = markerLocation(plot.options.location);
  const display = mapDisplay(plot.options.display);
  return {
    schema: {
      id,
      title: plot.title ?? plot.key,
      type: shape,
      color: representativeColor(plot) ?? DEFAULT_COLOR,
      markerShape: markerShape(plot.options.shape),
      markerLocation: location,
      ...(plot.options.force_overlay === true ? { overlay: true } : {}),
      scaleContribution: location === "absolute" ? "price" : "none",
      size: markerSize(plot.options.size),
      ...(asNumber(plot.options.offset) ? { offset: Math.trunc(asNumber(plot.options.offset)!) } : {}),
      ...(display !== undefined ? { display } : {}),
      ...(style === "char" ? { textColor: normColor(plot.options.textcolor) } : {}),
    },
    result: { values, colors, texts },
  };
}

function mapHline(plot: PinePlot): StudyLevel | null {
  if (!displayIncludesPane(plot.options.display)) return null;
  let value: number | undefined;
  for (const point of plot.data) {
    if (typeof point.value === "number" && Number.isFinite(point.value)) {
      value = point.value;
      break;
    }
  }
  if (value === undefined) return null;
  const style = (asString(plot.options.linestyle) ?? "dashed").toLowerCase();
  return {
    value,
    label: plot.title ?? plot.key,
    ...(normColor(plot.options.color) ? { color: normColor(plot.options.color) } : {}),
    dashed: !style.includes("solid"),
    ...(asNumber(plot.options.linewidth) ? { width: asNumber(plot.options.linewidth) } : {}),
  };
}

function coerceNum(value: unknown): number | undefined {
  const direct = asNumber(value);
  if (direct !== undefined) return direct;
  if (value && typeof value === "object") {
    const series = value as { data?: unknown[]; offset?: number };
    if (Array.isArray(series.data)) {
      const index = (series.data.length - 1) - (series.offset ?? 0);
      return asNumber(series.data[index]);
    }
  }
  return undefined;
}

function liveObjects(plot: PinePlot): Record<string, unknown>[] {
  const value = plot.data[plot.data.length - 1]?.value;
  return Array.isArray(value) ? value as unknown as Record<string, unknown>[] : [];
}

function normalizeXLoc(value: unknown): "bar_time" | "bar_index" {
  const text = (asString(value) ?? "").toLowerCase();
  return text.includes("time") || text === "bt" ? "bar_time" : "bar_index";
}

function xIndex(bars: readonly Bar[], value: unknown, xloc: unknown): number {
  const x = coerceNum(value);
  if (x === undefined) return Number.NaN;
  return barCoordinate(bars, x, xloc);
}

function lineStyle(value: unknown): {
  dash: readonly number[];
  style: "solid" | "dashed" | "dotted";
  arrow?: "left" | "right" | "both";
} {
  const text = (asString(value) ?? "").toLowerCase();
  const arrow = text.includes("arrow_both")
    ? "both" as const
    : text.includes("arrow_left")
      ? "left" as const
      : text.includes("arrow_right")
        ? "right" as const
        : undefined;
  if (text.includes("dot")) return { dash: [2, 3], style: "dotted", ...(arrow ? { arrow } : {}) };
  if (text.includes("dash")) return { dash: [6, 4], style: "dashed", ...(arrow ? { arrow } : {}) };
  return { dash: [], style: "solid", ...(arrow ? { arrow } : {}) };
}

/** The plot's |value| ceiling plus its pixel-height window (reference platform defaults 5…100). */
function arrowScaleOf(plot: PinePlot): { maxAbs: number; minH: number; maxH: number } {
  let maxAbs = 0;
  for (const point of plot.data) {
    if (typeof point.value === "number" && Number.isFinite(point.value)) {
      maxAbs = Math.max(maxAbs, Math.abs(point.value));
    }
  }
  return {
    maxAbs,
    minH: asNumber(plot.options.minheight) ?? 5,
    maxH: asNumber(plot.options.maxheight) ?? 100,
  };
}

/** Proportional plotarrow height in pixels. */
function arrowPixelSize(value: number, scale: { maxAbs: number; minH: number; maxH: number }): number {
  const t = scale.maxAbs > 0 ? Math.min(1, Math.abs(value) / scale.maxAbs) : 1;
  return Math.max(4, scale.minH + t * (scale.maxH - scale.minH));
}

function mapDrawings(run: PineRun, bars: readonly Bar[], ids: IdentityMap): { drawings: StudyDrawing[]; warnings: string[] } {
  const drawings: StudyDrawing[] = [];
  const warnings: string[] = [];
  for (const plot of run.plots) {
    if (plot.style === "drawing_line") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const xloc = normalizeXLoc(object.xloc);
        const index1 = xIndex(bars, object.x1, xloc);
        const index2 = xIndex(bars, object.x2, xloc);
        const value1 = coerceNum(object.y1);
        const value2 = coerceNum(object.y2);
        if (!Number.isFinite(index1) || !Number.isFinite(index2) || value1 === undefined || value2 === undefined) continue;
        const style = lineStyle(object.style);
        const line: StudyLineDrawing = {
          kind: "line",
          id: ids.next("line", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          index1,
          index2,
          value1,
          value2,
          ...(normDrawingColor(object.color) ? { color: normDrawingColor(object.color) } : {}),
          width: Math.max(1, coerceNum(object.width) ?? 1),
          dash: style.dash,
          ...(style.arrow ? { arrow: style.arrow } : {}),
          extend: (asString(object.extend) ?? "none").toLowerCase().includes("both")
            ? "both"
            : (asString(object.extend) ?? "").toLowerCase().includes("left")
              ? "left"
              : (asString(object.extend) ?? "").toLowerCase().includes("right")
                ? "right"
                : "none",
        };
        drawings.push(line);
      }
    } else if (plot.style === "drawing_box") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const xloc = normalizeXLoc(object.xloc);
        const left = xIndex(bars, object.left, xloc);
        const right = xIndex(bars, object.right, xloc);
        const top = coerceNum(object.top);
        const bottom = coerceNum(object.bottom);
        if (!Number.isFinite(left) || !Number.isFinite(right) || top === undefined || bottom === undefined) continue;
        const style = lineStyle(object.border_style);
        const text = asString(object.text);
        const textColor = normColor(object.text_color) ?? normColor(object.color);
        const formatting = textFormatting(object.text_formatting);
        const halign = (asString(object.text_halign) ?? "center").toLowerCase();
        const valign = (asString(object.text_valign) ?? "middle").toLowerCase();
        const wrap = (asString(object.text_wrap) ?? "").toLowerCase();
        drawings.push({
          kind: "box",
          id: ids.next("box", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          left: Math.min(left, right),
          right: Math.max(left, right),
          top,
          bottom,
          ...((asString(object.extend) ?? "none").toLowerCase().includes("both")
            ? { extend: "both" }
            : (asString(object.extend) ?? "").toLowerCase().includes("left")
              ? { extend: "left" }
              : (asString(object.extend) ?? "").toLowerCase().includes("right")
                ? { extend: "right" }
                : {}),
          ...(normColor(object.bgcolor) ? { fillColor: normColor(object.bgcolor) } : {}),
          ...(normColor(object.border_color) ? { borderColor: normColor(object.border_color) } : {}),
          borderWidth: Math.max(0, coerceNum(object.border_width) ?? 1),
          borderStyle: style.style,
          ...(text ? { text } : {}),
          ...(textColor ? { textColor } : {}),
          textSize: boxTextSize(object.text_size),
          textAlign: halign === "left" || halign === "right" ? halign : "center",
          textVerticalAlign: valign === "top" || valign === "bottom" ? valign : "middle",
          ...(textFontType(object.text_font_family) ? { textFontType: textFontType(object.text_font_family) } : {}),
          ...formatting,
          wordWrap: wrap.includes("auto"),
        });
      }
    } else if (plot.style === "label") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const xloc = normalizeXLoc(object.xloc);
        const x = xIndex(bars, object.x, xloc);
        const rawY = coerceNum(object.y);
        const labelY = labelYLoc(object.yloc);
        if (!Number.isFinite(x)) continue;
        const bar = bars[x];
        const value = labelY === "abovebar"
          ? bar?.h ?? rawY
          : labelY === "belowbar"
            ? bar?.l ?? rawY
            : rawY ?? bar?.h;
        const style = labelStyle(object.style);
        const text = asString(object.text);
        if (!text || value === undefined) continue;
        const formatting = textFormatting(object.text_formatting);
        const align = (asString(object.textalign) ?? "center").toLowerCase();
        drawings.push({
          kind: "label",
          id: ids.next("label", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          index: x,
          value,
          text,
          ...(normDrawingColor(object.color) ? { color: normDrawingColor(object.color) } : {}),
          ...(normColor(object.textcolor) ? { textColor: normColor(object.textcolor) } : {}),
          style,
          size: labelSize(object.size),
          yloc: labelYLoc(object.yloc),
          textAlign: align === "left" || align === "right" ? align : "center",
          ...(textFontType(object.text_font_family) ? { fontType: textFontType(object.text_font_family) } : {}),
          ...formatting,
          ...(asString(object.tooltip) ? { tooltip: asString(object.tooltip) } : {}),
        });
      }
    } else if (plot.style === "drawing_polyline") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const rawPoints = Array.isArray(object.points) ? object.points as Record<string, unknown>[] : [];
        const points: Array<{ index: number; value: number }> = [];
        const xloc = normalizeXLoc(object.xloc);
        for (const point of rawPoints) {
          const price = coerceNum(point.price);
          const index = xIndex(bars, xloc === "bar_time" ? point.time : point.index, xloc);
          if (price === undefined || !Number.isFinite(index)) continue;
          points.push({ index, value: price });
        }
        if (points.length < 2) continue;
        drawings.push({
          kind: "polyline",
          id: ids.next("polyline", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          points,
          color: normColor(object.line_color),
          fillColor: normColor(object.fill_color),
          fillOpacity: 0.2,
          width: Math.max(1, coerceNum(object.line_width) ?? 1),
          dash: lineStyle(object.line_style).dash,
          ...(lineStyle(object.line_style).arrow ? { arrow: lineStyle(object.line_style).arrow } : {}),
          closed: object.closed === true,
          ...(object.curved === true ? { curved: true } : {}),
        });
      }
    } else if (plot.style === "table") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const rawCells = Array.isArray(object.cells) ? object.cells as unknown[][] : [];
        const tableColumns = Math.max(1, Math.round(coerceNum(object.columns) ?? 1));
        const tableRows = Math.max(1, Math.round(coerceNum(object.rows) ?? 1));
        const mergeOrigins = new Map<string, { colSpan: number; rowSpan: number }>();
        const rawMerges = Array.isArray(object.merges) ? object.merges as Record<string, unknown>[] : [];
        for (const merge of rawMerges) {
          if (!merge || typeof merge !== "object") continue;
          const startColumn = coerceNum(merge.startCol);
          const startRow = coerceNum(merge.startRow);
          const endColumn = coerceNum(merge.endCol);
          const endRow = coerceNum(merge.endRow);
          if (startColumn == null || startRow == null || endColumn == null || endRow == null) continue;
          const column = Math.max(0, Math.min(tableColumns - 1, Math.trunc(startColumn)));
          const row = Math.max(0, Math.min(tableRows - 1, Math.trunc(startRow)));
          const colSpan = Math.max(1, Math.min(tableColumns - column, Math.trunc(endColumn) - column + 1));
          const rowSpan = Math.max(1, Math.min(tableRows - row, Math.trunc(endRow) - row + 1));
          mergeOrigins.set(`${column}:${row}`, { colSpan, rowSpan });
        }
        const cells: StudyTableCell[] = [];
        for (let row = 0; row < rawCells.length; row += 1) {
          const rawRow = rawCells[row];
          if (!Array.isArray(rawRow)) continue;
          for (let column = 0; column < rawRow.length; column += 1) {
            const raw = rawRow[column];
            if (!raw || typeof raw !== "object") continue;
            const cell = raw as Record<string, unknown>;
            const text = asString(cell.text) ?? "";
            const merged = cell._merged === true;
            const merge = mergeOrigins.get(`${column}:${row}`);
            // Covered cells have no geometry of their own; the merge origin owns
            // the span and its text.
            if (merged) continue;
            if (!text && !merge) continue;
            const halign = (asString(cell.text_halign) ?? "center").toLowerCase();
            const valign = (asString(cell.text_valign) ?? "middle").toLowerCase();
            const formatting = textFormatting(cell.text_formatting);
            const cellWidth = coerceNum(cell.width);
            const cellHeight = coerceNum(cell.height);
            cells.push({
              column,
              row,
              text,
              ...(normColor(cell.text_color) ? { textColor: normColor(cell.text_color) } : {}),
              ...(normColor(cell.bgcolor) ? { backgroundColor: normColor(cell.bgcolor) } : {}),
              textAlign: halign === "left" || halign === "right" ? halign : "center",
              verticalAlign: valign === "top" || valign === "bottom" ? valign : "middle",
              ...(cellWidth != null && cellWidth > 0 ? { widthInPercent: cellWidth } : {}),
              ...(cellHeight != null && cellHeight > 0 ? { heightInPercent: cellHeight } : {}),
              ...(merge ? { colSpan: merge.colSpan, rowSpan: merge.rowSpan } : {}),
              ...(textFontType(cell.text_font_family) ? { fontType: textFontType(cell.text_font_family) } : {}),
              ...formatting,
              ...(asString(cell.tooltip) ? { tooltip: asString(cell.tooltip) } : {}),
              ...(cell.text_size !== undefined ? { fontSize: tableTextSize(cell.text_size) } : {}),
            });
          }
        }
        // A merge can have an empty origin cell. It still owns the spanned
        // geometry, so materialize a blank origin when the grid has no object.
        for (const [key, merge] of mergeOrigins) {
          const [column, row] = key.split(":").map(Number);
          if (cells.some((cell) => cell.column === column && cell.row === row)) continue;
          cells.push({
            column: column ?? 0,
            row: row ?? 0,
            text: "",
            textAlign: "center",
            verticalAlign: "middle",
            colSpan: merge.colSpan,
            rowSpan: merge.rowSpan,
          });
        }
        const positionText = (asString(object.position) ?? "top_right").toLowerCase().replace(/^position[._]/, "");
        const position: StudyTablePosition = TABLE_POSITIONS.has(positionText as StudyTablePosition)
          ? positionText as StudyTablePosition
          : "top_right";
        const borderWidth = coerceNum(object.border_width);
        const frameWidth = coerceNum(object.frame_width);
        const table: StudyTableDrawing = {
          kind: "table",
          id: ids.next("table", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          position,
          columns: tableColumns,
          rows: tableRows,
          cells,
          textSize: tableTextSize(object.text_size),
          ...(normColor(object.border_color) ? { borderColor: normColor(object.border_color) } : {}),
          ...(borderWidth != null ? { borderWidth: Math.max(0, borderWidth) } : {}),
          ...(normColor(object.frame_color) ? { frameColor: normColor(object.frame_color) } : {}),
          ...(frameWidth != null ? { frameWidth: Math.max(0, frameWidth) } : {}),
          ...(normColor(object.text_color) ? { textColor: normColor(object.text_color) } : {}),
          ...(normColor(object.bgcolor) ? { backgroundColor: normColor(object.bgcolor) } : {}),
        };
        drawings.push(table);
      }
    } else if (plot.style === "linefill") {
      for (const object of liveObjects(plot)) {
        if (object._deleted === true) continue;
        const raw1 = object.line1 as Record<string, unknown> | undefined;
        const raw2 = object.line2 as Record<string, unknown> | undefined;
        if (!raw1 || !raw2) continue;
        const toLine = (raw: Record<string, unknown>, suffix: string): StudyLineDrawing | null => {
          const xloc = normalizeXLoc(raw.xloc);
          const index1 = xIndex(bars, raw.x1, xloc);
          const index2 = xIndex(bars, raw.x2, xloc);
          const value1 = coerceNum(raw.y1);
          const value2 = coerceNum(raw.y2);
          if (!Number.isFinite(index1) || !Number.isFinite(index2) || value1 === undefined || value2 === undefined) return null;
          const lineColor = normColor(raw.color);
          return {
            kind: "line",
            id: ids.next("linefill-line", plot.title ?? plot.key, `${object.id ?? "fill"}:${suffix}`),
            ...(raw.force_overlay === true ? { overlay: true } : {}),
            index1,
            index2,
            value1,
            value2,
            ...(lineColor ? { color: lineColor } : {}),
            width: Math.max(1, coerceNum(raw.width) ?? 1),
            dash: lineStyle(raw.style).dash,
          };
        };
        const line1 = toLine(raw1, "a");
        const line2 = toLine(raw2, "b");
        if (!line1 || !line2) continue;
        drawings.push({
          kind: "linefill",
          id: ids.next("linefill", plot.title ?? plot.key, object.id),
          ...(object.force_overlay === true ? { overlay: true } : {}),
          line1,
          line2,
          ...(normColor(object.color) ? { fillColor: normColor(object.color) } : {}),
          opacity: 0.2,
        });
      }
    }
  }
  return { drawings, warnings };
}

/** Pure PineTS run -> Atlas study schema/result. */
export function toStudyScene(
  run: PineRun,
  prepared: PreparedScript,
  bars: readonly Bar[],
): { schema: StudySchema; result: PineSceneResult; warnings: string[] } {
  const ids = new IdentityMap();
  const warnings: string[] = [];
  const plots: Record<string, PineSceneSeries> = {};
  const schemas: StudyPlotSchema[] = [];
  const levels: StudyLevel[] = [];
  const markers: StudyMarker[] = [];
  const keyToId = new Map<string, string>();
  const overlayPlots = new Set<string>();
  const hlineValues = new Map<string, number>();
  const bands: StudyBand[] = [];
  const fillPlots: PinePlot[] = [];

  for (const plot of run.plots) {
    const style = plot.style ?? "line";
    const title = plot.title ?? plot.key;
    if (style === "fill") {
      if (displayIncludesPane(plot.options.display)) fillPlots.push(plot);
      continue;
    }
    if (style === "hline") {
      const level = mapHline(plot);
      if (level) {
        levels.push(level);
        hlineValues.set(plot.key, level.value);
      }
      continue;
    }
    if (style === "background" || style === "barcolor") {
      if (!displayIncludesPane(plot.options.display)) continue;
      const id = ids.next(style, title);
      keyToId.set(plot.key, id);
      const mapped = mapBackground(plot, bars, id, style === "background" ? "bgcolor" : "barcolor");
      schemas.push(mapped.schema);
      plots[id] = mapped.result;
      continue;
    }
    if (style === "shape" || style === "char") {
      // Keep hidden markers in the schema; the renderer and the neutral output
      // both honor display targets. Dropping them here loses data-window and
      // legend-only outputs.
      const isArrow = style === "shape"
        && !("shape" in plot.options)
        && plot.data.some((point) => point.options && "height" in point.options);
      if (isArrow) {
        const byTime = new Map(bars.map((bar, index) => [bar.t, index]));
        for (const point of plot.data) {
          const index = byTime.get(point.time);
          if (index == null) continue;
          const value = point.value;
          if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
          const positive = value > 0;
          const color = normColor(point.options?.colorup) ?? normColor(plot.options.colorup) ?? normColor(point.options?.color) ?? (positive ? "#089981" : "#f23645");
          markers.push({
            index,
            ...(asString(point.options?.text) || asString(plot.options.text)
              ? { label: asString(point.options?.text) ?? asString(plot.options.text) }
              : {}),
            ...(color ? { color } : {}),
            shape: positive ? "arrow_up" : "arrow_down",
            location: "above_bar",
            size: arrowPixelSize(value, arrowScaleOf(plot)),
          });
        }
        continue;
      }
      const id = ids.next("marker", title);
      keyToId.set(plot.key, id);
      const mapped = mapMarkers(plot, bars, id, style === "char" ? "char" : "shape");
      schemas.push(mapped.schema);
      plots[id] = mapped.result;
      continue;
    }
    if (style === "bar" || style === "candle") {
      const id = ids.next(style, title);
      keyToId.set(plot.key, id);
      const mapped = mapCandle(plot, bars, id, style === "bar" ? "ohlc" : "candle");
      schemas.push(mapped.schema);
      plots[id] = mapped.result;
      continue;
    }
    if (style === "drawing_line" || style === "drawing_box" || style === "label" || style === "drawing_polyline" || style === "table" || style === "linefill") {
      continue;
    }
    if (!SERIES_STYLES.has(style)) {
      warnings.push(`PineTS output "${plot.key}" uses unsupported style "${style}".`);
      continue;
    }
    const id = ids.next("plot", title);
    keyToId.set(plot.key, id);
    if (plot.options.force_overlay === true) overlayPlots.add(plot.key);
    const type = STYLE_TO_TYPE[style] ?? "line";
    const mapped = mapSeries(plot, bars, id, type);
    schemas.push(mapped.schema);
    plots[id] = mapped.result;
    if (plot.options.trackprice === true) {
      let value: number | undefined;
      for (let index = mapped.result.values.length - 1; index >= 0; index -= 1) {
        const candidate = mapped.result.values[index];
        if (candidate != null && Number.isFinite(candidate)) { value = candidate; break; }
      }
      if (value !== undefined) {
        levels.push({
          value,
          label: title,
          ...(normColor(plot.options.color) ? { color: normColor(plot.options.color) } : {}),
          dashed: true,
          ...(asNumber(plot.options.linewidth) ? { width: asNumber(plot.options.linewidth) } : {}),
        });
      }
    }
  }

  const fills: StudyFillSchema[] = [];
  for (const fill of fillPlots) {
    const from = fill.plot1 ? keyToId.get(fill.plot1) : undefined;
    const to = fill.plot2 ? keyToId.get(fill.plot2) : undefined;
    const style = mapFillStyle(fill, bars);
    const color = style.color;
    if (from && to) {
      const overlay = fill.plot1 != null && fill.plot2 != null
        && overlayPlots.has(fill.plot1) && overlayPlots.has(fill.plot2);
      fills.push({ from, to, ...style, opacity: 0.2, ...(overlay ? { overlay: true } : {}) });
      continue;
    }
    const upper = fill.plot1 ? hlineValues.get(fill.plot1) : undefined;
    const lower = fill.plot2 ? hlineValues.get(fill.plot2) : undefined;
    if (upper !== undefined && lower !== undefined) {
      bands.push({
        upper: Math.max(upper, lower),
        lower: Math.min(upper, lower),
        fillColor: color,
        opacity: 0.2,
      });
      continue;
    }
    warnings.push(`fill "${fill.title ?? fill.key}" references a plot that cannot be filled.`);
  }

  const drawings = mapDrawings(run, bars, ids);
  warnings.push(...drawings.warnings);

  const title = run.meta.title || prepared.study.name;
  const schema: StudySchema = {
    ...prepared.study,
    id: prepared.study.id,
    name: title,
    shortName: run.meta.shorttitle ?? prepared.study.shortName ?? title,
    pane: run.meta.overlay ? "main" : "separate",
    scale: prepared.study.scale ?? "price",
    inputs: prepared.study.inputs,
    plots: schemas,
    ...(fills.length ? { fills } : {}),
    warmup: 0,
  };
  const result: PineSceneResult = {
    plots,
    ...(levels.length ? { levels } : {}),
    ...(bands.length ? { bands } : {}),
    ...(markers.length ? { markers } : {}),
    ...(fills.length ? { fills } : {}),
    ...(drawings.drawings.length ? { drawings: drawings.drawings } : {}),
  };
  return { schema, result, warnings };
}
