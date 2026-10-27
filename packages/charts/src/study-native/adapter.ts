import { stableId } from "../core/study-model/stable-id.js";
import type {
  DisplaySurfaces,
  FillAnchor,
  BarColorOutput,
  ProfileOutput,
  SeriesOutput,
  FillOutput,
  FillPointStyle,
  MarkerOutput,
  MarkerPoint,
  OverlayOutput,
  PaneIntent,
  ScaleContribution,
  StudyOutputDraft,
  TableCell,
  TradeOutput,
} from "../core/study-model/types.js";
import type {
  NativeSeriesData,
  NativeStudyResult,
  StudyContext,
  StudyDefinition,
  StudyInstance,
  StudyPlotSchema,
  StudyProfile,
} from "../core/study-types.js";
import { studyPlotDisplay } from "../core/study-types.js";
import type { Bar } from "../core/types.js";

export interface NativeStudyOutputOptions {
  completeness?: "complete" | "partial";
  maxFutureBars?: number;
}

export interface NativeStudyOutputResult {
  output: StudyOutputDraft;
  result: NativeStudyResult;
  warnings: string[];
}

interface NativeSceneBuilderOptions {
  definition: StudyDefinition;
  instance: StudyInstance;
  context: StudyContext;
  result: NativeStudyResult;
  options: NativeStudyOutputOptions;
}

/**
 * Execute a native calculator and adapt its declarative result into the same
 * neutral output contract used by script engines. The adapter owns no cache,
 * placement, or renderer state.
 */
export function calculateNativeStudyOutput(
  definition: StudyDefinition,
  instance: StudyInstance,
  context: StudyContext,
  options: NativeStudyOutputOptions = {},
): NativeStudyOutputResult {
  const result = definition.calculate(context, { ...instance.inputs });
  return nativeStudyResultToOutput(definition, instance, context, result, options);
}

/** Adapt an already-computed native result without running the calculator again. */
export function nativeStudyResultToOutput(
  definition: StudyDefinition,
  instance: StudyInstance,
  context: StudyContext,
  result: NativeStudyResult,
  options: NativeStudyOutputOptions = {},
): NativeStudyOutputResult {
  return {
    output: new NativeSceneBuilder({
      definition,
      instance,
      context,
      result,
      options,
    }).build(),
    result,
    warnings: [],
  };
}

class NativeSceneBuilder {
  private readonly bars: readonly Bar[];
  private readonly interval: number;
  private readonly ref: string;
  private readonly overlay: boolean;
  private readonly modelId: Map<string, string> = new Map();
  private readonly series: SeriesOutput[] = [];
  private readonly markers: MarkerOutput[] = [];
  private readonly overlays: OverlayOutput[] = [];
  private readonly barColors: BarColorOutput[] = [];
  private readonly trades: TradeOutput[] = [];
  private readonly profiles: ProfileOutput[] = [];

  constructor(private readonly options: NativeSceneBuilderOptions) {
    this.bars = options.context.bars;
    this.interval = inferInterval(this.bars);
    this.ref = `${options.definition.id}:${options.definition.version ?? "1"}`;
    this.overlay = options.definition.pane === "main";
  }

  build(): StudyOutputDraft {
    this.buildPlots();
    this.buildFills();
    this.buildLevels();
    this.buildBands();
    this.buildProfile();
    return {
      contractVersion: "atlas.study-output/1",
      meta: {
        title: this.options.definition.name,
        ...(this.options.definition.shortName
          ? { shortTitle: this.options.definition.shortName }
          : {}),
        overlay: this.overlay,
        ...(this.options.definition.precision != null
          ? { precision: this.options.definition.precision }
          : {}),
        legend: true,
      },
      barSpace: {
        startIndex: 0,
        endIndex: Math.max(0, this.bars.length - 1),
        startTime: this.bars[0]?.t ?? 0,
        endTime: this.bars[this.bars.length - 1]?.t ?? 0,
        intervalMs: this.interval,
        chartBarCount: this.bars.length,
        maxFutureBars: this.options.options.maxFutureBars ?? 500,
        completeness: this.options.options.completeness ?? "complete",
      },
      series: this.series,
      markers: this.markers,
      overlays: this.overlays,
      drawings: [],
      barColors: this.barColors,
      trades: this.trades,
      profiles: this.profiles,
    };
  }

  private seriesFor(id: string): NativeSeriesData | undefined {
    const value = this.options.result.series[id];
    if (!value) return undefined;
    return Array.isArray(value)
      ? { values: value as readonly (number | null)[] }
      : value as NativeSeriesData;
  }

  private buildPlots(): void {
    for (const plot of this.options.definition.plots) {
      const result = this.seriesFor(plot.id);
      if (!result) continue;
      const pane = this.paneFor(plot.overlay === true);
      const display = displayFor(studyPlotDisplay(plot));
      const scale = scaleFor(plot);
      const offset = plot.offset ?? 0;
      if (plot.type === "marker" || plot.type === "chars") {
        const mapped = this.markerOutput(plot, result, pane, display, scale, offset);
        if (mapped) {
          const id = this.ids("marker", plot.id);
          this.modelId.set(plot.id, id);
          this.markers.push({ ...mapped, id });
        }
        continue;
      }
      if (plot.type === "barcolor") {
        const points = this.barColorPoints(result, offset);
        if (points.length) this.barColors.push({ id: this.ids("barColor", plot.id), pane: "price", points });
        continue;
      }
      if (plot.type === "bgcolor") {
        this.overlays.push(this.backgroundOutput(plot, result, offset));
        continue;
      }
      const mapped = this.valueOutput(plot, result, pane, display, scale, offset);
      if (mapped) {
        const id = this.ids("series", plot.id);
        this.modelId.set(plot.id, id);
        this.series.push({ ...mapped, id });
      }
    }
  }

  private valueOutput(
    plot: StudyPlotSchema,
    result: NativeSeriesData,
    pane: PaneIntent,
    display: DisplaySurfaces | undefined,
    scale: ScaleContribution,
    offset: number,
  ) {
    const points = result.values.map((value, index) => ({
      time: this.timeFor(index + offset),
      value: value ?? null,
      ...(result.colors?.[index] ? { color: result.colors[index]! } : {}),
      ...(result.dashes?.[index] ? { dash: result.dashes[index]! } : {}),
    })).filter((point): point is { time: number; value: number | null; color?: string; dash?: readonly number[] } =>
      point.time !== undefined
    );
    if (!points.length) return null;
    return {
      id: "",
      key: plot.id,
      title: plot.title,
      pane,
      ...(display ? { display } : {}),
      ...(display?.legend === false ? { legend: false } : {}),
      scale,
      family: "value" as const,
      render: valueRender(plot.type),
      points,
      style: {
        color: plot.color,
        width: plot.width ?? 1.5,
        lineStyle: "solid" as const,
        ...(plot.opacity !== undefined ? { opacity: plot.opacity } : {}),
      },
      ...(plot.baseline !== undefined ? { baseline: plot.baseline } : {}),
    };
  }

  private markerOutput(
    plot: StudyPlotSchema,
    result: NativeSeriesData,
    pane: PaneIntent,
    display: DisplaySurfaces | undefined,
    scale: ScaleContribution,
    offset: number,
  ) {
    const position = markerPosition(plot.markerLocation);
    const shape = markerShape(plot.markerShape);
    const size = markerSize(plot.size);
    const points: MarkerPoint[] = [];
    for (let index = 0; index < result.values.length; index += 1) {
      const value = result.values[index];
      if (value === null || value === undefined) continue;
      const time = this.timeFor(index + offset);
      if (time === undefined) continue;
      const color = result.colors?.[index] ?? plot.color;
      points.push({
        time,
        position,
        ...(position === "absolute" ? { price: value } : {}),
        ...(shape ? { shape } : {}),
        ...(color ? { color } : {}),
        ...(result.texts?.[index] ?? plot.label
          ? { text: result.texts?.[index] ?? plot.label }
          : {}),
        ...(size ? { size } : {}),
      });
    }
    if (!points.length) return null;
    return {
      id: "",
      key: plot.id,
      title: plot.title,
      pane,
      ...(display ? { display } : {}),
      ...(display?.legend === false ? { legend: false } : {}),
      scale,
      family: "marker" as const,
      points,
      style: {
        shape: (shape ?? "circle") as MarkerOutput["style"]["shape"],
        color: plot.color,
        ...(size ? { size } : {}),
        ...(plot.textColor ? { textColor: plot.textColor } : {}),
        ...(plot.backgroundColor ? { backgroundColor: plot.backgroundColor } : {}),
      },
    };
  }

  private buildFills(): void {
    const fills = this.options.definition.fills ?? [];
    for (const [index, fill] of fills.entries()) {
      const from = this.modelId.get(fill.from);
      const to = this.modelId.get(fill.to);
      if (!from || !to) continue;
      const points: FillPointStyle[] = [];
      for (let barIndex = 0; barIndex < this.bars.length; barIndex += 1) {
        const color = fill.colors?.[barIndex] ?? undefined;
        const gradient = fill.gradient?.[barIndex] ?? undefined;
        if (color === undefined && gradient === undefined) continue;
        points.push({
          time: this.bars[barIndex]!.t,
          ...(color !== undefined ? { color } : {}),
          ...(gradient
            ? {
                topValue: gradient.topValue,
                bottomValue: gradient.bottomValue,
                topColor: gradient.topColor,
                bottomColor: gradient.bottomColor,
              }
            : {}),
        });
      }
      const anchorFrom: FillAnchor = { kind: "series", seriesId: from };
      const anchorTo: FillAnchor = { kind: "series", seriesId: to };
      this.overlays.push({
        id: this.ids("fill", `${index}:${fill.from}:${fill.to}`),
        title: `Fill ${index + 1}`,
        pane: fill.overlay || this.overlay ? "price" : "study",
        family: "fill",
        from: anchorFrom,
        to: anchorTo,
        color: fill.color,
        ...(fill.opacity !== undefined ? { opacity: fill.opacity } : {}),
        ...(points.length ? { points } : {}),
      });
    }
  }

  private buildLevels(): void {
    for (const [index, level] of (this.options.result.levels ?? []).entries()) {
      this.overlays.push({
        id: this.ids("priceLine", `${index}:${level.value}:${level.label ?? ""}`),
        ...(level.label ? { title: level.label } : {}),
        pane: this.overlay ? "price" : "study",
        family: "priceLine",
        price: level.value,
        ...(level.color ? { color: level.color } : {}),
        lineStyle: level.dashed === false ? "solid" : "dashed",
        ...(level.width !== undefined ? { width: level.width } : {}),
        ...(level.priceAxisLabel ? { axisLabel: true } : {}),
      });
    }
  }

  private buildBands(): void {
    for (const [index, band] of (this.options.result.bands ?? []).entries()) {
      this.overlays.push({
        id: this.ids("band", `${index}:${band.upper}:${band.lower}:${band.label ?? ""}`),
        ...(band.label ? { title: band.label } : {}),
        pane: this.overlay ? "price" : "study",
        family: "band",
        upper: band.upper,
        lower: band.lower,
        ...(band.fillColor ? { fillColor: band.fillColor } : {}),
        ...(band.lineColor ? { lineColor: band.lineColor } : {}),
        ...(band.width !== undefined ? { width: band.width } : {}),
        ...(band.opacity !== undefined ? { opacity: band.opacity } : {}),
        ...(band.label ? { label: band.label } : {}),
        ...(band.fillWhen ? { fillWhen: band.fillWhen } : {}),
        scaleContribution: "none",
      });
    }
  }

  private buildProfile(): void {
    const profile = this.options.result.profile;
    if (!profile) return;
    this.profiles.push({
      id: this.ids("profile", "profile"),
      pane: this.overlay ? "price" : "study",
      side: "right",
      width: 18,
      bins: profile.bins.map((bin) => ({ price: bin.price, volume: bin.volume })),
      visible: true,
      ...(profile.pointOfControl !== null
        && profile.valueAreaHigh !== null
        && profile.valueAreaLow !== null
        ? {
            pointOfControl: profile.pointOfControl,
            valueAreaHigh: profile.valueAreaHigh,
            valueAreaLow: profile.valueAreaLow,
          }
        : { pointOfControl: null, valueAreaHigh: null, valueAreaLow: null }),
    });
  }

  private barColorPoints(result: NativeSeriesData, offset: number) {
    const points = [];
    for (let index = 0; index < this.bars.length; index += 1) {
      const color = result.colors?.[index];
      const time = this.timeFor(index + offset);
      if (!color || time === undefined) continue;
      points.push({
        time,
        color,
      });
    }
    return points;
  }

  private backgroundOutput(plot: StudyPlotSchema, result: NativeSeriesData, offset: number): OverlayOutput {
    const runs: Array<{ from: number; to: number; color: string }> = [];
    for (let index = 0; index < this.bars.length; index += 1) {
      const color = result.colors?.[index];
      const from = this.timeFor(index + offset);
      if (!color || from === undefined) continue;
      const to = this.timeFor(index + 1 + offset) ?? from + this.interval;
      const previous = runs[runs.length - 1];
      if (previous && previous.color === color && previous.to === from) previous.to = to;
      else runs.push({ from, to, color });
    }
    return {
      id: this.ids("background", plot.id),
      ...(plot.id ? { key: plot.id } : {}),
      ...(plot.title ? { title: plot.title } : {}),
      pane: this.paneFor(plot.overlay === true),
      family: "background",
      runs,
    };
  }

  private paneFor(forcePrice: boolean): PaneIntent {
    return forcePrice || this.overlay ? "price" : "study";
  }

  private timeFor(index: number): number | undefined {
    if (!this.bars.length) return undefined;
    const direct = this.bars[index];
    if (direct) return direct.t;
    if (index < 0) return undefined;
    const lastIndex = this.bars.length - 1;
    const last = this.bars[lastIndex]!.t;
    const projected = last + (index - lastIndex) * this.interval;
    return projected <= last + (this.options.options.maxFutureBars ?? 500) * this.interval
      ? projected
      : undefined;
  }

  private ids(role: string, key: string): string {
    return stableId({ ref: this.ref, role, key });
  }
}

function inferInterval(bars: readonly Bar[]): number {
  for (let index = bars.length - 1; index > 0; index -= 1) {
    const diff = bars[index]!.t - bars[index - 1]!.t;
    if (Number.isFinite(diff) && diff > 0) return diff;
  }
  return 60_000;
}

function displayFor(value: number): DisplaySurfaces | undefined {
  if (!Number.isFinite(value)) return undefined;
  return {
    pane: (value & 1) !== 0,
    dataWindow: (value & 2) !== 0,
    priceScale: (value & 4) !== 0,
    legend: (value & 8) !== 0,
  };
}

function scaleFor(plot: StudyPlotSchema): ScaleContribution {
  return plot.scaleContribution ?? "auto";
}

const VALUE_RENDERS = {
  line: "line",
  "line-breaks": "lineBreaks",
  area: "area",
  "area-breaks": "areaBreaks",
  stepline: "step",
  "step-breaks": "stepBreaks",
  "step-diamonds": "stepDiamonds",
  histogram: "histogram",
  columns: "columns",
  circles: "circles",
  cross: "cross",
} as const;

function valueRender(type: string) {
  return VALUE_RENDERS[type as keyof typeof VALUE_RENDERS] ?? "line";
}

function markerPosition(value: string | undefined) {
  switch (value) {
    case "below_bar": return "belowBar";
    case "absolute": return "absolute";
    case "top": return "top";
    case "bottom": return "bottom";
    case "above_bar": return "aboveBar";
    default: return "aboveBar";
  }
}

function markerShape(value: string | undefined) {
  switch (value) {
    case "circle": return "circle";
    case "square": return "square";
    case "diamond": return "diamond";
    case "cross": return "cross";
    case "xcross": return "xcross";
    case "flag": return "flag";
    case "arrow_up": return "arrowUp";
    case "arrow_down": return "arrowDown";
    case "triangle_up": return "triangleUp";
    case "triangle_down": return "triangleDown";
    case "label_up": return "labelUp";
    case "label_down": return "labelDown";
    case "none": return "none";
    default: return undefined;
  }
}

function markerSize(value: number | undefined) {
  if (value === undefined) return undefined;
  if (value <= 8) return "tiny" as const;
  if (value <= 10) return "small" as const;
  if (value <= 13) return "normal" as const;
  if (value <= 17) return "large" as const;
  return "huge" as const;
}

