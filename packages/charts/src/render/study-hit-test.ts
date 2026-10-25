/** Pixel-space hit-testing for generic study plots and indicator price labels. */

import { effectiveStudyConfig } from "../core/study-types.js";
import type { StudyEvaluation } from "../core/study-types.js";
import type { RenderState } from "./renderer.js";
import { resolvedStudyPriceLabels } from "./renderer.js";
import { cachedStudyRenderItems, studyBandRect, studyScaleFor } from "./study-renderer.js";
import type { StudyRenderItem } from "./study-renderer.js";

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

function indexAtOffset(state: RenderState, displayIndex: number, offset: number): number {
  return state.series.studyIndexAt(displayIndex) - Math.trunc(offset);
}

function plotValues(
  evaluation: StudyEvaluation,
  plotId: string,
  state: RenderState,
  offset = 0,
): (number | null)[] {
  const values: (number | null)[] = [];
  const output = evaluation.result.plots[plotId];
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const sourceIndex = indexAtOffset(state, index, offset);
    const value = output?.values?.[sourceIndex] ?? output?.close?.[sourceIndex];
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

  const { layout } = state;
  for (let evaluationIndex = state.studyEvaluations.length - 1; evaluationIndex >= 0; evaluationIndex -= 1) {
    const evaluation = state.studyEvaluations[evaluationIndex];
    if (!evaluation || evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = layout.panes?.find((item) => item.id === evaluation.instance.paneId && item.visible) ??
      (config.pane === "main"
        ? layout.main
        : layout.studyPanes.find((item) => item.id === evaluation.instance.id) ?? null);
    if (!pane) continue;
    if (
      point.x < (layout.plotLeft ?? 0) ||
      point.x > layout.plotRight ||
      point.y < pane.top ||
      point.y > pane.bottom
    ) continue;
    const scale = studyScaleFor(evaluation, pane, state);
    const items = cachedStudyRenderItems(state, evaluation, pane, scale);
    const ordered = [...items].sort((a, b) => b.z - a.z);
    for (const item of ordered) {
      const pad = 5;
      if (
        point.x < item.bounds.left - pad ||
        point.x > item.bounds.right + pad ||
        point.y < item.bounds.top - pad ||
        point.y > item.bounds.bottom + pad
      ) continue;
      if (!hitRenderItem(item, point)) continue;
      return {
        studyId: item.studyId,
        type: item.type,
        plotId: item.plotId,
        plotType: item.plotType,
        kind: "plot",
      };
    }
  }

  // Volume-band fallback: the band is a compact overlay and its columns can be
  // narrower than the hit-test step at high zoom. A double-click anywhere in a
  // visible band belongs to that band study before it can reach pane maximize.
  const bandPane = studyBandRect(layout);
  if (
    point.x >= (layout.plotLeft ?? 0) &&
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

function hitRenderItem(item: StudyRenderItem, point: Point): boolean {
  if (item.kind === "path") {
    for (let index = 1; index < item.points.length; index += 1) {
      const a = item.points[index - 1];
      const b = item.points[index];
      if (a && b && distanceToSegment(point, a, b) <= 5) return true;
    }
    return false;
  }
  if (item.kind === "area") return pointInPolygon(point, item.points);
  if (item.kind === "column") {
    return point.x >= item.x && point.x <= item.x + item.width &&
      point.y >= item.y && point.y <= item.y + item.height;
  }
  if (item.kind === "glyph") {
    return Math.hypot(point.x - item.x, point.y - item.y) <= item.radius + 3;
  }
  if (item.kind === "background" || item.kind === "level" || item.kind === "profile") return false;
  return Math.hypot(point.x - item.x, point.y - item.y) <= item.size + 4;
}
