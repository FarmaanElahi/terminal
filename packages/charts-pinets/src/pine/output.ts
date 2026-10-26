import { stableId } from "@terminal/charts/core";
import type {
  Bar,
  PreparedScript,
  StudyBand,
  StudyPlotDisplayTarget,
  StudyPlotSchema,
  StudySchema,
} from "@terminal/charts/core";
import { StudyPlotDisplayTarget as DisplayTarget } from "@terminal/charts/core";
import type {
  BarColorOutput,
  BarColorPoint,
  CandlePoint,
  CandleSeriesOutput,
  DisplaySurfaces,
  DrawingBox,
  DrawingLabel,
  DrawingLine,
  DrawingLinefill,
  DrawingOutput,
  DrawingPolyline,
  DrawingTable,
  TableMerge,
  FillAnchor,
  FillOutput,
  FillPointStyle,
  MarkerOutput,
  MarkerPoint,
  MarkerPosition,
  MarkerShape,
  OverlayOutput,
  PaneIntent,
  PriceLineOutput,
  ProfileOutput,
  ScaleContribution,
  StudyOutputDraft,
  TableCell,
  TradeOutput,
  ValuePoint,
  ValueSeriesOutput,
  ValueSeriesRender,
} from "@terminal/charts/core";
import type { PineRun } from "./normalize.js";
import { toStudyScene } from "./scene.js";

export interface PineStudyOutputOptions {
  /** Complete history or a partial/backfill prefix. */
  completeness?: "complete" | "partial";
  /** Forward slots accepted by the host for offset/future output. */
  maxFutureBars?: number;
}

export interface PineStudyOutputResult {
  output: StudyOutputDraft;
  warnings: string[];
}

import type { PineSceneResult, PineSceneSeries, StudyDrawing, StudyMarker } from "./scene-types.js";

interface Scene {
  schema: StudySchema;
  result: PineSceneResult;
  warnings: string[];
}

interface IdContext {
  ref: string;
  id(role: string, key: string): string;
}

/**
 * Pure Pine/PineTS normalized context -> neutral study output draft.
 *
 * Presentation transforms (display, force_overlay, offset, show_last, color
 * visibility) are resolved here. Host identity and bar-space indices are
 * deliberately absent; the session host stamps them.
 */
export function toPineStudyOutput(
  run: PineRun,
  prepared: PreparedScript,
  bars: readonly Bar[],
  options: PineStudyOutputOptions = {},
): PineStudyOutputResult {
  const scene = toStudyScene(run, prepared, bars);
  return sceneToPineStudyOutput(scene, prepared, bars, run, options);
}

/** Reuse a scene already computed for the legacy model path. */
export function sceneToPineStudyOutput(
  scene: Scene,
  prepared: PreparedScript,
  bars: readonly Bar[],
  run?: PineRun,
  options: PineStudyOutputOptions = {},
): PineStudyOutputResult {
  const ids: IdContext = {
    ref: `${prepared.reference.engine}:${prepared.reference.scriptId}:${prepared.reference.revision ?? ""}`,
    id: (role, key) => stableId({
      ref: `${prepared.reference.engine}:${prepared.reference.scriptId}:${prepared.reference.revision ?? ""}`,
      role,
      key,
    }),
  };
  const interval = inferInterval(bars);
  const output = new DraftBuilder(scene, prepared, bars, interval, ids, options, run);
  return output.build();
}

class DraftBuilder {
  private readonly series: Array<ValueSeriesOutput | CandleSeriesOutput> = [];
  private readonly markers: MarkerOutput[] = [];
  private readonly overlays: OverlayOutput[] = [];
  private readonly drawings: DrawingOutput[] = [];
  private readonly barColors: BarColorOutput[] = [];
  private readonly trades: TradeOutput[] = [];
  private readonly profiles: ProfileOutput[] = [];
  private readonly warnings: string[];
  private readonly plotIdMap = new Map<string, string>();
  private readonly priceLineIdMap = new Map<string, string>();
  private readonly overlay: boolean;
  private readonly hlineStyles: Array<"solid" | "dashed" | "dotted">;
  private readonly hasTrackPrice: boolean;

  constructor(
    private readonly scene: Scene,
    private readonly prepared: PreparedScript,
    private readonly bars: readonly Bar[],
    private readonly interval: number,
    private readonly ids: IdContext,
    private readonly options: PineStudyOutputOptions,
    private readonly run: PineRun | undefined,
  ) {
    this.warnings = [...scene.warnings];
    this.overlay = (run?.meta.overlay ?? false) || prepared.meta.overlay;
    this.hlineStyles = (run?.plots ?? [])
      .filter((plot) => plot.style === "hline")
      .map((plot) => {
        const style = String(plot.options.linestyle ?? "dashed").toLowerCase();
        return style.includes("dot") ? "dotted" : style.includes("solid") ? "solid" : "dashed";
      });
    this.hasTrackPrice = (run?.plots ?? []).some((plot) => plot.options.trackprice === true);
  }

  build(): PineStudyOutputResult {
    this.buildPlots();
    this.buildLevels();
    this.buildBands();
    this.buildFills();
    this.buildDrawings();
    this.buildBarColors();
    this.buildTrades();
    this.buildProfile();
    return {
      output: {
        contractVersion: "atlas.study-output/1",
        meta: {
          title: this.run?.meta.title || this.scene.schema.name || this.prepared.meta.title,
          ...((this.run?.meta.shorttitle || this.scene.schema.shortName)
            ? { shortTitle: this.run?.meta.shorttitle || this.scene.schema.shortName }
            : {}),
          overlay: this.overlay,
          ...(((this.run?.meta.precision ?? this.scene.schema.precision) != null)
            ? { precision: this.run?.meta.precision ?? this.scene.schema.precision ?? undefined }
            : {}),
          ...(this.run?.meta.format !== undefined ? { format: this.run.meta.format } : {}),
          legend: true,
        },
        barSpace: {
          startIndex: 0,
          endIndex: Math.max(0, this.bars.length - 1),
          startTime: this.bars[0]?.t ?? 0,
          endTime: this.bars[this.bars.length - 1]?.t ?? 0,
          intervalMs: this.interval,
          chartBarCount: this.bars.length,
          maxFutureBars: this.options.maxFutureBars ?? 500,
          completeness: this.options.completeness ?? "complete",
        },
        series: this.series,
        markers: this.markers,
        overlays: this.overlays,
        drawings: this.drawings,
        barColors: this.barColors,
        trades: this.trades,
        profiles: this.profiles,
      },
      warnings: this.warnings,
    };
  }

  private buildPlots(): void {
    for (const schema of this.scene.schema.plots) {
      const result = this.scene.result.plots[schema.id];
      if (!result) continue;
      if (schema.type === "barcolor" || schema.type === "bgcolor") continue;
      const pane = this.paneFor(schema.overlay === true);
      const display = displayFor(schema.display);
      const scale = scaleFor(schema);
      if (schema.type === "marker" || schema.type === "chars") {
        const mapped = this.markerOutput(schema, result, pane, display, scale);
        if (mapped) {
          this.plotIdMap.set(schema.id, mapped.id);
          this.markers.push(mapped);
        }
        continue;
      }
      if (schema.type === "candle" || schema.type === "ohlc") {
        const mapped = this.candleOutput(schema, result, pane, display, scale);
        if (mapped) {
          this.plotIdMap.set(schema.id, mapped.id);
          this.series.push(mapped);
        }
        continue;
      }
      const mapped = this.valueOutput(schema, result, pane, display, scale);
      if (mapped) {
        this.plotIdMap.set(schema.id, mapped.id);
        this.series.push(mapped);
      }
    }
    if (this.run) {
      for (const arrow of this.run.plots.filter(isArrowPlot)) {
        this.markers.push(this.arrowPlotMarkers(arrow));
      }
    } else if (this.scene.result.markers?.length) {
      this.markers.push(this.arrowMarkers(this.scene.result.markers));
    }
  }

  private valueOutput(
    schema: StudyPlotSchema,
    result: PineSceneSeries,
    pane: PaneIntent,
    display: DisplaySurfaces | undefined,
    scale: ScaleContribution,
  ): ValueSeriesOutput | null {
    const offset = schema.offset ?? 0;
    const points: ValuePoint[] = [];
    for (let index = 0; index < Math.max(this.bars.length, result.values.length); index += 1) {
      const time = this.timeFor(index + offset);
      if (time === undefined) continue;
      const value = result.values[index] ?? null;
      const color = result.colors?.[index] ?? undefined;
      const dash = result.dashes?.[index] ?? undefined;
      const paint = color !== undefined && isTransparent(color) ? false : undefined;
      points.push({
        time,
        value,
        ...(color !== undefined && !isTransparent(color) ? { color } : {}),
        ...(dash ? { dash } : {}),
        ...(paint === false ? { paint } : {}),
      });
    }
    if (!points.length) return null;
    return {
      id: this.ids.id("series", schema.id),
      ...(schema.id ? { key: schema.id } : {}),
      title: titleOf(schema.title, schema.id),
      pane,
      ...(display ? { display } : {}),
      ...(display?.legend === false ? { legend: false } : {}),
      scale,
      ...(schema.format !== undefined ? { format: schema.format } : {}),
      ...(schema.precision !== undefined ? { precision: schema.precision } : {}),
      family: "value",
      render: valueRender(schema.type),
      points,
      style: {
        color: schema.color ?? "#2962ff",
        width: schema.width ?? 1.5,
        lineStyle: "solid",
      },
      ...(schema.baseline !== undefined ? { baseline: schema.baseline } : {}),
    };
  }

  private candleOutput(
    schema: StudyPlotSchema,
    result: PineSceneSeries,
    pane: PaneIntent,
    display: DisplaySurfaces | undefined,
    scale: ScaleContribution,
  ): CandleSeriesOutput | null {
    const offset = schema.offset ?? 0;
    const points: CandlePoint[] = [];
    for (let index = 0; index < (result.candles?.length ?? 0); index += 1) {
      const candle = result.candles?.[index];
      if (!candle) continue;
      const time = this.timeFor(index + offset);
      if (time === undefined) continue;
      points.push({
        time,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        ...(candle.color ? { color: candle.color } : {}),
        ...(candle.wickColor ? { wickColor: candle.wickColor } : {}),
        ...(candle.borderColor ? { borderColor: candle.borderColor } : {}),
      });
    }
    if (!points.length) {
      this.warnings.push(`Pine candle output "${schema.title}" has no valid OHLC points.`);
      return null;
    }
    const up = schema.colorUp ?? schema.color ?? "#089981";
    const down = schema.colorDown ?? schema.color ?? "#f23645";
    return {
      id: this.ids.id("candle", schema.id),
      ...(schema.id ? { key: schema.id } : {}),
      title: titleOf(schema.title, schema.id),
      pane,
      ...(display ? { display } : {}),
      ...(display?.legend === false ? { legend: false } : {}),
      scale,
      family: "candle",
      render: schema.type === "ohlc" ? "ohlcBar" : "candle",
      points,
      style: { up, down, wickUp: up, wickDown: down, borderUp: up, borderDown: down },
    };
  }

  private markerOutput(
    schema: StudyPlotSchema,
    result: PineSceneSeries,
    pane: PaneIntent,
    display: DisplaySurfaces | undefined,
    scale: ScaleContribution,
  ): MarkerOutput | null {
    const offset = schema.offset ?? 0;
    const position = markerPosition(schema.markerLocation);
    const shape = schema.type === "chars" ? "none" : markerShape(schema.markerShape, false);
    const size = markerSizeName(schema.size);
    const points: MarkerPoint[] = [];
    for (let index = 0; index < Math.max(this.bars.length, result.values.length); index += 1) {
      const value = result.values[index];
      if (value === null || value === undefined) continue;
      const time = this.timeFor(index + offset);
      if (time === undefined) continue;
      const color = result.colors?.[index] ?? schema.color;
      const text = result.texts?.[index] ?? schema.label;
      points.push({
        time,
        position,
        ...(position === "absolute" && typeof value === "number" ? { price: value } : {}),
        ...(shape ? { shape } : {}),
        ...(color && !isTransparent(color) ? { color } : {}),
        ...(text ? { text } : {}),
        ...(size ? { size } : {}),
        ...(markerSizePixels(schema.size) ? { pixelHeight: markerSizePixels(schema.size) } : {}),
        ...(color && isTransparent(color) ? { paint: false } : {}),
      });
    }
    if (!points.length) return null;
    return {
      id: this.ids.id("marker", schema.id),
      ...(schema.id ? { key: schema.id } : {}),
      title: titleOf(schema.title, schema.id),
      pane,
      ...(display ? { display } : {}),
      ...(display?.legend === false ? { legend: false } : {}),
      scale,
      family: "marker",
      points,
      style: {
        shape: shape ?? "circle",
        color: schema.color ?? "#2962ff",
        ...(size ? { size } : {}),
        ...(schema.textColor ? { textColor: schema.textColor } : {}),
        ...(schema.backgroundColor ? { backgroundColor: schema.backgroundColor } : {}),
      },
    };
  }

  private arrowPlotMarkers(plot: PineRun["plots"][number]): MarkerOutput {
    const scale = arrowScaleOf(plot);
    const first = firstPlotIndex(plot);
    const offset = typeof plot.options.offset === "number" ? Math.trunc(plot.options.offset) : 0;
    const byTime = new Map(this.bars.map((bar, index) => [bar.t, index]));
    const points: MarkerPoint[] = [];
    for (const point of plot.data) {
      const index = byTime.get(point.time);
      if (index === undefined || index < first) continue;
      const value = point.value;
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
      const time = this.timeFor(index + offset);
      if (time === undefined) continue;
      const positive = value > 0;
      const color = normPineColor(point.options?.colorup)
        ?? normPineColor(plot.options.colorup)
        ?? normPineColor(point.options?.color)
        ?? (positive ? "#089981" : "#f23645");
      const text = typeof point.options?.text === "string"
        ? point.options.text
        : typeof plot.options.text === "string" ? plot.options.text : undefined;
      points.push({
        time,
        position: "aboveBar",
        shape: positive ? "arrowUp" : "arrowDown",
        color,
        ...(text ? { text } : {}),
        pixelHeight: arrowHeight(value, scale),
      });
    }
    return {
      id: this.ids.id("marker", plot.key),
      key: plot.key,
      title: titleOf(plot.title ?? plot.key, plot.key),
      pane: this.paneFor(plot.options.force_overlay === true),
      scale: "none",
      family: "marker",
      points,
      style: { shape: "arrowUp", color: "#2962ff", size: "normal" },
    };
  }

  private arrowMarkers(markers: readonly StudyMarker[]): MarkerOutput {
    const first = markers[0]!;
    const shape = markerShape(first.shape, false);
    return {
      id: this.ids.id("marker", "plotarrow"),
      key: "plotarrow",
      title: "Arrows",
      pane: this.overlay ? "price" : "study",
      scale: "none",
      family: "marker",
      points: markers.flatMap((marker) => {
        const time = this.timeFor(marker.index);
        if (time === undefined) return [];
        return [{
        time,
        position: markerPosition(marker.location),
        ...(marker.price !== undefined ? { price: marker.price } : {}),
        ...(marker.shape ? { shape: markerShape(marker.shape, false) } : shape ? { shape } : {}),
        ...(marker.color ? { color: marker.color } : {}),
        ...(marker.label ? { text: marker.label } : {}),
        ...(marker.size !== undefined ? { pixelHeight: marker.size } : {}),
      }];
      }),
      style: {
        shape: shape ?? "arrowUp",
        color: first.color ?? "#2962ff",
        size: "normal",
      },
    };
  }

  private buildLevels(): void {
    for (const [index, level] of (this.scene.result.levels ?? []).entries()) {
      const id = this.ids.id("priceLine", `${index}:${level.label ?? level.value}:${level.value}`);
      this.priceLineIdMap.set(String(index), id);
      if (level.label) this.priceLineIdMap.set(level.label, id);
      this.overlays.push({
        id,
        ...(level.valueParam ? { key: level.valueParam } : {}),
        ...(level.label ? { title: level.label } : {}),
        pane: this.overlay ? "price" : "study",
        family: "priceLine",
        price: level.value,
        ...(level.color ? { color: level.color } : {}),
        lineStyle: this.hlineStyles[index]
          ?? (this.hasTrackPrice && index >= this.hlineStyles.length
            ? "dotted"
            : level.dashed === false ? "solid" : "dashed"),
        ...(level.width !== undefined ? { width: level.width } : {}),
        ...(level.priceAxisLabel ? { axisLabel: true } : {}),
      });
    }
  }

  private buildBands(): void {
    for (const [index, band] of (this.scene.result.bands ?? []).entries()) {
      this.overlays.push(this.bandOutput(band, index));
    }
  }

  private bandOutput(band: StudyBand, index: number): OverlayOutput {
    return {
      id: this.ids.id("band", `${index}:${band.label ?? ""}:${band.upper}:${band.lower}`),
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
    };
  }

  private buildFills(): void {
    for (const [index, fill] of (this.scene.result.fills ?? []).entries()) {
      const from = this.fillAnchor(fill.from);
      const to = this.fillAnchor(fill.to);
      if (!from || !to) {
        this.warnings.push(`Pine fill "${fill.from}" -> "${fill.to}" has an unknown anchor.`);
        continue;
      }
      const fromSchema = this.scene.schema.plots.find((plot) => plot.id === fill.from);
      const fillOffset = fromSchema?.offset ?? 0;
      const points: FillPointStyle[] = [];
      for (let barIndex = 0; barIndex < this.bars.length; barIndex += 1) {
        const color = fill.colors?.[barIndex] ?? undefined;
        const gradient = fill.gradient?.[barIndex] ?? undefined;
        if (color === undefined && gradient === undefined) continue;
        const time = this.timeFor(barIndex + fillOffset);
        if (time === undefined) continue;
        if (color !== undefined) {
          points.push({
            time,
            ...(!isTransparent(color) ? { color } : {}),
            ...(isTransparent(color) ? { paint: false } : {}),
          });
        } else if (gradient) {
          points.push({
            time,
            topValue: gradient.topValue,
            bottomValue: gradient.bottomValue,
            topColor: gradient.topColor,
            bottomColor: gradient.bottomColor,
          });
        }
      }
      this.overlays.push({
        id: this.ids.id("fill", `${index}:${fill.from}:${fill.to}`),
        title: `Fill ${index + 1}`,
        pane: fill.overlay || this.overlay ? "price" : "study",
        family: "fill",
        from,
        to,
        ...(fill.color ? { color: fill.color } : {}),
        ...(fill.opacity !== undefined ? { opacity: fill.opacity } : {}),
        ...(points.length ? { points } : {}),
      });
    }
  }

  private fillAnchor(oldId: string): FillAnchor | null {
    const plot = this.plotIdMap.get(oldId);
    if (plot) return { kind: "series", seriesId: plot };
    const line = this.priceLineIdMap.get(oldId);
    if (line) return { kind: "priceLine", priceLineId: line };
    const numeric = Number(oldId);
    if (Number.isFinite(numeric)) return { kind: "price", price: numeric };
    return null;
  }

  private buildDrawings(): void {
    for (const [ordinal, drawing] of (this.scene.result.drawings ?? []).entries()) {
      const mapped = this.drawingOutput(drawing, ordinal);
      if (mapped) this.drawings.push(mapped);
    }
  }

  private drawingOutput(drawing: StudyDrawing, ordinal: number): DrawingOutput | null {
    if (drawing.kind === "line") {
      return this.lineOutput(drawing, this.ids.id("line", `${ordinal}:${drawing.index1}:${drawing.index2}:${drawing.value1}:${drawing.value2}`));
    }
    if (drawing.kind === "box") {
      const box: DrawingBox = {
        id: this.ids.id("box", `${ordinal}:${drawing.left}:${drawing.right}:${drawing.top}:${drawing.bottom}`),
        pane: this.paneFor(drawing.overlay === true),
        xloc: "bar_index",
        family: "box",
        left: Math.min(drawing.left, drawing.right),
        right: Math.max(drawing.left, drawing.right),
        top: drawing.top,
        bottom: drawing.bottom,
        extend: drawing.extend ?? "none",
        ...(drawing.fillColor ? { bgColor: drawing.fillColor } : {}),
        ...(drawing.borderColor ? { borderColor: drawing.borderColor } : {}),
        borderWidth: drawing.borderWidth ?? 1,
        borderStyle: drawing.borderStyle ?? "solid",
        ...(drawing.text ? { text: drawing.text } : {}),
        ...(drawing.textColor ? { textColor: drawing.textColor } : {}),
        textSize: textSizeName(drawing.textSize),
        hAlign: drawing.textAlign ?? "center",
        vAlign: drawing.textVerticalAlign === "middle" ? "center" : drawing.textVerticalAlign ?? "center",
        ...(drawing.wordWrap !== undefined ? { wrap: drawing.wordWrap } : {}),
        ...(drawing.textFontType ? { fontFamily: drawing.textFontType } : {}),
        ...(drawing.textBold !== undefined ? { bold: drawing.textBold } : {}),
        ...(drawing.textItalic !== undefined ? { italic: drawing.textItalic } : {}),
      };
      return box;
    }
    if (drawing.kind === "label") {
      return {
        id: this.ids.id("label", `${ordinal}:${drawing.index}:${drawing.text ?? ""}`),
        pane: this.paneFor(drawing.overlay === true),
        xloc: "bar_index",
        family: "label",
        x: drawing.index,
        y: drawing.value,
        yloc: labelYLoc(drawing.yloc),
        ...(drawing.text ? { text: drawing.text } : {}),
        style: labelStyle(drawing.style),
        ...(drawing.color && drawing.color !== "#00000000" ? { color: drawing.color } : {}),
        ...(!drawing.color || drawing.color === "#00000000" ? { noFill: true } : {}),
        ...(drawing.textColor ? { textColor: drawing.textColor } : {}),
        size: textSizeName(drawing.size),
        textAlign: drawing.textAlign ?? "center",
        ...(drawing.tooltip ? { tooltip: drawing.tooltip } : {}),
        ...(drawing.fontType ? { fontFamily: drawing.fontType } : {}),
        ...(drawing.bold !== undefined ? { bold: drawing.bold } : {}),
        ...(drawing.italic !== undefined ? { italic: drawing.italic } : {}),
      } satisfies DrawingLabel;
    }
    if (drawing.kind === "polyline") {
      const points = drawing.points
        .filter((point) => Number.isFinite(point.index))
        .map((point) => ({ xloc: "bar_index" as const, x: point.index, price: point.value }));
      if (points.length < 2) return null;
      return {
        id: this.ids.id("polyline", `${ordinal}:${points[0]!.x}:${points[points.length - 1]!.x}`),
        pane: this.paneFor(drawing.overlay === true),
        family: "polyline",
        points,
        curved: drawing.curved === true,
        closed: drawing.closed === true,
        ...(drawing.color ? { lineColor: drawing.color } : {}),
        ...(drawing.fillColor ? { fillColor: drawing.fillColor } : {}),
        lineWidth: drawing.width ?? 1,
        lineStyle: lineStyleFromDash(drawing.dash),
        ...(drawing.arrow ? { arrowLeft: drawing.arrow === "left" || drawing.arrow === "both" } : {}),
        ...(drawing.arrow ? { arrowRight: drawing.arrow === "right" || drawing.arrow === "both" } : {}),
      } satisfies DrawingPolyline;
    }
    if (drawing.kind === "linefill") {
      const line1 = this.lineOutput(drawing.line1, this.ids.id("linefill-line", `${ordinal}:a`));
      const line2 = this.lineOutput(drawing.line2, this.ids.id("linefill-line", `${ordinal}:b`));
      if (!line1 || !line2) return null;
      const pane = this.paneFor(
        drawing.overlay === true
        || drawing.line1.overlay === true
        || drawing.line2.overlay === true,
      );
      line1.pane = pane;
      line2.pane = pane;
      return {
        id: this.ids.id("linefill", `${ordinal}:${line1.x1}:${line2.x1}`),
        pane,
        family: "linefill",
        line1,
        line2,
        ...(drawing.fillColor ? { color: drawing.fillColor } : {}),
      } satisfies DrawingLinefill;
    }
    if (drawing.kind === "table") {
      return this.tableOutput(drawing, ordinal);
    }
    return null;
  }

  private lineOutput(drawing: StudyDrawing & { kind: "line" }, id: string): DrawingLine | null {
    if (!Number.isFinite(drawing.index1) || !Number.isFinite(drawing.index2)) return null;
    return {
      id,
      pane: this.paneFor(drawing.overlay === true),
      xloc: "bar_index",
      family: "line",
      x1: drawing.index1,
      y1: drawing.value1,
      x2: drawing.index2,
      y2: drawing.value2,
      extend: drawing.extend ?? "none",
      ...(drawing.color && drawing.color !== "#00000000" ? { color: drawing.color } : {}),
      ...(!drawing.color || drawing.color === "#00000000" ? { invisible: true } : {}),
      width: drawing.width ?? 1,
      style: lineStyleFromDash(drawing.dash),
      ...(drawing.arrow === "left" || drawing.arrow === "both" ? { arrowLeft: true } : {}),
      ...(drawing.arrow === "right" || drawing.arrow === "both" ? { arrowRight: true } : {}),
    };
  }

  private tableOutput(drawing: StudyDrawing & { kind: "table" }, ordinal: number): DrawingTable {
    const cells: Array<Array<TableCell | null>> = Array.from(
      { length: drawing.rows },
      () => Array.from({ length: drawing.columns }, () => null),
    );
    const merges: TableMerge[] = [];
    for (const cell of drawing.cells) {
      if (cell.column < 0 || cell.row < 0 || cell.column >= drawing.columns || cell.row >= drawing.rows) continue;
      const mapped: TableCell = {
        ...(cell.text ? { text: cell.text } : {}),
        ...(cell.textColor ? { textColor: cell.textColor } : {}),
        ...(cell.backgroundColor ? { bgColor: cell.backgroundColor } : {}),
        hAlign: cell.textAlign ?? "center",
        vAlign: cell.verticalAlign === "middle" ? "center" : cell.verticalAlign ?? "center",
        textSize: textSizeName(cell.fontSize),
        ...(cell.fontType ? { fontFamily: cell.fontType } : {}),
        ...(cell.bold !== undefined ? { bold: cell.bold } : {}),
        ...(cell.italic !== undefined ? { italic: cell.italic } : {}),
        ...(cell.tooltip ? { tooltip: cell.tooltip } : {}),
        ...(cell.widthInPercent !== undefined ? { width: cell.widthInPercent } : {}),
        ...(cell.heightInPercent !== undefined ? { height: cell.heightInPercent } : {}),
      };
      cells[cell.row]![cell.column] = mapped;
      if ((cell.colSpan ?? 1) > 1 || (cell.rowSpan ?? 1) > 1) {
        merges.push({
          startCol: cell.column,
          startRow: cell.row,
          endCol: Math.min(drawing.columns - 1, cell.column + (cell.colSpan ?? 1) - 1),
          endRow: Math.min(drawing.rows - 1, cell.row + (cell.rowSpan ?? 1) - 1),
        });
      }
    }
    return {
      id: this.ids.id("table", `${ordinal}:${drawing.columns}:${drawing.rows}:${drawing.position}`),
      pane: this.paneFor(drawing.overlay === true),
      family: "table",
      position: drawing.position,
      columns: drawing.columns,
      rows: drawing.rows,
      ...(drawing.backgroundColor ? { bgColor: drawing.backgroundColor } : {}),
      ...(drawing.frameColor ? { frameColor: drawing.frameColor } : {}),
      frameWidth: drawing.frameWidth ?? 0,
      ...(drawing.borderColor ? { borderColor: drawing.borderColor } : {}),
      borderWidth: drawing.borderWidth ?? 0,
      cells,
      merges,
    };
  }

  private buildBarColors(): void {
    for (const schema of this.scene.schema.plots) {
      if (schema.type === "barcolor") {
        const result = this.scene.result.plots[schema.id];
        if (!result) continue;
        const points: BarColorPoint[] = [];
        const offset = schema.offset ?? 0;
        for (let index = 0; index < Math.max(this.bars.length, result.values.length); index += 1) {
          const color = result.colors?.[index];
          const time = this.timeFor(index + offset);
          if (!color || time === undefined) continue;
          points.push({ time, color });
        }
        if (!points.length) continue;
        this.barColors.push({
          id: this.ids.id("barColor", schema.id),
          pane: "price",
          points,
        });
      } else if (schema.type === "bgcolor") {
        const result = this.scene.result.plots[schema.id];
        if (!result) continue;
        this.overlays.push(this.backgroundOutput(schema, result));
      }
    }
  }

  private backgroundOutput(schema: StudyPlotSchema, result: PineSceneSeries): OverlayOutput {
    const runs: Array<{ from: number; to: number; color: string }> = [];
    const offset = schema.offset ?? 0;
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
      id: this.ids.id("background", schema.id),
      ...(schema.id ? { key: schema.id } : {}),
      ...(schema.title ? { title: schema.title } : {}),
      pane: this.paneFor(schema.overlay === true),
      family: "background",
      runs,
    };
  }

  private buildTrades(): void {
    const trades = this.run?.trades ?? [];
    for (const [index, trade] of trades.entries()) {
      const tradeId = this.ids.id("trade", `${index}:${trade.entryTime}:${trade.side}:${trade.qty}`);
      const qty = trade.qty;
      this.trades.push({
        id: `${tradeId}:entry`,
        time: trade.entryTime,
        price: trade.entryPrice,
        side: trade.side === "long" ? "buy" : "sell",
        kind: "entry",
        ...(qty !== undefined ? { qty } : {}),
        tradeId,
      });
      if (trade.exitTime !== undefined && trade.exitPrice !== undefined) {
        this.trades.push({
          id: `${tradeId}:exit`,
          time: trade.exitTime,
          price: trade.exitPrice,
          side: trade.side === "long" ? "sell" : "buy",
          kind: "exit",
          ...(qty !== undefined ? { qty } : {}),
          tradeId,
        });
      }
    }
  }

  private buildProfile(): void {
    const profile = this.scene.result.profile;
    if (!profile) return;
    this.profiles.push({
      id: this.ids.id("profile", "profile"),
      pane: "price",
      side: "right",
      width: 18,
      bins: profile.bins.map((bin) => ({ price: bin.price, volume: bin.volume })),
      ...(profile.pointOfControl !== null
        && profile.valueAreaHigh !== null
        && profile.valueAreaLow !== null
        ? {
            pointOfControl: profile.pointOfControl,
            valueAreaHigh: profile.valueAreaHigh,
            valueAreaLow: profile.valueAreaLow,
          }
        : { pointOfControl: null, valueAreaHigh: null, valueAreaLow: null }),
      visible: true,
    });
  }

  private paneFor(forcePrice: boolean): PaneIntent {
    return forcePrice || this.overlay ? "price" : "study";
  }

  private timeFor(index: number): number | undefined {
    if (!this.bars.length) return undefined;
    const direct = this.bars[index];
    if (direct) return direct.t;
    const first = this.bars[0]!.t;
    if (index < 0) {
      const projected = first + index * this.interval;
      return projected >= first ? projected : undefined;
    }
    const lastIndex = this.bars.length - 1;
    const last = this.bars[lastIndex]!.t;
    const projected = last + (index - lastIndex) * this.interval;
    const maxTime = last + (this.options.maxFutureBars ?? 500) * this.interval;
    return projected <= maxTime ? projected : undefined;
  }
}

function isArrowPlot(plot: PineRun["plots"][number]): boolean {
  return plot.style === "shape"
    && !("shape" in plot.options)
    && plot.data.some((point) => point.options && "height" in point.options);
}

function firstPlotIndex(plot: PineRun["plots"][number]): number {
  const showLast = typeof plot.options.show_last === "number" ? plot.options.show_last : undefined;
  if (showLast === undefined || showLast <= 0) return 0;
  return Math.max(0, plot.data.length - Math.floor(showLast));
}

function arrowScaleOf(plot: PineRun["plots"][number]): { maxAbs: number; minH: number; maxH: number } {
  let maxAbs = 0;
  for (const point of plot.data) {
    if (typeof point.value === "number" && Number.isFinite(point.value)) {
      maxAbs = Math.max(maxAbs, Math.abs(point.value));
    }
  }
  return {
    maxAbs,
    minH: typeof plot.options.minheight === "number" ? plot.options.minheight : 5,
    maxH: typeof plot.options.maxheight === "number" ? plot.options.maxheight : 100,
  };
}

function arrowHeight(value: number, scale: { maxAbs: number; minH: number; maxH: number }): number {
  const t = scale.maxAbs > 0 ? Math.min(1, Math.abs(value) / scale.maxAbs) : 1;
  return Math.max(4, scale.minH + t * (scale.maxH - scale.minH));
}

function normPineColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text || text.toLowerCase() === "na") return undefined;
  return text;
}

function titleOf(title: string, fallback: string): string {
  const value = (title || fallback || "Output").trim();
  return value.length ? value : "Output";
}

function inferInterval(bars: readonly Bar[]): number {
  for (let index = bars.length - 1; index > 0; index -= 1) {
    const diff = bars[index]!.t - bars[index - 1]!.t;
    if (Number.isFinite(diff) && diff > 0) return diff;
  }
  return 60_000;
}

function displayFor(value: StudyPlotDisplayTarget | undefined): DisplaySurfaces | undefined {
  if (value === undefined) return undefined;
  return {
    pane: (value & DisplayTarget.Pane) !== 0,
    priceScale: (value & DisplayTarget.PriceScale) !== 0,
    legend: (value & DisplayTarget.StatusLine) !== 0,
    dataWindow: (value & DisplayTarget.DataWindow) !== 0,
  };
}

function scaleFor(schema: StudyPlotSchema): ScaleContribution {
  if (schema.scaleContribution === "price") return "price";
  if (schema.scaleContribution === "none") return "none";
  if (schema.type === "marker" || schema.type === "chars") return "none";
  return "auto";
}

const VALUE_RENDERS: Record<string, ValueSeriesRender> = {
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
};

function valueRender(type: string): ValueSeriesRender {
  return VALUE_RENDERS[type] ?? "line";
}

const MARKER_SHAPES: Record<string, MarkerShape> = {
  circle: "circle",
  square: "square",
  diamond: "diamond",
  cross: "cross",
  xcross: "xcross",
  flag: "flag",
  arrow_up: "arrowUp",
  arrow_down: "arrowDown",
  triangle_up: "triangleUp",
  triangle_down: "triangleDown",
  label_up: "labelUp",
  label_down: "labelDown",
  none: "none",
};

function markerShape(value: string | undefined, chars: boolean): MarkerShape | undefined {
  if (!value) return chars ? "circle" : undefined;
  return MARKER_SHAPES[value] ?? (chars ? "circle" : undefined);
}

function markerPosition(value: string | undefined): MarkerPosition {
  switch (value) {
    case "below_bar": return "belowBar";
    case "absolute": return "absolute";
    case "top": return "top";
    case "bottom": return "bottom";
    case "above_bar": return "aboveBar";
    default: return "aboveBar";
  }
}

function markerSizeName(value: number | undefined): "tiny" | "small" | "normal" | "large" | "huge" | undefined {
  if (value === undefined) return undefined;
  if (value <= 8) return "tiny";
  if (value <= 10) return "small";
  if (value <= 13) return "normal";
  if (value <= 17) return "large";
  return "huge";
}

function markerSizePixels(value: number | undefined): number | undefined {
  return value !== undefined && value > 20 ? value : undefined;
}

function textSizeName(value: number | undefined): "auto" | "tiny" | "small" | "normal" | "large" | "huge" {
  if (value === undefined || value <= 0) return "auto";
  if (value <= 8) return "tiny";
  if (value <= 10) return "small";
  if (value <= 14) return "normal";
  if (value <= 20) return "large";
  return "huge";
}

function labelStyle(value: string | undefined): "label_up" | "label_down" | "label_left" | "label_right" | "label_center" | "label_lower_left" | "label_lower_right" | "label_upper_left" | "label_upper_right" | "circle" | "square" | "diamond" | "flag" | "arrowup" | "arrowdown" | "triangleup" | "triangledown" | "cross" | "xcross" | "text_outline" | "none" {
  switch (value) {
    case "arrow_up": return "arrowup";
    case "arrow_down": return "arrowdown";
    case "triangle_up": return "triangleup";
    case "triangle_down": return "triangledown";
    default: return (value as never) ?? "label_down";
  }
}

function labelYLoc(value: string | undefined): "price" | "abovebar" | "belowbar" | "top" | "bottom" {
  if (value === "abovebar" || value === "belowbar" || value === "top" || value === "bottom") return value;
  return "price";
}

function lineStyleFromDash(dash: readonly number[] | undefined): "solid" | "dashed" | "dotted" {
  if (!dash || dash.length === 0) return "solid";
  return dash[0] !== undefined && dash[0] <= 3 ? "dotted" : "dashed";
}

function isTransparent(color: string): boolean {
  const normalized = color.trim().toLowerCase();
  if (normalized === "transparent" || normalized === "rgba(0,0,0,0)") return true;
  const hex = /^#[0-9a-f]{8}$/.exec(normalized);
  if (hex !== null && normalized.endsWith("00")) return true;
  const alpha = /rgba\([^)]*,\s*([0-9.]+)\s*\)$/.exec(normalized);
  return alpha !== null && Number(alpha[1]) === 0;
}

