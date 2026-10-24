/** Pure plot geometry for the generic study renderers. */

import type { NormalizedStudyPlotType, StudyPlotType } from "../core/study-types.js";
import { normalizeStudyPlotType } from "../core/study-types.js";

export interface StudyGeometryPoint {
  x: number;
  y: number;
}

export type StudyPointGlyph = "circle" | "cross" | "diamond";

export interface StudyGeometryGlyph extends StudyGeometryPoint {
  shape: StudyPointGlyph;
}

const BREAK_TYPES = new Set<NormalizedStudyPlotType>(["line-breaks", "step-breaks", "area-breaks"]);
const STEP_TYPES = new Set<NormalizedStudyPlotType>(["stepline", "step-breaks", "step-diamonds"]);
const PATH_TYPES = new Set<NormalizedStudyPlotType>([
  "line",
  "line-breaks",
  "stepline",
  "step-breaks",
  "area",
  "area-breaks",
]);

function segmentsOf(
  values: readonly (number | null)[],
  type: NormalizedStudyPlotType,
): { index: number; value: number }[][] {
  const breaks = BREAK_TYPES.has(type);
  const segments: { index: number; value: number }[][] = [];
  let current: { index: number; value: number }[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value == null || !Number.isFinite(value)) {
      if (breaks && current.length) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    current.push({ index, value });
  }
  if (current.length) segments.push(current);
  return segments;
}

/**
 * Build screen-space polyline segments. Break variants split at nulls. Plain
 * line/step/area variants keep one segment and bridge gaps by connecting the
 * surrounding valid points. Step variants emit true horizontal-then-vertical
 * geometry.
 */
export function studyPlotPath(
  values: readonly (number | null)[],
  type: StudyPlotType | NormalizedStudyPlotType,
  xFor: (index: number) => number,
  yFor: (value: number) => number,
): StudyGeometryPoint[][] {
  const normalized = normalizeStudyPlotType(type);
  if (!PATH_TYPES.has(normalized)) return [];
  const step = STEP_TYPES.has(normalized);
  return segmentsOf(values, normalized).map((segment) => {
    const points: StudyGeometryPoint[] = [];
    for (const item of segment) {
      const x = xFor(item.index);
      const y = yFor(item.value);
      if (!points.length) {
        points.push({ x, y });
        continue;
      }
      if (step) points.push({ x, y: points[points.length - 1]!.y });
      points.push({ x, y });
    }
    return points;
  });
}

/** Glyph plots never connect points with a path. */
export function studyPlotGlyphs(
  values: readonly (number | null)[],
  type: StudyPlotType | NormalizedStudyPlotType,
  xFor: (index: number) => number,
  yFor: (value: number) => number,
): StudyGeometryGlyph[] {
  const normalized = normalizeStudyPlotType(type);
  const shapes: StudyPointGlyph | null =
    normalized === "circles" ? "circle"
      : normalized === "cross" ? "cross"
        : normalized === "step-diamonds" ? "diamond"
          : null;
  if (!shapes) return [];
  const glyphs: StudyGeometryGlyph[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value == null || !Number.isFinite(value)) continue;
    glyphs.push({ x: xFor(index), y: yFor(value), shape: shapes });
  }
  return glyphs;
}

/** Area fills are split per segment for `area-breaks`; plain area bridges. */
export function studyAreaSegments(
  values: readonly (number | null)[],
  type: StudyPlotType | NormalizedStudyPlotType,
): { index: number; value: number }[][] {
  const normalized = normalizeStudyPlotType(type);
  if (normalized !== "area" && normalized !== "area-breaks") return [];
  return segmentsOf(values, normalized);
}

export function studyPlotIsStep(type: StudyPlotType | NormalizedStudyPlotType): boolean {
  return STEP_TYPES.has(normalizeStudyPlotType(type));
}

export function studyPlotHasBreaks(type: StudyPlotType | NormalizedStudyPlotType): boolean {
  return BREAK_TYPES.has(normalizeStudyPlotType(type));
}
