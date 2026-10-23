/** Pixel-space hit-testing for generic study plots and indicator price labels. */

import { effectiveStudyConfig } from "../core/study-types.js";
import type { StudyEvaluation } from "../core/study-types.js";
import type { RenderState } from "./renderer.js";
import { resolvedStudyPriceLabels } from "./renderer.js";
import { createStudyScale, normalizedStudyScale, studyBandRect } from "./study-renderer.js";
import { barSlotWidth, gappedBarSlotWidth } from "./bar-width.js";
import { studyAreaSegments, studyPlotGlyphs, studyPlotPath } from "./study-plot-path.js";

export interface StudyPlotHit {
  studyId: string;
  /** Study definition type, e.g. "ema". */
  type: string;
  plotId: string;
  plotType: string;
  kind: "plot" | "price-label";
}

interface Point {
  x: number;
  y: number;
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq <= 1e-9) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (!current || !prior) continue;
    const intersects =
      current.y > point.y !== prior.y > point.y &&
      point.x < ((prior.x - current.x) * (point.y - current.y)) / (prior.y - current.y || 1e-9) + current.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function plotValues(
  evaluation: StudyEvaluation,
  plotId: string,
  state: RenderState,
): (number | null)[] {
  const values: (number | null)[] = [];
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const sourceIndex = state.series.studyIndexAt(index);
    const value = evaluation.result.plots[plotId]?.values[sourceIndex];
    values.push(value != null && Number.isFinite(value) ? value : null);
  }
  return values;
}

function hitPriceLabel(state: RenderState, point: Point): StudyPlotHit | null {
  const { plotRight, priceAxisW } = state.layout;
  const chipW = Math.max(48, priceAxisW - 10);
  for (const label of [...resolvedStudyPriceLabels(state)].reverse()) {
    if (
      point.x >= plotRight + 5 && point.x <= plotRight + 5 + chipW &&
      point.y >= label.y - 7 && point.y <= label.y + 7
    ) {
      const evaluation = state.studyEvaluations.find((item) => item.instance.id === label.studyId);
      if (!evaluation) continue;
      return {
        studyId: label.studyId,
        type: evaluation.instance.type,
        plotId: label.plotId,
        plotType: "price-label",
        kind: "price-label",
      };
    }
  }

  return null;
}

/**
 * Resolve the topmost visible study plot at a pixel point. Drawings are handled
 * by the chart controller before this function is called.
 */
export function hitTestStudyPlot(state: RenderState, point: Point): StudyPlotHit | null {
  const label = hitPriceLabel(state, point);
  if (label) return label;

  const { layout, theme, priceScale, timeScale, series, visible } = state;
  const plotLeft = layout.plotLeft ?? 0;
  const mainPane = layout.panes?.find((pane) => pane.main && pane.visible) ?? null;
  const xFor = (offset: number): number => timeScale.xForIndex(visible.from + offset);

  // Main-pane bands are painted before the price series; ordinary main and
  // separate study plots are painted later. Within each group, the last painted
  // instance/plot wins.
  const isBand = (evaluation: StudyEvaluation): boolean =>
    !evaluation.error && effectiveStudyConfig(evaluation.instance, evaluation.definition).band;
  const ordered = [...state.studyEvaluations]
    .reverse()
    .sort((a, b) => Number(isBand(a)) - Number(isBand(b)));

  for (const evaluation of ordered) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible) continue;

    const band = config.band;
    const pane = band
      ? studyBandRect(layout)
      : layout.panes?.find((item) => item.id === evaluation.instance.paneId && item.visible) ??
        (config.pane === "main"
          ? layout.main
          : layout.studyPanes.find((item) => item.id === evaluation.instance.id) ?? null);
    if (!pane) continue;
    if (point.x < plotLeft || point.x > layout.plotRight || point.y < pane.top || point.y > pane.bottom) continue;

    const isMainPane = pane === mainPane || pane === layout.main;
    const scale =
      evaluation.instance.scaleId === null
        ? normalizedStudyScale(evaluation, pane, visible, series)
        : evaluation.instance.scaleId
          ? state.paneScales?.get(evaluation.instance.scaleId) ?? createStudyScale(evaluation, pane, visible, series)
          : isMainPane
            ? priceScale
            : createStudyScale(evaluation, pane, visible, series);
    let max = 1;
    if (band) {
      for (const plot of evaluation.definition.plots) {
        if (config.plots[plot.id]?.visible === false) continue;
        for (const value of plotValues(evaluation, plot.id, state)) {
          if (value != null) max = Math.max(max, value);
        }
      }
    }
    const yFor = (value: number): number =>
      band ? pane.bottom - (Math.max(0, value) / max) * (pane.height - 2) : scale.toY(value);
    const base = band ? pane.bottom : scale.toY(0);

    for (let plotIndex = evaluation.definition.plots.length - 1; plotIndex >= 0; plotIndex -= 1) {
      const plot = evaluation.definition.plots[plotIndex];
      if (!plot) continue;
      const style = config.plots[plot.id];
      if (!style || style.visible === false) continue;
      const type = style.type;
      const values = plotValues(evaluation, plot.id, state);

      if (type === "columns" || type === "histogram") {
        const widthScale = (style.width ?? 1) / Math.max(0.5, plot.width ?? 1);
        const width = plot.slotWidth
          ? gappedBarSlotWidth(timeScale.barSpacing, plot.slotGap ?? 0)
          : barSlotWidth(timeScale.barSpacing, widthScale);
        for (let offset = 0; offset < values.length; offset += 1) {
          const value = values[offset];
          if (value == null) continue;
          const x = xFor(offset);
          const y = yFor(value);
          if (
            point.x >= x - width / 2 && point.x <= x + width / 2 &&
            point.y >= Math.min(y, base) && point.y <= Math.max(y, base)
          ) {
            return { studyId: evaluation.instance.id, type: evaluation.instance.type, plotId: plot.id, plotType: type, kind: "plot" };
          }
        }
        continue;
      }

      const glyphs = studyPlotGlyphs(values, type, xFor, yFor);
      for (const glyph of glyphs) {
        const radius = 2.5 + Math.min(1.5, (style.width ?? 1.5) * 0.4) + 3;
        if (Math.hypot(point.x - glyph.x, point.y - glyph.y) <= radius) {
          return { studyId: evaluation.instance.id, type: evaluation.instance.type, plotId: plot.id, plotType: type, kind: "plot" };
        }
      }

      const segments = studyPlotPath(values, type, xFor, yFor);
      for (const segment of segments) {
        for (let index = 1; index < segment.length; index += 1) {
          const a = segment[index - 1];
          const b = segment[index];
          if (a && b && distanceToSegment(point, a, b) <= 5) {
            return { studyId: evaluation.instance.id, type: evaluation.instance.type, plotId: plot.id, plotType: type, kind: "plot" };
          }
        }
      }

      if (type === "area" || type === "area-breaks") {
        for (const segment of studyAreaSegments(values, type)) {
          const first = segment[0];
          const last = segment[segment.length - 1];
          if (!first || !last) continue;
          const polygon: Point[] = [
            { x: xFor(first.index), y: pane.bottom },
            ...segment.map((item) => ({ x: xFor(item.index), y: yFor(item.value) })),
            { x: xFor(last.index), y: pane.bottom },
          ];
          if (pointInPolygon(point, polygon)) {
            return { studyId: evaluation.instance.id, type: evaluation.instance.type, plotId: plot.id, plotType: type, kind: "plot" };
          }
        }
      }
    }
  }

  // Volume-band fallback: the band is a compact overlay and its columns can be
  // narrower than the hit-test step at high zoom. A double-click anywhere in a
  // visible band belongs to that band study before it can reach pane maximize.
  const bandPane = studyBandRect(layout);
  if (
    point.x >= plotLeft &&
    point.x <= layout.plotRight &&
    point.y >= bandPane.top &&
    point.y <= bandPane.bottom
  ) {
    for (const evaluation of [...state.studyEvaluations].reverse()) {
      if (evaluation.error) continue;
      const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
      if (!config.visible || !config.band) continue;
      const plot = evaluation.definition.plots.find((item) => config.plots[item.id]?.visible !== false);
      if (!plot) continue;
      return {
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId: plot.id,
        plotType: config.plots[plot.id]?.type ?? plot.type,
        kind: "plot",
      };
    }
  }
  return null;
}
