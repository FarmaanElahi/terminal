/**
 * Ownership envelope for a drawing: pane, numeric z-order, group ancestry,
 * owner, revision, geometry items, and hit testing.
 *
 * This is a core-only seam. It does not read the chart, canvas, or renderer; the
 * caller supplies a pane-local projection.
 */

import type { Drawing, DrawingOwner } from "./types.js";
import {
  buildDrawingGeometry,
  hitTestDrawingGeometry,
  type DrawingGeometry,
  type DrawingGeometryOptions,
  type DrawingHit,
  type DrawingHitOptions,
  type DrawingPrimitive,
  type DrawingProjection,
} from "./drawing-geometry.js";

export const DRAWING_Z_ORDER_BLOCK = 10_000;
export const DRAWING_Z_ORDER_STEP = 0.001;

export interface DrawingZOrderItem {
  id: string;
  paneId?: string;
  zOrder?: number;
}

export interface DrawingGroup {
  id: string;
  parentGroupId?: string | null;
  paneId?: string;
  zOrder?: number;
}

export interface DrawingSourceOptions {
  paneId?: string;
  zOrder?: number;
  groupId?: string | null;
  parentGroupId?: string | null;
  owner?: DrawingOwner;
  revision?: number;
}

export interface DrawingSourceRecord {
  drawing: Drawing;
  paneId: string;
  zOrder: number;
  groupId: string | null;
  parentGroupId: string | null;
  owner: DrawingOwner;
  revision: number;
}

export class DrawingSource {
  readonly drawing: Drawing;
  readonly id: string;
  readonly paneId: string;
  readonly zOrder: number;
  readonly groupId: string | null;
  readonly parentGroupId: string | null;
  readonly owner: DrawingOwner;
  readonly revision: number;

  constructor(drawing: Drawing, options: DrawingSourceOptions = {}) {
    this.drawing = drawing;
    this.id = drawing.id;
    this.paneId = options.paneId ?? drawing.paneId ?? "main";
    this.zOrder = roundDrawingZOrder(options.zOrder ?? drawing.zOrder ?? DRAWING_Z_ORDER_BLOCK);
    this.groupId = options.groupId ?? drawing.groupId ?? null;
    this.parentGroupId = options.parentGroupId ?? drawing.parentGroupId ?? null;
    this.owner = options.owner ?? drawing.owner ?? "user";
    this.revision = options.revision ?? 0;
  }

  geometry(projection: DrawingProjection, options: DrawingGeometryOptions = {}): DrawingGeometry {
    return buildDrawingGeometry(this.asDrawing(), projection, {
      ...options,
      revision: options.revision ?? this.revision,
    });
  }

  /** Paint items derived from the same geometry consumed by hit testing. */
  items(projection: DrawingProjection, options: DrawingGeometryOptions = {}): readonly DrawingPrimitive[] {
    return this.geometry(projection, options).primitives;
  }

  hitTest(
    projection: DrawingProjection,
    point: { x: number; y: number },
    options: DrawingHitOptions = {},
  ): DrawingHit | null {
    return hitTestDrawingGeometry(this.geometry(projection), point, options);
  }

  toRecord(): DrawingSourceRecord {
    return {
      drawing: this.drawing,
      paneId: this.paneId,
      zOrder: this.zOrder,
      groupId: this.groupId,
      parentGroupId: this.parentGroupId,
      owner: this.owner,
      revision: this.revision,
    };
  }

  private asDrawing(): Drawing {
    return {
      ...this.drawing,
      paneId: this.paneId,
      zOrder: this.zOrder,
      groupId: this.groupId ?? undefined,
      parentGroupId: this.parentGroupId ?? undefined,
      owner: this.owner,
    };
  }
}

export function createDrawingSource(
  drawing: Drawing,
  options: DrawingSourceOptions = {},
): DrawingSource {
  return new DrawingSource(drawing, options);
}

/** Build z-order-aware sources; missing z-order falls back to array position. */
export function createDrawingSources(drawings: readonly Drawing[]): DrawingSource[] {
  return sortDrawingSources(
    drawings.map((drawing, index) =>
      new DrawingSource(drawing, {
        zOrder: drawing.zOrder ?? index + 1,
      }),
    ),
  );
}

export function roundDrawingZOrder(value: number): number {
  return Math.round(value / DRAWING_Z_ORDER_STEP) * DRAWING_Z_ORDER_STEP;
}

export function drawingPaneId(item: { paneId?: string }): string {
  return item.paneId ?? "main";
}

export function compareDrawingZOrder(
  a: DrawingZOrderItem,
  b: DrawingZOrderItem,
): number {
  const pane = drawingPaneId(a).localeCompare(drawingPaneId(b));
  if (pane !== 0) return pane;
  const az = Number.isFinite(a.zOrder) ? a.zOrder! : 0;
  const bz = Number.isFinite(b.zOrder) ? b.zOrder! : 0;
  if (az !== bz) return az - bz;
  return a.id.localeCompare(b.id);
}

/**
 * Sort by pane, z-order, then id. Missing z-orders fall back to the incoming
 * array index so legacy documents remain deterministic.
 */
export function sortDrawingZOrder<T extends DrawingZOrderItem>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      pane: drawingPaneId(item),
      z: Number.isFinite(item.zOrder) ? item.zOrder! : index,
    }))
    .sort((a, b) => {
      const pane = a.pane.localeCompare(b.pane);
      if (pane !== 0) return pane;
      if (a.z !== b.z) return a.z - b.z;
      return a.item.id.localeCompare(b.item.id);
    })
    .map((entry) => entry.item);
}

/**
 * Normalize z-orders into 10,000 blocks with 0.001 precision. Grouped by pane;
 * the input order is used as the fallback for missing values.
 */
export function normalizeDrawingZOrder<T extends DrawingZOrderItem>(
  items: readonly T[],
): T[] {
  const sorted = sortDrawingZOrder(items);
  let currentPane = "";
  let next = 0;
  return sorted.map((item) => {
    const pane = drawingPaneId(item);
    if (pane !== currentPane) {
      currentPane = pane;
      next = 0;
    }
    next += DRAWING_Z_ORDER_BLOCK;
    return { ...item, zOrder: roundDrawingZOrder(next) };
  });
}

/** Allocate the next numeric z-order above the current visible sources. */
export function nextDrawingZOrder(
  items: readonly DrawingZOrderItem[],
  paneId = "main",
): number {
  const values = items
    .filter((item) => drawingPaneId(item) === paneId)
    .map((item) => item.zOrder)
    .filter((value): value is number => Number.isFinite(value));
  const max = values.length ? Math.max(...values) : 0;
  return roundDrawingZOrder(max + DRAWING_Z_ORDER_BLOCK);
}

/**
 * Return a fractional z-order strictly between two values. Returns null when
 * the gap is too small; callers should normalize and retry.
 */
export function zOrderBetween(before: number, after: number): number | null {
  if (!Number.isFinite(before) || !Number.isFinite(after) || after - before <= DRAWING_Z_ORDER_STEP) {
    return null;
  }
  const candidate = roundDrawingZOrder(before + (after - before) / 2);
  return candidate > before && candidate < after ? candidate : null;
}

export function sortDrawingSources<T extends { paneId: string; zOrder: number; id: string }>(
  sources: readonly T[],
): T[] {
  return [...sources].sort((a, b) => compareDrawingZOrder(a, b));
}

export function groupParentId(
  source: Pick<DrawingSource, "groupId">,
  groups: ReadonlyMap<string, DrawingGroup>,
): string | null {
  if (!source.groupId) return null;
  return groups.get(source.groupId)?.parentGroupId ?? null;
}
