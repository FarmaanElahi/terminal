import type {
  Bar,
  ExecutionHandlers,
  ExecutionSession,
  PreparedScript,
  ScriptingEngine,
  StudyFillSchema,
  StudyOutputDraft,
  StudyPlotSchema,
  StudySchema,
} from "@terminal/charts/core";
import type {
  DrawingOutput,
  FillOutput,
  MarkerOutput,
  TradeOutput,
  ValueSeriesOutput,
  CandleSeriesOutput,
  BarColorOutput,
  BackgroundOutput,
} from "@terminal/charts/core";

export interface CapturedSeries {
  values: (number | null)[];
  colors?: (string | null)[];
  texts?: (string | null)[];
  bodyColors?: (string | null)[];
  wickColors?: (string | null)[];
  borderColors?: (string | null)[];
  open?: (number | null)[];
  high?: (number | null)[];
  low?: (number | null)[];
  close?: (number | null)[];
}

/** Neutral output captured from onOutput, shaped for test assertions. */
export interface PineOutputCapture {
  language: "pine";
  inputs: PreparedScript["inputs"];
  inputValues: Record<string, never>;
  output: StudyOutputDraft;
  meta: StudyOutputDraft["meta"];
  study: StudySchema;
  plots: StudyPlotSchema[];
  series: Record<string, CapturedSeries>;
  fills: FillOutput[];
  markers: readonly MarkerOutput[];
  drawings: readonly DrawingOutput[];
  trades: readonly TradeOutput[];
}

export interface TestHandlers extends ExecutionHandlers {
  onCapture?: (capture: PineOutputCapture) => void;
}

const PLOT_TYPES: Record<string, StudyPlotSchema["type"]> = {
  line: "line",
  step: "stepline",
  area: "area",
  histogram: "histogram",
  columns: "columns",
  circles: "circles",
  cross: "cross",
  lineBreaks: "line-breaks",
  areaBreaks: "area-breaks",
  stepBreaks: "step-breaks",
  stepDiamonds: "step-diamonds",
};

export function capturePineOutput(prepared: PreparedScript, output: StudyOutputDraft, bars: readonly Bar[]): PineOutputCapture {
  const plots: StudyPlotSchema[] = [];
  const series: Record<string, CapturedSeries> = {};

  for (const entry of output.series) {
    const id = entry.key ?? entry.id;
    if (entry.family === "value") {
      const offset = inferOffset(entry.points, bars);
      plots.push({
        id,
        title: entry.title,
        type: PLOT_TYPES[entry.render] ?? "line",
        color: entry.style.color,
        width: entry.style.width,
        ...(entry.baseline !== undefined ? { baseline: entry.baseline } : {}),
        ...(offset ? { offset } : {}),
        ...(entry.pane === "price" ? { overlay: true } : {}),
      });
      series[id] = {
        values: entry.points.map((point) => point.value),
        ...(entry.points.some((point) => point.color)
          ? { colors: entry.points.map((point) => point.color ?? null) }
          : {}),
      };
    } else {
      plots.push({
        id,
        title: entry.title,
        type: entry.render === "ohlcBar" ? "ohlc" : "candle",
        color: entry.style.up,
        colorUp: entry.style.up,
        colorDown: entry.style.down,
        ...(entry.pane === "price" ? { overlay: true } : {}),
      });
      series[id] = {
        values: entry.points.map((point) => point.close),
        open: entry.points.map((point) => point.open),
        high: entry.points.map((point) => point.high),
        low: entry.points.map((point) => point.low),
        close: entry.points.map((point) => point.close),
        ...(entry.points.some((point) => point.color)
          ? { bodyColors: entry.points.map((point) => point.color ?? null) }
          : {}),
        ...(entry.points.some((point) => point.wickColor)
          ? { wickColors: entry.points.map((point) => point.wickColor ?? null) }
          : {}),
        ...(entry.points.some((point) => point.borderColor)
          ? { borderColors: entry.points.map((point) => point.borderColor ?? null) }
          : {}),
      };
    }
  }

  for (const marker of output.markers) {
    const id = marker.key ?? marker.id;
    plots.push({
      id,
      title: marker.title,
      type: marker.style.shape === "none" || !marker.points.some((point) => point.shape) ? "chars" : "marker",
      color: marker.style.color,
      markerShape: markerShapeName(marker.points.find((point) => point.shape)?.shape),
      markerLocation: markerLocationName(marker.points[0]?.position),
      size: markerSizePixels(marker.style.size),
      scaleContribution: marker.scale === "price" ? "price" : marker.scale === "none" ? "none" : "auto",
      ...(marker.pane === "price" ? { overlay: true } : {}),
    });
    series[id] = {
      values: marker.points.map((point) => point.price ?? 1),
      colors: marker.points.map((point) => point.color ?? null),
      texts: marker.points.map((point) => point.text ?? null),
    };
  }

  for (const barColor of output.barColors) {
    plots.push({ id: barColor.id, title: barColor.id, type: "barcolor", color: barColor.points[0]?.color ?? "#2962ff" });
    series[barColor.id] = { values: [], colors: barColor.points.map((point) => point.color ?? null) };
  }

  const fills = output.overlays.filter((overlay): overlay is FillOutput => overlay.family === "fill");
  for (const background of output.overlays.filter((overlay): overlay is BackgroundOutput => overlay.family === "background")) {
    const id = background.key ?? background.id;
    plots.push({ id, title: background.title ?? id, type: "bgcolor", color: background.runs[0]?.color });
    series[id] = {
      values: [],
      colors: bars.map((bar) => background.runs.find((run) => bar.t >= run.from && bar.t < run.to)?.color ?? null),
    };
  }

  const study: StudySchema = {
    ...prepared.study,
    name: output.meta.title,
    shortName: output.meta.shortTitle ?? prepared.study.shortName,
    pane: output.meta.overlay ? "main" : prepared.study.pane,
    plots,
  };

  return {
    language: "pine",
    inputs: prepared.inputs,
    inputValues: {},
    output,
    meta: output.meta,
    study,
    plots,
    series,
    fills,
    markers: output.markers,
    drawings: output.drawings,
    trades: output.trades,
  };
}

export function executeWithOutput(
  engine: Pick<ScriptingEngine, "execute">,
  request: Parameters<ScriptingEngine["execute"]>[0],
  handlers: TestHandlers,
): ExecutionSession {
  const { onCapture, ...rest } = handlers;
  return engine.execute(request, {
    ...rest,
    ...(onCapture
      ? { onOutput: (draft: StudyOutputDraft) => onCapture(capturePineOutput(request.prepared, draft, request.getBars?.() ?? request.bars)) }
      : {}),
  });
}

function inferOffset(points: readonly { time: number }[], bars: readonly Bar[]): number | undefined {
  const first = points[0];
  const firstBar = bars[0];
  const secondBar = bars[1];
  if (!first || !firstBar || !secondBar) return undefined;
  const interval = secondBar.t - firstBar.t;
  if (!Number.isFinite(interval) || interval <= 0) return undefined;
  const offset = Math.round((first.time - firstBar.t) / interval);
  return offset > 0 ? offset : undefined;
}

function markerSizePixels(size: string | undefined): number | undefined {
  switch (size) {
    case "tiny": return 8;
    case "small": return 10;
    case "normal": return 13;
    case "large": return 17;
    case "huge": return 22;
    default: return undefined;
  }
}

function markerShapeName(shape: string | undefined): StudyPlotSchema["markerShape"] {
  switch (shape) {
    case "arrowUp": return "arrow_up";
    case "arrowDown": return "arrow_down";
    case "triangleUp": return "triangle_up";
    case "triangleDown": return "triangle_down";
    case "labelUp": return "label_up";
    case "labelDown": return "label_down";
    case "circle":
    case "square":
    case "diamond":
    case "cross":
    case "xcross":
    case "flag":
      return shape;
    default:
      return undefined;
  }
}

function markerLocationName(position: string | undefined): StudyPlotSchema["markerLocation"] {
  switch (position) {
    case "aboveBar": return "above_bar";
    case "belowBar": return "below_bar";
    case "absolute": return "absolute";
    default: return undefined;
  }
}
