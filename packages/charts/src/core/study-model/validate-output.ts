import type { StudyOutput } from "./types.js";
import {
  buildBarGeometry,
  checkLimit,
  IdRegistry,
  isRecord,
  mergeLimits,
  readArray,
  readBoolean,
  readEnum,
  readInteger,
  readNumber,
  readRecord,
  readString,
  scanForbiddenValue,
  cloneForValidation,
  validateLimitConfig,
  ValidationContext,
  validateBarIndex,
  validateTime,
  type BarGeometry,
  type StudyValidationResult,
  type ValidateOutputOptions,
} from "./validation.js";

export const SUPPORTED_STUDY_OUTPUT_CONTRACT = "atlas.study-output/1";

const PANE_INTENTS = ["study", "price"] as const;
const SCALE_CONTRIBUTIONS = ["auto", "none", "price"] as const;
const DISPLAY_KEYS = ["pane", "priceScale", "legend", "dataWindow"] as const;
const VALUE_RENDERS = [
  "line",
  "step",
  "area",
  "histogram",
  "columns",
  "circles",
  "cross",
  "lineBreaks",
  "stepBreaks",
  "stepDiamonds",
  "areaBreaks",
] as const;
const MARKER_POSITIONS = [
  "aboveBar",
  "belowBar",
  "inBar",
  "absolute",
  "top",
  "bottom",
] as const;
const MARKER_SHAPES = [
  "arrowUp",
  "arrowDown",
  "triangleUp",
  "triangleDown",
  "circle",
  "square",
  "diamond",
  "cross",
  "xcross",
  "flag",
  "labelUp",
  "labelDown",
  "none",
] as const;
const MARKER_SIZES = ["tiny", "small", "normal", "large", "huge"] as const;
const LINE_STYLES = ["solid", "dashed", "dotted"] as const;
const LABEL_STYLES = [
  "label_up",
  "label_down",
  "label_left",
  "label_right",
  "label_center",
  "label_lower_left",
  "label_lower_right",
  "label_upper_left",
  "label_upper_right",
  "circle",
  "square",
  "diamond",
  "flag",
  "arrowup",
  "arrowdown",
  "triangleup",
  "triangledown",
  "cross",
  "xcross",
  "text_outline",
  "none",
] as const;
const LABEL_YLOCS = ["price", "abovebar", "belowbar", "top", "bottom"] as const;
const TEXT_SIZES = ["auto", "tiny", "small", "normal", "large", "huge"] as const;
const TABLE_POSITIONS = [
  "top_left",
  "top_center",
  "top_right",
  "middle_left",
  "middle_center",
  "middle_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
] as const;

export function validateOutput(
  input: unknown,
  options: ValidateOutputOptions = {},
): StudyValidationResult<StudyOutput> {
  const context = new ValidationContext();
  const output = readRecord(input, "output", context, "study");

  if (output === null) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  let limits = mergeLimits(undefined);
  try {
    validateLimitConfig(options.limits, context);
    limits = mergeLimits(options.limits);
    scanForbiddenValue(output, "output", context, { topLevel: true });
    validateOutputRecord(output, context, limits, options.barTimes);
  } catch {
    context.error("study", "non-serializable", "Output could not be inspected", "output");
  }

  if (!context.ok) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  const value = cloneForValidation<StudyOutput>(output, context, "output");
  if (value === null) {
    return { ok: false, value: null, diagnostics: context.diagnostics };
  }

  return {
    ok: true,
    value,
    diagnostics: context.diagnostics,
  };
}

function validateOutputRecord(
  output: Record<string, unknown>,
  context: ValidationContext,
  limits: ReturnType<typeof mergeLimits>,
  barTimes?: readonly number[],
): void {
  const contractVersion = readString(output, "contractVersion", "output.contractVersion", context, "study");
  if (contractVersion !== null && contractVersion !== SUPPORTED_STUDY_OUTPUT_CONTRACT) {
    context.error(
      "study",
      "unsupported-contract",
      `Unsupported study output contract '${contractVersion}'`,
      "output.contractVersion",
    );
  }

  readString(output, "instanceId", "output.instanceId", context, "study");

  const revision = readRecord(output.revision, "output.revision", context, "study");
  if (revision !== null) {
    readString(revision, "runId", "output.revision.runId", context, "study");
    const sequence = readInteger(revision, "sequence", "output.revision.sequence", context, "study");
    if (sequence !== null && sequence < 0) {
      context.error("study", "invalid-range", "revision.sequence must be >= 0", "output.revision");
    }
    readString(revision, "dataRevision", "output.revision.dataRevision", context, "study");
  }

  const meta = readRecord(output.meta, "output.meta", context, "study");
  if (meta !== null) {
    validateMeta(meta, context);
  }

  const barSpaceRecord = readRecord(output.barSpace, "output.barSpace", context, "study");
  const geometry =
    barSpaceRecord === null
      ? null
      : buildBarGeometry(barSpaceRecord, "output.barSpace", context, barTimes);
  if (barSpaceRecord !== null) {
    readEnum(barSpaceRecord, "completeness", ["complete", "partial"] as const, "output.barSpace", context, "study");
  }

  const series = readArray(output.series, "output.series", context, "study");
  const markers = readArray(output.markers, "output.markers", context, "study");
  const overlays = readArray(output.overlays, "output.overlays", context, "study");
  const drawings = readArray(output.drawings, "output.drawings", context, "study");
  const barColors = readArray(output.barColors, "output.barColors", context, "study");
  const trades = readArray(output.trades, "output.trades", context, "study");
  const profiles = readArray(output.profiles, "output.profiles", context, "study");

  const ids = new IdRegistry();

  const seriesPanes = new Map<string, "study" | "price">();
  let valueSeriesCount = 0;
  let candleSeriesCount = 0;

  if (series !== null) {
    series.forEach((entry, index) => {
      const record = readRecord(entry, `output.series[${index}]`, context, "series");
      if (record === null) {
        return;
      }
      const family = readEnum(record, "family", ["value", "candle"] as const, `output.series[${index}]`, context, "series");
      if (family === "value") {
        valueSeriesCount += 1;
      } else if (family === "candle") {
        candleSeriesCount += 1;
      }

      const rawId = typeof record.id === "string" && record.id.length > 0 ? record.id : null;
      const rawPane =
        record.pane === "study" || record.pane === "price" ? record.pane : null;
      if (rawId !== null && rawPane !== null) {
        seriesPanes.set(rawId, rawPane);
      }

      if (family === "value") {
        validateValueSeries(record, index, context, geometry, ids);
      } else if (family === "candle") {
        validateCandleSeries(record, index, context, geometry, ids);
      }
    });
  }

  checkLimit(context, "output.series", "Value series", valueSeriesCount, limits.maxValueSeries);
  checkLimit(context, "output.series", "Candle series", candleSeriesCount, limits.maxCandleSeries);

  let markerPointCount = 0;
  if (markers !== null) {
    markers.forEach((entry, index) => {
      const record = readRecord(entry, `output.markers[${index}]`, context, "marker");
      if (record === null) {
        return;
      }
      markerPointCount += validateMarkerOutput(record, index, context, geometry, ids);
    });
    checkLimit(context, "output.markers", "Marker outputs", markers.length, limits.maxMarkerOutputs);
    checkLimit(context, "output.markers", "Marker points", markerPointCount, limits.maxMarkerPoints);
  }

  const priceLinePanes = new Map<string, "study" | "price">();
  if (overlays !== null) {
    overlays.forEach((entry, index) => {
      if (!isRecord(entry)) {
        return;
      }
      if (entry.family !== "priceLine") {
        return;
      }
      const id = typeof entry.id === "string" ? entry.id : null;
      const pane = entry.pane === "study" || entry.pane === "price" ? entry.pane : null;
      if (id !== null && pane !== null) {
        priceLinePanes.set(id, pane);
      }
    });

    let fillCount = 0;
    let bandCount = 0;
    let priceLineCount = 0;
    let backgroundRunCount = 0;

    overlays.forEach((entry, index) => {
      const record = readRecord(entry, `output.overlays[${index}]`, context, "overlay");
      if (record === null) {
        return;
      }
      const family = readEnum(
        record,
        "family",
        ["fill", "background", "priceLine", "band"] as const,
        `output.overlays[${index}]`,
        context,
        "overlay",
      );
      if (family === null) {
        return;
      }

      if (family === "fill") {
        fillCount += 1;
        validateFill(record, index, context, geometry, ids, seriesPanes, priceLinePanes);
      } else if (family === "background") {
        const runs = validateBackground(record, index, context, geometry, ids);
        backgroundRunCount += runs;
      } else if (family === "priceLine") {
        priceLineCount += 1;
        validatePriceLine(record, index, context, ids);
      } else if (family === "band") {
        bandCount += 1;
        validateBand(record, index, context, ids, seriesPanes);
      }
    });

    checkLimit(context, "output.overlays", "Fills", fillCount, limits.maxFills);
    checkLimit(context, "output.overlays", "Bands", bandCount, limits.maxBands);
    checkLimit(context, "output.overlays", "Price lines", priceLineCount, limits.maxPriceLines);
    checkLimit(context, "output.overlays", "Background runs", backgroundRunCount, limits.maxBackgroundRuns);
  }

  if (drawings !== null) {
    let tableCellCount = 0;
    let lineCount = 0;
    let boxCount = 0;
    let labelCount = 0;
    let linefillCount = 0;
    let polylineCount = 0;
    let tableCount = 0;

    drawings.forEach((entry, index) => {
      const record = readRecord(entry, `output.drawings[${index}]`, context, "drawing");
      if (record === null) {
        return;
      }
      if (record.family === "line") {
        lineCount += 1;
      } else if (record.family === "box") {
        boxCount += 1;
      } else if (record.family === "label") {
        labelCount += 1;
      } else if (record.family === "linefill") {
        linefillCount += 1;
      } else if (record.family === "polyline") {
        polylineCount += 1;
      } else if (record.family === "table") {
        tableCount += 1;
      }
      tableCellCount += validateDrawing(record, index, context, geometry, ids);
    });

    checkLimit(context, "output.drawings", "Drawings", drawings.length, limits.maxDrawings);
    checkLimit(context, "output.drawings", "Lines", lineCount, limits.maxLines);
    checkLimit(context, "output.drawings", "Boxes", boxCount, limits.maxBoxes);
    checkLimit(context, "output.drawings", "Labels", labelCount, limits.maxLabels);
    checkLimit(context, "output.drawings", "Linefills", linefillCount, limits.maxLinefills);
    checkLimit(context, "output.drawings", "Polylines", polylineCount, limits.maxPolylines);
    checkLimit(context, "output.drawings", "Tables", tableCount, limits.maxTables);
    checkLimit(context, "output.drawings", "Table cells", tableCellCount, limits.maxTableCells);
  }

  if (barColors !== null) {
    barColors.forEach((entry, index) => {
      const record = readRecord(entry, `output.barColors[${index}]`, context, "overlay");
      if (record === null) {
        return;
      }
      validateBarColor(record, index, context, geometry, ids);
    });
  }

  if (trades !== null) {
    trades.forEach((entry, index) => {
      const record = readRecord(entry, `output.trades[${index}]`, context, "trade");
      if (record === null) {
        return;
      }
      validateTrade(record, index, context, geometry, ids);
    });
    checkLimit(context, "output.trades", "Trades", trades.length, limits.maxTrades);
  }

  if (profiles !== null) {
    profiles.forEach((entry, index) => {
      const record = readRecord(entry, `output.profiles[${index}]`, context, "profile");
      if (record === null) {
        return;
      }
      validateProfile(record, index, context, ids);
    });
    checkLimit(context, "output.profiles", "Profiles", profiles.length, limits.maxProfiles);
  }

  if (context.ok) {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(output)).byteLength;
      checkLimit(context, "output", "Output payload bytes", bytes, limits.maxOutputBytes);
    } catch {
      context.error("study", "non-serializable", "Output could not be serialized", "output");
    }
  }
}

function validateMeta(meta: Record<string, unknown>, context: ValidationContext): void {
  readString(meta, "title", "output.meta.title", context, "study");
  readBoolean(meta, "overlay", "output.meta.overlay", context, "study");
  optionalString(meta, "shortTitle", "output.meta", context, "study");
  optionalString(meta, "displayTitle", "output.meta", context, "study");
  optionalNumber(meta, "precision", "output.meta", context, "study");
  optionalString(meta, "format", "output.meta", context, "study");
  optionalBoolean(meta, "legend", "output.meta", context, "study");

  const paneAxis = meta.paneAxis;
  if (paneAxis === undefined) {
    return;
  }

  if (paneAxis === "none") {
    return;
  }

  if (!isRecord(paneAxis)) {
    context.error("study", "invalid-field", "meta.paneAxis must be 'none' or an object", "output.meta.paneAxis");
    return;
  }

  const bands = readArray(paneAxis.bands, "output.meta.paneAxis.bands", context, "study");
  if (bands !== null) {
    bands.forEach((entry, index) => {
      const band = readRecord(entry, `output.meta.paneAxis.bands[${index}]`, context, "study");
      if (band === null) {
        return;
      }
      const frac = readNumber(band, "frac", `output.meta.paneAxis.bands[${index}]`, context, "study");
      readString(band, "label", `output.meta.paneAxis.bands[${index}]`, context, "study");
      if (frac !== null && (frac < 0 || frac > 1)) {
        context.error("study", "invalid-range", "paneAxis band frac must be within 0..1", "output.meta.paneAxis.bands");
      }
    });
  }
}

function validateValueSeries(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): void {
  const path = `output.series[${index}]`;
  for (const key of ["open", "high", "low", "close"] as const) {
    if (record[key] !== undefined) {
      context.error(
        "series",
        "legacy-field",
        `Value series must not carry per-plot '${key}'`,
        `${path}.${key}`,
      );
    }
  }
  validateElementBase(record, path, context, ids);
  readEnum(record, "render", VALUE_RENDERS, path, context, "series");

  const style = readRecord(record.style, `${path}.style`, context, "series");
  if (style !== null) {
    readString(style, "color", `${path}.style`, context, "series");
    const width = readNumber(style, "width", `${path}.style`, context, "series");
    if (width !== null && width < 0) {
      context.error("series", "invalid-range", "Value series width must be >= 0", `${path}.style.width`);
    }
    readEnum(style, "lineStyle", LINE_STYLES, `${path}.style`, context, "series");
    const opacity = optionalNumber(style, "opacity", `${path}.style`, context, "series");
    const fillOpacity = optionalNumber(style, "fillOpacity", `${path}.style`, context, "series");
    checkUnitInterval(opacity, `${path}.style.opacity`, context, "series");
    checkUnitInterval(fillOpacity, `${path}.style.fillOpacity`, context, "series");
    const pointSize = optionalNumber(style, "pointSize", `${path}.style`, context, "series");
    if (pointSize !== null && pointSize < 0) {
      context.error("series", "invalid-range", "Point size must be >= 0", `${path}.style.pointSize`);
    }
    optionalString(style, "fillColor", `${path}.style`, context, "series");
    optionalEnum(style, "pointShape", ["circle", "cross", "diamond"] as const, `${path}.style`, context, "series");
    optionalBoolean(style, "slotWidth", `${path}.style`, context, "series");
    optionalNumber(style, "slotGap", `${path}.style`, context, "series");
    optionalBoolean(style, "colorByDirection", `${path}.style`, context, "series");
  }

  optionalNumber(record, "baseline", path, context, "series");

  const points = readArray(record.points, `${path}.points`, context, "series");
  if (points === null) {
    return;
  }

  let previousTime: number | null = null;
  points.forEach((entry, pointIndex) => {
    const point = readRecord(entry, `${path}.points[${pointIndex}]`, context, "series");
    if (point === null) {
      return;
    }

    const time = readNumber(point, "time", `${path}.points[${pointIndex}]`, context, "series");
    validateTime(time, geometry, `${path}.points[${pointIndex}].time`, context, "series", undefined, false, true);
    if (time !== null) {
      if (previousTime !== null && time <= previousTime) {
        context.error(
          "series",
          "duplicate-time",
          "Value series times must be strictly ascending and unique",
          `${path}.points[${pointIndex}].time`,
        );
      }
      previousTime = time;
    }

    const value = point.value;
    if (value === undefined) {
      context.error("series", "missing-field", "Missing value point value", `${path}.points[${pointIndex}]`);
    } else if (value !== null && (typeof value !== "number" || !Number.isFinite(value))) {
      context.error("series", "non-finite", "Value point must be finite or null", `${path}.points[${pointIndex}].value`);
    }

    optionalString(point, "color", `${path}.points[${pointIndex}]`, context, "series");
    optionalBoolean(point, "paint", `${path}.points[${pointIndex}]`, context, "series");

    const dash = point.dash;
    if (dash !== undefined) {
      const dashValues = readArray(dash, `${path}.points[${pointIndex}].dash`, context, "series");
      if (dashValues !== null) {
        dashValues.forEach((dashValue, dashIndex) => {
          if (typeof dashValue !== "number" || !Number.isFinite(dashValue)) {
            context.error(
              "series",
              "non-finite",
              "Dash values must be finite numbers",
              `${path}.points[${pointIndex}].dash[${dashIndex}]`,
            );
          }
        });
      }
    }
  });
}

function validateCandleSeries(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): void {
  const path = `output.series[${index}]`;
  for (const key of ["open", "high", "low", "close"] as const) {
    if (record[key] !== undefined) {
      context.error(
        "series",
        "legacy-field",
        `Candle series must not carry a top-level '${key}' array`,
        `${path}.${key}`,
      );
    }
  }
  validateElementBase(record, path, context, ids);
  readEnum(record, "render", ["candle", "ohlcBar"] as const, path, context, "series");

  const style = readRecord(record.style, `${path}.style`, context, "series");
  if (style !== null) {
    readString(style, "up", `${path}.style`, context, "series");
    readString(style, "down", `${path}.style`, context, "series");
    optionalString(style, "wickUp", `${path}.style`, context, "series");
    optionalString(style, "wickDown", `${path}.style`, context, "series");
    optionalString(style, "borderUp", `${path}.style`, context, "series");
    optionalString(style, "borderDown", `${path}.style`, context, "series");
  }

  const points = readArray(record.points, `${path}.points`, context, "series");
  if (points === null) {
    return;
  }

  let previousTime: number | null = null;
  points.forEach((entry, pointIndex) => {
    const point = readRecord(entry, `${path}.points[${pointIndex}]`, context, "series");
    if (point === null) {
      return;
    }
    const pointPath = `${path}.points[${pointIndex}]`;
    const time = readNumber(point, "time", pointPath, context, "series");
    validateTime(time, geometry, `${pointPath}.time`, context, "series", undefined, false, true);
    if (time !== null) {
      if (previousTime !== null && time <= previousTime) {
        context.error("series", "duplicate-time", "Candle times must be strictly ascending and unique", `${pointPath}.time`);
      }
      previousTime = time;
    }

    const open = readNumber(point, "open", pointPath, context, "series");
    const high = readNumber(point, "high", pointPath, context, "series");
    const low = readNumber(point, "low", pointPath, context, "series");
    const close = readNumber(point, "close", pointPath, context, "series");

    if (open !== null && high !== null && low !== null && close !== null) {
      if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
        context.error("series", "invalid-candle", "Candle OHLC ordering is invalid", pointPath);
      }
    }

    optionalString(point, "color", pointPath, context, "series");
    optionalString(point, "wickColor", pointPath, context, "series");
    optionalString(point, "borderColor", pointPath, context, "series");
  });
}

function validateElementBase(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  ids: IdRegistry,
): void {
  const id = readString(record, "id", path, context, "series");
  ids.register(id, `${path}.id`, context, "series");
  readString(record, "title", path, context, "series");
  optionalString(record, "key", path, context, "series");
  readEnum(record, "pane", PANE_INTENTS, path, context, "series");
  readEnum(record, "scale", SCALE_CONTRIBUTIONS, path, context, "series");
  optionalString(record, "displayTitle", path, context, "series");
  optionalString(record, "format", path, context, "series");
  optionalNumber(record, "precision", path, context, "series");
  optionalString(record, "unit", path, context, "series");
  optionalBoolean(record, "legend", path, context, "series");
  optionalString(record, "legendLabel", path, context, "series");
  validateDisplay(record.display, `${path}.display`, context, "series");
  optionalNumber(record, "zOrder", path, context, "series");
}

function validateDisplay(
  value: unknown,
  path: string,
  context: ValidationContext,
  scope: "series" | "marker",
): void {
  if (value === undefined) {
    return;
  }
  const display = readRecord(value, path, context, scope);
  if (display === null) {
    return;
  }
  for (const key of DISPLAY_KEYS) {
    optionalBoolean(display, key, path, context, scope);
  }
}

function validateMarkerOutput(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): number {
  const path = `output.markers[${index}]`;
  readEnum(record, "family", ["marker"] as const, path, context, "marker");
  const id = readString(record, "id", path, context, "marker");
  ids.register(id, `${path}.id`, context, "marker");
  readString(record, "title", path, context, "marker");
  optionalString(record, "key", path, context, "marker");
  readEnum(record, "pane", PANE_INTENTS, path, context, "marker");
  readEnum(record, "scale", SCALE_CONTRIBUTIONS, path, context, "marker");
  validateDisplay(record.display, `${path}.display`, context, "marker");
  optionalString(record, "displayTitle", path, context, "marker");
  optionalString(record, "format", path, context, "marker");
  optionalNumber(record, "precision", path, context, "marker");
  optionalString(record, "unit", path, context, "marker");
  optionalBoolean(record, "legend", path, context, "marker");
  optionalString(record, "legendLabel", path, context, "marker");
  optionalNumber(record, "zOrder", path, context, "marker");

  const style = readRecord(record.style, `${path}.style`, context, "marker");
  if (style !== null) {
    readEnum(style, "shape", MARKER_SHAPES, `${path}.style`, context, "marker");
    readString(style, "color", `${path}.style`, context, "marker");
    optionalEnum(style, "size", MARKER_SIZES, `${path}.style`, context, "marker");
    optionalString(style, "textColor", `${path}.style`, context, "marker");
    optionalString(style, "backgroundColor", `${path}.style`, context, "marker");
  }

  const points = readArray(record.points, `${path}.points`, context, "marker");
  if (points === null) {
    return 0;
  }

  points.forEach((entry, pointIndex) => {
    const point = readRecord(entry, `${path}.points[${pointIndex}]`, context, "marker");
    if (point === null) {
      return;
    }
    const pointPath = `${path}.points[${pointIndex}]`;
    const time = readNumber(point, "time", pointPath, context, "marker");
    validateTime(time, geometry, `${pointPath}.time`, context, "marker", undefined, false, true);

    const position = readEnum(point, "position", MARKER_POSITIONS, pointPath, context, "marker");
    if (position === "absolute") {
      readNumber(point, "price", pointPath, context, "marker");
    } else {
      optionalNumber(point, "price", pointPath, context, "marker");
    }

    optionalEnum(point, "shape", MARKER_SHAPES, pointPath, context, "marker");
    optionalString(point, "color", pointPath, context, "marker");
    optionalString(point, "text", pointPath, context, "marker");
    optionalEnum(point, "size", MARKER_SIZES, pointPath, context, "marker");
    optionalNumber(point, "pixelHeight", pointPath, context, "marker");
    optionalBoolean(point, "paint", pointPath, context, "marker");
  });

  return points.length;
}

function validateOverlayBase(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  ids: IdRegistry,
): void {
  const id = readString(record, "id", path, context, "overlay");
  ids.register(id, `${path}.id`, context, "overlay");
  readEnum(record, "pane", PANE_INTENTS, path, context, "overlay");
  optionalString(record, "title", path, context, "overlay");
  optionalString(record, "key", path, context, "overlay");
  optionalNumber(record, "zOrder", path, context, "overlay");
}

function validateFill(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
  seriesPanes: Map<string, "study" | "price">,
  priceLinePanes: Map<string, "study" | "price">,
): void {
  const path = `output.overlays[${index}]`;
  validateOverlayBase(record, path, context, ids);
  const fillPane = record.pane === "study" || record.pane === "price" ? record.pane : null;

  const from = validateFillAnchor(record.from, `${path}.from`, context, seriesPanes, priceLinePanes);
  const to = validateFillAnchor(record.to, `${path}.to`, context, seriesPanes, priceLinePanes);

  if (fillPane !== null) {
    for (const [side, pane] of [["from", from], ["to", to]] as const) {
      if (pane !== null && pane !== fillPane) {
        context.error(
          "overlay",
          "cross-pane-fill",
          "Both fill anchors must resolve to the fill pane",
          `${path}.${side}`,
        );
      }
    }
  }

  optionalString(record, "color", path, context, "overlay");
  const opacity = optionalNumber(record, "opacity", path, context, "overlay");
  checkUnitInterval(opacity, `${path}.opacity`, context, "overlay");

  if (record.points === undefined) {
    return;
  }

  const points = readArray(record.points, `${path}.points`, context, "overlay");
  if (points === null) {
    return;
  }

  let previousTime: number | null = null;
  points.forEach((entry, pointIndex) => {
    const point = readRecord(entry, `${path}.points[${pointIndex}]`, context, "overlay");
    if (point === null) {
      return;
    }
    const pointPath = `${path}.points[${pointIndex}]`;
    const time = readNumber(point, "time", pointPath, context, "overlay");
    validateTime(time, geometry, `${pointPath}.time`, context, "overlay", undefined, false, true);
    if (time !== null) {
      if (previousTime !== null && time <= previousTime) {
        context.error("overlay", "duplicate-time", "Fill times must be strictly ascending and unique", `${pointPath}.time`);
      }
      previousTime = time;
    }
    optionalString(point, "color", pointPath, context, "overlay");
    optionalNumber(point, "topValue", pointPath, context, "overlay");
    optionalNumber(point, "bottomValue", pointPath, context, "overlay");
    optionalString(point, "topColor", pointPath, context, "overlay");
    optionalString(point, "bottomColor", pointPath, context, "overlay");
    optionalBoolean(point, "paint", pointPath, context, "overlay");
  });
}

function validateFillAnchor(
  value: unknown,
  path: string,
  context: ValidationContext,
  seriesPanes: Map<string, "study" | "price">,
  priceLinePanes: Map<string, "study" | "price">,
): "study" | "price" | null {
  const anchor = readRecord(value, path, context, "overlay");
  if (anchor === null) {
    return null;
  }

  const kind = readEnum(anchor, "kind", ["series", "priceLine", "price"] as const, path, context, "overlay");
  if (kind === "series") {
    const seriesId = readString(anchor, "seriesId", path, context, "overlay");
    if (seriesId === null) {
      return null;
    }
    const pane = seriesPanes.get(seriesId);
    if (pane === undefined) {
      context.error("overlay", "unresolved-anchor", `Unknown fill series '${seriesId}'`, `${path}.seriesId`);
      return null;
    }
    return pane;
  }

  if (kind === "priceLine") {
    const priceLineId = readString(anchor, "priceLineId", path, context, "overlay");
    if (priceLineId === null) {
      return null;
    }
    const pane = priceLinePanes.get(priceLineId);
    if (pane === undefined) {
      context.error("overlay", "unresolved-anchor", `Unknown fill price line '${priceLineId}'`, `${path}.priceLineId`);
      return null;
    }
    return pane;
  }

  if (kind === "price") {
    readNumber(anchor, "price", path, context, "overlay");
  }

  return null;
}

function validateBackground(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): number {
  const path = `output.overlays[${index}]`;
  validateOverlayBase(record, path, context, ids);
  const runs = readArray(record.runs, `${path}.runs`, context, "overlay");
  if (runs === null) {
    return 0;
  }

  let previousEnd: number | null = null;
  runs.forEach((entry, runIndex) => {
    const run = readRecord(entry, `${path}.runs[${runIndex}]`, context, "overlay");
    if (run === null) {
      return;
    }
    const runPath = `${path}.runs[${runIndex}]`;
    const from = readNumber(run, "from", runPath, context, "overlay");
    const to = readNumber(run, "to", runPath, context, "overlay");
    readString(run, "color", runPath, context, "overlay");

    if (from !== null) {
      validateTime(from, geometry, `${runPath}.from`, context, "overlay", undefined, false, true);
    }
    if (to !== null) {
      validateTime(to, geometry, `${runPath}.to`, context, "overlay", undefined, true, true);
    }
    if (from !== null && to !== null) {
      if (to <= from) {
        context.error("overlay", "invalid-range", "Background run end must be after start", runPath);
      }
      if (previousEnd !== null && from < previousEnd) {
        context.error("overlay", "overlapping-runs", "Background runs must be ascending and non-overlapping", runPath);
      }
      previousEnd = to;
    }
  });

  return runs.length;
}

function validatePriceLine(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  ids: IdRegistry,
): void {
  const path = `output.overlays[${index}]`;
  validateOverlayBase(record, path, context, ids);
  readNumber(record, "price", path, context, "overlay");
  optionalString(record, "color", path, context, "overlay");
  optionalEnum(record, "lineStyle", LINE_STYLES, path, context, "overlay");
  optionalNumber(record, "width", path, context, "overlay");
  optionalBoolean(record, "axisLabel", path, context, "overlay");
}

function validateBand(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  ids: IdRegistry,
  seriesPanes: Map<string, "study" | "price">,
): void {
  const path = `output.overlays[${index}]`;
  validateOverlayBase(record, path, context, ids);
  const upper = readNumber(record, "upper", path, context, "overlay");
  const lower = readNumber(record, "lower", path, context, "overlay");
  if (upper !== null && lower !== null && upper < lower) {
    context.error("overlay", "invalid-range", "Band upper must be >= lower", path);
  }
  optionalString(record, "fillColor", path, context, "overlay");
  optionalString(record, "lineColor", path, context, "overlay");
  optionalNumber(record, "width", path, context, "overlay");
  const opacity = optionalNumber(record, "opacity", path, context, "overlay");
  checkUnitInterval(opacity, `${path}.opacity`, context, "overlay");
  optionalString(record, "label", path, context, "overlay");
  optionalString(record, "sourceSeriesId", path, context, "overlay");
  optionalEnum(record, "fillWhen", ["above", "below"] as const, path, context, "overlay");
  optionalBoolean(record, "axisLabel", path, context, "overlay");
  optionalEnum(record, "scaleContribution", ["none", "price"] as const, path, context, "overlay");

  const sourceSeriesId = record.sourceSeriesId;
  if (typeof sourceSeriesId === "string" && !seriesPanes.has(sourceSeriesId)) {
    context.error("overlay", "unresolved-anchor", `Unknown band source series '${sourceSeriesId}'`, `${path}.sourceSeriesId`);
  }
}

function validateDrawing(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): number {
  const path = `output.drawings[${index}]`;
  const family = readEnum(
    record,
    "family",
    ["line", "box", "label", "polyline", "linefill", "table"] as const,
    path,
    context,
    "drawing",
  );
  if (family === null) {
    return 0;
  }

  const id = readString(record, "id", path, context, "drawing");
  ids.register(id, `${path}.id`, context, "drawing");
  readEnum(record, "pane", PANE_INTENTS, path, context, "drawing");
  optionalString(record, "key", path, context, "drawing");
  optionalNumber(record, "zOrder", path, context, "drawing");

  if (family === "line") {
    validateLineDrawing(record, path, context, geometry);
    return 0;
  }


  if (family === "box") {
    validateBoxDrawing(record, path, context, geometry);
    return 0;
  }

  if (family === "label") {
    validateLabelDrawing(record, path, context, geometry);
    return 0;
  }

  if (family === "polyline") {
    validatePolylineDrawing(record, path, context, geometry);
    return 0;
  }

  if (family === "linefill") {
    validateLinefillDrawing(record, path, context, geometry);
    return 0;
  }

  return validateTableDrawing(record, path, context);
}

function validateDrawingXLoc(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  required: boolean,
): "bar_index" | "bar_time" | null {
  return readEnum(record, "xloc", ["bar_index", "bar_time"] as const, path, context, "drawing", required);
}

function validateTimeOrIndex(
  xloc: "bar_index" | "bar_time" | null,
  value: number | null,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  if (xloc === "bar_index") {
    validateBarIndex(value, geometry, path, context, "drawing");
  } else if (xloc === "bar_time") {
    validateTime(value, geometry, path, context, "drawing");
  }
}

function validateLineDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  const xloc = validateDrawingXLoc(record, path, context, true);
  const x1 = readNumber(record, "x1", path, context, "drawing");
  readNumber(record, "y1", path, context, "drawing");
  const x2 = readNumber(record, "x2", path, context, "drawing");
  readNumber(record, "y2", path, context, "drawing");
  validateTimeOrIndex(xloc, x1, `${path}.x1`, context, geometry);
  validateTimeOrIndex(xloc, x2, `${path}.x2`, context, geometry);

  readEnum(record, "extend", ["none", "left", "right", "both"] as const, path, context, "drawing");
  optionalString(record, "color", path, context, "drawing");
  optionalBoolean(record, "invisible", path, context, "drawing");
  readNumber(record, "width", path, context, "drawing");
  readEnum(record, "style", LINE_STYLES, path, context, "drawing");
  optionalBoolean(record, "arrowLeft", path, context, "drawing");
  optionalBoolean(record, "arrowRight", path, context, "drawing");
}

function validateBoxDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  const xloc = validateDrawingXLoc(record, path, context, true);
  const left = readNumber(record, "left", path, context, "drawing");
  const right = readNumber(record, "right", path, context, "drawing");
  validateTimeOrIndex(xloc, left, `${path}.left`, context, geometry);
  validateTimeOrIndex(xloc, right, `${path}.right`, context, geometry);
  readNumber(record, "top", path, context, "drawing");
  readNumber(record, "bottom", path, context, "drawing");
  readEnum(record, "extend", ["none", "left", "right", "both"] as const, path, context, "drawing");
  optionalString(record, "bgColor", path, context, "drawing");
  optionalString(record, "borderColor", path, context, "drawing");
  readNumber(record, "borderWidth", path, context, "drawing");
  readEnum(record, "borderStyle", LINE_STYLES, path, context, "drawing");
  optionalString(record, "text", path, context, "drawing");
  optionalString(record, "textColor", path, context, "drawing");
  readEnum(record, "textSize", ["auto", ...TEXT_SIZES.slice(1)] as const, path, context, "drawing");
  readEnum(record, "hAlign", ["left", "center", "right"] as const, path, context, "drawing");
  readEnum(record, "vAlign", ["top", "center", "bottom"] as const, path, context, "drawing");
  optionalBoolean(record, "wrap", path, context, "drawing");
  optionalEnum(record, "fontFamily", ["default", "monospace"] as const, path, context, "drawing");
  optionalBoolean(record, "bold", path, context, "drawing");
  optionalBoolean(record, "italic", path, context, "drawing");
}

function validateLabelDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  const xloc = validateDrawingXLoc(record, path, context, true);
  const x = readNumber(record, "x", path, context, "drawing");
  validateTimeOrIndex(xloc, x, `${path}.x`, context, geometry);
  readNumber(record, "y", path, context, "drawing");
  readEnum(record, "yloc", LABEL_YLOCS, path, context, "drawing");
  optionalString(record, "text", path, context, "drawing");
  readEnum(record, "style", LABEL_STYLES, path, context, "drawing");
  optionalString(record, "color", path, context, "drawing");
  optionalString(record, "textColor", path, context, "drawing");
  readEnum(record, "size", TEXT_SIZES, path, context, "drawing");
  readEnum(record, "textAlign", ["left", "center", "right"] as const, path, context, "drawing");
  optionalString(record, "tooltip", path, context, "drawing");
  optionalEnum(record, "fontFamily", ["default", "monospace"] as const, path, context, "drawing");
  optionalBoolean(record, "bold", path, context, "drawing");
  optionalBoolean(record, "italic", path, context, "drawing");
  optionalBoolean(record, "noFill", path, context, "drawing");
}

function validatePolylineDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  validateDrawingXLoc(record, path, context, false);
  const points = readArray(record.points, `${path}.points`, context, "drawing");
  if (points !== null) {
    points.forEach((entry, index) => {
      const point = readRecord(entry, `${path}.points[${index}]`, context, "drawing");
      if (point === null) {
        return;
      }
      const pointPath = `${path}.points[${index}]`;
      const xloc = readEnum(point, "xloc", ["bar_index", "bar_time"] as const, pointPath, context, "drawing");
      const x = readNumber(point, "x", pointPath, context, "drawing");
      validateTimeOrIndex(xloc, x, `${pointPath}.x`, context, geometry);
      readNumber(point, "price", pointPath, context, "drawing");
    });
  }
  readBoolean(record, "curved", path, context, "drawing");
  readBoolean(record, "closed", path, context, "drawing");
  optionalString(record, "lineColor", path, context, "drawing");
  optionalString(record, "fillColor", path, context, "drawing");
  readNumber(record, "lineWidth", path, context, "drawing");
  readEnum(record, "lineStyle", LINE_STYLES, path, context, "drawing");
  optionalBoolean(record, "arrowLeft", path, context, "drawing");
  optionalBoolean(record, "arrowRight", path, context, "drawing");
}

function validateLinefillDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
  geometry: BarGeometry | null,
): void {
  const pane = record.pane === "study" || record.pane === "price" ? record.pane : null;
  const line1 = readRecord(record.line1, `${path}.line1`, context, "drawing");
  const line2 = readRecord(record.line2, `${path}.line2`, context, "drawing");

  for (const [key, line] of [["line1", line1], ["line2", line2]] as const) {
    if (line === null) {
      continue;
    }
    const linePath = `${path}.${key}`;
    readEnum(line, "family", ["line"] as const, linePath, context, "drawing");
    readString(line, "id", linePath, context, "drawing");
    readEnum(line, "pane", PANE_INTENTS, linePath, context, "drawing");
    validateLineDrawing(line, linePath, context, geometry);

    if (pane !== null && line.pane !== pane) {
      context.error("drawing", "cross-pane-linefill", "Linefill lines must share the linefill pane", linePath);
    }
  }

  if (line1 !== null && line2 !== null) {
    if (line1.id === line2.id && typeof line1.id === "string") {
      context.error("drawing", "duplicate-id", "Linefill embedded line ids must be distinct", path);
    }
  }

  optionalString(record, "color", path, context, "drawing");
}

function validateTableDrawing(
  record: Record<string, unknown>,
  path: string,
  context: ValidationContext,
): number {
  if (record.xloc !== undefined) {
    context.error("drawing", "invalid-field", "A table must not carry an xloc coordinate", `${path}.xloc`);
  }
  readEnum(record, "position", TABLE_POSITIONS, path, context, "drawing");
  const columns = readInteger(record, "columns", path, context, "drawing");
  const rows = readInteger(record, "rows", path, context, "drawing");
  optionalString(record, "bgColor", path, context, "drawing");
  optionalString(record, "frameColor", path, context, "drawing");
  readNumber(record, "frameWidth", path, context, "drawing");
  optionalString(record, "borderColor", path, context, "drawing");
  readNumber(record, "borderWidth", path, context, "drawing");

  if (columns === null || rows === null || columns <= 0 || rows <= 0) {
    if (columns !== null && columns <= 0) {
      context.error("drawing", "invalid-range", "Table columns must be > 0", path);
    }
    if (rows !== null && rows <= 0) {
      context.error("drawing", "invalid-range", "Table rows must be > 0", path);
    }
    return 0;
  }

  const cells = readArray(record.cells, `${path}.cells`, context, "drawing");
  if (cells === null) {
    return columns * rows;
  }

  if (cells.length !== rows) {
    context.error("drawing", "table-dimensions", "Table cells row count must match rows", `${path}.cells`);
  }

  let cellCount = 0;
  cells.forEach((rowValue, rowIndex) => {
    const row = readArray(rowValue, `${path}.cells[${rowIndex}]`, context, "drawing");
    if (row === null) {
      return;
    }
    if (row.length !== columns) {
      context.error("drawing", "table-dimensions", "Table cell column count must match columns", `${path}.cells[${rowIndex}]`);
    }
    cellCount += row.length;

    row.forEach((cellValue, colIndex) => {
      if (cellValue === null) {
        return;
      }
      const cell = readRecord(cellValue, `${path}.cells[${rowIndex}][${colIndex}]`, context, "drawing");
      if (cell === null) {
        return;
      }
      const cellPath = `${path}.cells[${rowIndex}][${colIndex}]`;
      optionalString(cell, "text", cellPath, context, "drawing");
      optionalString(cell, "textColor", cellPath, context, "drawing");
      optionalString(cell, "bgColor", cellPath, context, "drawing");
      readEnum(cell, "hAlign", ["left", "center", "right"] as const, cellPath, context, "drawing");
      readEnum(cell, "vAlign", ["top", "center", "bottom"] as const, cellPath, context, "drawing");
      const textSize = cell.textSize;
      if (typeof textSize === "number") {
        if (!Number.isFinite(textSize)) {
          context.error("drawing", "non-finite", "Cell textSize must be finite", `${cellPath}.textSize`);
        }
      } else {
        readEnum(cell, "textSize", TEXT_SIZES, cellPath, context, "drawing");
      }
      optionalEnum(cell, "fontFamily", ["default", "monospace"] as const, cellPath, context, "drawing");
      optionalBoolean(cell, "bold", cellPath, context, "drawing");
      optionalBoolean(cell, "italic", cellPath, context, "drawing");
      optionalString(cell, "tooltip", cellPath, context, "drawing");
      optionalNumber(cell, "width", cellPath, context, "drawing");
      optionalNumber(cell, "height", cellPath, context, "drawing");
    });
  });

  const merges = readArray(record.merges, `${path}.merges`, context, "drawing");
  if (merges !== null) {
    const regions: Array<{ startCol: number; startRow: number; endCol: number; endRow: number }> = [];
    merges.forEach((mergeValue, mergeIndex) => {
      const merge = readRecord(mergeValue, `${path}.merges[${mergeIndex}]`, context, "drawing");
      if (merge === null) {
        return;
      }
      const mergePath = `${path}.merges[${mergeIndex}]`;
      const startCol = readInteger(merge, "startCol", mergePath, context, "drawing");
      const startRow = readInteger(merge, "startRow", mergePath, context, "drawing");
      const endCol = readInteger(merge, "endCol", mergePath, context, "drawing");
      const endRow = readInteger(merge, "endRow", mergePath, context, "drawing");

      if (
        startCol === null ||
        startRow === null ||
        endCol === null ||
        endRow === null
      ) {
        return;
      }

      if (
        startCol < 0 ||
        startRow < 0 ||
        endCol >= columns ||
        endRow >= rows ||
        endCol < startCol ||
        endRow < startRow
      ) {
        context.error("drawing", "invalid-merge", "Table merge is outside the cell grid", mergePath);
        return;
      }

      const overlaps = regions.some(
        (region) =>
          startCol <= region.endCol &&
          endCol >= region.startCol &&
          startRow <= region.endRow &&
          endRow >= region.startRow,
      );
      if (overlaps) {
        context.error("drawing", "overlapping-merges", "Table merge regions must not overlap", mergePath);
      }
      regions.push({ startCol, startRow, endCol, endRow });
    });
  }

  return cellCount;
}

function validateBarColor(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): void {
  const path = `output.barColors[${index}]`;
  const id = readString(record, "id", path, context, "overlay");
  ids.register(id, `${path}.id`, context, "overlay");
  const pane = readString(record, "pane", path, context, "overlay");
  if (pane !== null && pane !== "price") {
    context.error("overlay", "invalid-value", "Bar-color outputs must use the price pane", path);
  }
  optionalNumber(record, "zOrder", path, context, "overlay");

  const points = readArray(record.points, `${path}.points`, context, "overlay");
  if (points === null) {
    return;
  }

  let previousTime: number | null = null;
  points.forEach((entry, pointIndex) => {
    const point = readRecord(entry, `${path}.points[${pointIndex}]`, context, "overlay");
    if (point === null) {
      return;
    }
    const pointPath = `${path}.points[${pointIndex}]`;
    const time = readNumber(point, "time", pointPath, context, "overlay");
    validateTime(time, geometry, `${pointPath}.time`, context, "overlay", undefined, false, true);
    if (time !== null) {
      if (previousTime !== null && time <= previousTime) {
        context.error("overlay", "duplicate-time", "Bar-color times must be strictly ascending and unique", `${pointPath}.time`);
      }
      previousTime = time;
    }
    optionalString(point, "color", pointPath, context, "overlay");
    optionalString(point, "bodyColor", pointPath, context, "overlay");
    optionalString(point, "wickColor", pointPath, context, "overlay");
    optionalString(point, "borderColor", pointPath, context, "overlay");
  });
}

function validateTrade(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  geometry: BarGeometry | null,
  ids: IdRegistry,
): void {
  const path = `output.trades[${index}]`;
  const id = readString(record, "id", path, context, "trade");
  ids.register(id, `${path}.id`, context, "trade");
  const time = readNumber(record, "time", path, context, "trade");
  validateTime(time, geometry, `${path}.time`, context, "trade");
  readNumber(record, "price", path, context, "trade");
  readEnum(record, "side", ["buy", "sell"] as const, path, context, "trade");
  readEnum(record, "kind", ["entry", "exit"] as const, path, context, "trade");
  optionalString(record, "label", path, context, "trade");
  optionalNumber(record, "qty", path, context, "trade");
  optionalString(record, "tradeId", path, context, "trade");
}

function validateProfile(
  record: Record<string, unknown>,
  index: number,
  context: ValidationContext,
  ids: IdRegistry,
): void {
  const path = `output.profiles[${index}]`;
  const id = readString(record, "id", path, context, "profile");
  ids.register(id, `${path}.id`, context, "profile");
  readEnum(record, "pane", PANE_INTENTS, path, context, "profile");
  readEnum(record, "side", ["left", "right"] as const, path, context, "profile");
  const width = readNumber(record, "width", path, context, "profile");
  if (width !== null && (width <= 0 || width > 100)) {
    context.error("profile", "invalid-range", "Profile width must be within 0..100", path);
  }
  const opacity = optionalNumber(record, "opacity", path, context, "profile");
  checkUnitInterval(opacity, `${path}.opacity`, context, "profile");
  optionalBoolean(record, "visible", path, context, "profile");
  optionalNumber(record, "zOrder", path, context, "profile");

  const bins = readArray(record.bins, `${path}.bins`, context, "profile");
  if (bins === null) {
    return;
  }

  const prices: number[] = [];
  let previousPrice: number | null = null;

  bins.forEach((entry, binIndex) => {
    const bin = readRecord(entry, `${path}.bins[${binIndex}]`, context, "profile");
    if (bin === null) {
      return;
    }
    const binPath = `${path}.bins[${binIndex}]`;
    const price = readNumber(bin, "price", binPath, context, "profile");
    const volume = readNumber(bin, "volume", binPath, context, "profile");
    if (price !== null) {
      if (previousPrice !== null && price <= previousPrice) {
        context.error("profile", "invalid-bins", "Profile prices must be strictly ascending", `${binPath}.price`);
      }
      previousPrice = price;
      prices.push(price);
    }
    if (volume !== null && volume < 0) {
      context.error("profile", "invalid-range", "Profile volume must be >= 0", `${binPath}.volume`);
    }
  });

  const pointOfControl = readNullableNumber(record, "pointOfControl", path, context, "profile");
  const valueAreaHigh = readNullableNumber(record, "valueAreaHigh", path, context, "profile");
  const valueAreaLow = readNullableNumber(record, "valueAreaLow", path, context, "profile");

  for (const [key, value] of [
    ["pointOfControl", pointOfControl],
    ["valueAreaHigh", valueAreaHigh],
    ["valueAreaLow", valueAreaLow],
  ] as const) {
    if (value !== null && !prices.includes(value)) {
      context.error("profile", "invalid-profile-anchor", `Profile ${key} must match a bin price`, `${path}.${key}`);
    }
  }

  const nullAnchors = [pointOfControl, valueAreaHigh, valueAreaLow].filter(
    (value) => value === null,
  ).length;
  if (nullAnchors !== 0 && nullAnchors !== 3) {
    context.error(
      "profile",
      "invalid-profile-anchor",
      "Profile POC, VAH, and VAL must be all null or all finite",
      path,
    );
  }

  if (valueAreaHigh !== null && valueAreaLow !== null && valueAreaHigh < valueAreaLow) {
    context.error("profile", "invalid-range", "Profile valueAreaHigh must be >= valueAreaLow", path);
  }

  if (
    pointOfControl !== null &&
    valueAreaHigh !== null &&
    valueAreaLow !== null &&
    (pointOfControl < valueAreaLow || pointOfControl > valueAreaHigh)
  ) {
    context.error(
      "profile",
      "invalid-profile-anchor",
      "Profile pointOfControl must lie within the value area",
      `${path}.pointOfControl`,
    );
  }
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: "study" | "series" | "marker" | "overlay" | "drawing" | "trade" | "profile" | "data" | "worker",
): void {
  if (record[key] !== undefined) {
    readString(record, key, `${path}.${key}`, context, scope, false);
  }
}

function optionalNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: "study" | "series" | "marker" | "overlay" | "drawing" | "trade" | "profile" | "data" | "worker",
): number | null {
  if (record[key] === undefined) {
    return null;
  }
  return readNumber(record, key, `${path}.${key}`, context, scope, false);
}

function optionalBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: "study" | "series" | "marker" | "overlay" | "drawing" | "trade" | "profile" | "data" | "worker",
): void {
  if (record[key] !== undefined) {
    readBoolean(record, key, `${path}.${key}`, context, scope, false);
  }
}

function optionalEnum<T extends string>(
  record: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  path: string,
  context: ValidationContext,
  scope: "study" | "series" | "marker" | "overlay" | "drawing" | "trade" | "profile" | "data" | "worker",
): void {
  if (record[key] !== undefined) {
    readEnum(record, key, allowed, `${path}.${key}`, context, scope, false);
  }
}

function readNullableNumber(
  record: Record<string, unknown>,
  key: string,
  path: string,
  context: ValidationContext,
  scope: "profile",
): number | null {
  const value = record[key];
  if (value === undefined) {
    context.error(scope, "missing-field", `Missing required field '${key}'`, `${path}.${key}`);
    return null;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    context.error(scope, "non-finite", `Field '${key}' must be finite or null`, `${path}.${key}`);
    return null;
  }
  return value;
}

function checkUnitInterval(
  value: number | null,
  path: string,
  context: ValidationContext,
  scope: "series" | "overlay" | "profile",
): void {
  if (value !== null && (value < 0 || value > 1)) {
    context.error(scope, "invalid-range", "Value must be within 0..1", path);
  }
}
