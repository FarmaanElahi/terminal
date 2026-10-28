import type {
  DrawingCategory,
  DrawingLineStyle,
  DrawingStyle,
  DrawingToolDefinition,
  DrawingType,
} from "./types.js";
import { defaultExtensionLevels, defaultFibLevels } from "./fibPresets.js";

export const CURSOR_TOOL = "cursor";

export const DRAWING_TOOLS: readonly DrawingToolDefinition[] = [
  // Lines
  { type: "trendline", category: "lines", label: "Trend Line", anchors: 2 },
  { type: "ray", category: "lines", label: "Ray", anchors: 2 },
  { type: "info-line", category: "lines", label: "Info Line", anchors: 2 },
  { type: "extended-line", category: "lines", label: "Extended Line", anchors: 2 },
  { type: "trend-angle", category: "lines", label: "Trend Angle", anchors: 2 },
  { type: "horizontal-line", category: "lines", label: "Horizontal Line", anchors: 1 },
  { type: "horizontal-ray", category: "lines", label: "Horizontal Ray", anchors: 1 },
  { type: "vertical-line", category: "lines", label: "Vertical Line", anchors: 1 },
  { type: "crossline", category: "lines", label: "Crossline", anchors: 1 },

  // Channels
  { type: "parallel-channel", category: "channels", label: "Parallel Channel", anchors: 3 },
  { type: "regression-channel", category: "channels", label: "Regression Channel", anchors: 2 },
  { type: "flat-top-bottom", category: "channels", label: "Flat Top/Bottom", anchors: 3 },
  { type: "disjoint-channel", category: "channels", label: "Disjoint Channel", anchors: 4 },

  // Cycles

  // Brushes
  { type: "brush", category: "brushes", label: "Brush", anchors: 2, variable: true, lineCap: "round", lineJoin: "round" },
  { type: "highlighter", category: "brushes", label: "Highlighter", anchors: 2, variable: true, lineCap: "round", lineJoin: "round", alpha: 0.35 },

  // Arrows
  { type: "arrow", category: "arrows", label: "Arrow", anchors: 2 },
  { type: "arrow-mark-up", category: "arrows", label: "Arrow Mark Up", anchors: 1 },
  { type: "arrow-mark-down", category: "arrows", label: "Arrow Mark Down", anchors: 1 },

  // Shapes
  { type: "rectangle", category: "shapes", label: "Rectangle", anchors: 2 },
  { type: "rotated-rectangle", category: "shapes", label: "Rotated Rectangle", anchors: 3 },
  { type: "path", category: "shapes", label: "Path", anchors: 2, variable: true, continuous: true },
  { type: "polyline", category: "shapes", label: "Polyline", anchors: 2, variable: true, continuous: true },
  { type: "circle", category: "shapes", label: "Circle", anchors: 2 },
  { type: "ellipse", category: "shapes", label: "Ellipse", anchors: 2 },
  { type: "triangle", category: "shapes", label: "Triangle", anchors: 3 },
  { type: "arc", category: "shapes", label: "Arc", anchors: 3 },
  { type: "curve", category: "shapes", label: "Curve", anchors: 3 },

  // Measurements and forecasts
  { type: "date-price-range", category: "measurements", label: "Date & Price Range", anchors: 2, defaultProps: { showPrice: true, showDate: true } },
  { type: "fib-retracement", category: "forecasts", label: "Fib Retracement", anchors: 2, defaultProps: { levels: defaultFibLevels(), reverse: false, background: true, showRatios: true, showPrices: true, labelSide: "left" } },
  { type: "fib-extension", category: "forecasts", label: "Fib Extension", anchors: 2, defaultProps: { levels: defaultExtensionLevels(false), showRatios: true, showPrices: true, labelSide: "left" } },
  { type: "fib-extension-trend", category: "forecasts", label: "Trend-Based Fib Extension", anchors: 3, defaultProps: { levels: defaultExtensionLevels(true), showRatios: true, showPrices: true, labelSide: "left" } },

  // Text and notes
  { type: "text", category: "annotations", label: "Text", anchors: 1, requiresText: true, inlineText: true, resizable: false },
  { type: "note", category: "annotations", label: "Note", anchors: 1, requiresText: true, resizable: false },
  { type: "price-note", category: "annotations", label: "Price Note", anchors: 2, resizable: false, handleMode: "first", bodyMove: "last" },
  { type: "callout", category: "annotations", label: "Callout", anchors: 2, requiresText: true, inlineText: true, handleMode: "first", bodyMove: "last" },
  { type: "comment", category: "annotations", label: "Comment", anchors: 2, requiresText: true, handleMode: "first", bodyMove: "last" },
  { type: "price-level", category: "annotations", label: "Price Label", anchors: 1, resizable: false },
  { type: "signpost", category: "annotations", label: "Signpost", anchors: 2, requiresText: true, handleMode: "first", bodyMove: "last" },
  { type: "flag-mark", category: "annotations", label: "Flag", anchors: 1, resizable: false },
  { type: "iconstamp", category: "annotations", label: "Icon", anchors: 1, resizable: false },
];

const BY_TYPE = new Map(DRAWING_TOOLS.map((tool) => [tool.type, tool]));

export function drawingTool(type: DrawingType): DrawingToolDefinition {
  const tool = BY_TYPE.get(type);
  if (!tool) throw new Error(`Unknown drawing type "${type}"`);
  return tool;
}

export function isDrawingType(value: unknown): value is DrawingType {
  return typeof value === "string" && BY_TYPE.has(value as DrawingType);
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
  color: "#2962ff",
  width: 2,
  lineStyle: "solid",
  fillColor: "#2962ff",
  fillOpacity: 0.2,
  textColor: "#2962ff",
  textSize: 12,
};

export function drawingDefaultStyle(category: DrawingCategory): DrawingStyle {
  if (category === "channels") {
    return {
      ...DEFAULT_DRAWING_STYLE,
      fillColor: "#2962ff",
      fillOpacity: 0.18,
    };
  }
  if (category === "brushes") {
    return {
      ...DEFAULT_DRAWING_STYLE,
      width: 12,
      fillColor: undefined,
      fillOpacity: 0,
    };
  }
  if (category === "annotations") {
    return {
      ...DEFAULT_DRAWING_STYLE,
      textColor: undefined,
    };
  }
  if (category === "measurements") {
    return {
      ...DEFAULT_DRAWING_STYLE,
      width: 1,
      fillColor: "#089981",
      fillOpacity: 0.12,
    };
  }
  if (category === "forecasts") {
    return {
      ...DEFAULT_DRAWING_STYLE,
      width: 1,
      fillColor: undefined,
      fillOpacity: 0,
    };
  }
  return { ...DEFAULT_DRAWING_STYLE };
}
