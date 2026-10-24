/**
 * Small revision-keyed caches for render items and their projections.
 * Data-space items are intentionally separate from media projections so a
 * pan/zoom or DPR change does not rebuild source data.
 */

import type { RenderRevisions, RenderViewport, ScaleRevisions } from "./render-source.js";

export class KeyedCache<T> {
  private _key: string | null = null;
  private _value: T | null = null;

  get(key: string, build: () => T): T {
    if (key !== this._key || this._value === null) {
      this._value = build();
      this._key = key;
    }
    return this._value;
  }

  clear(): void {
    this._key = null;
    this._value = null;
  }

  get key(): string | null {
    return this._key;
  }
}

export interface ItemKeyInput {
  sourceId: string;
  revisions: RenderRevisions;
  viewportFree: boolean;
  viewport?: RenderViewport;
  styleKey?: string;
}

export function itemCacheKey(input: ItemKeyInput): string {
  const theme = input.styleKey ? `|k${input.styleKey}` : "";
  const base = `${input.sourceId}|d${input.revisions.data}|s${input.revisions.style}|t${input.revisions.theme}|c${input.revisions.chartType}${theme}`;
  if (input.viewportFree || !input.viewport) return base;
  const viewport = input.viewport;
  return `${base}|v${viewport.firstBar}:${viewport.visibleCount}:${viewport.from}:${viewport.to}`;
}

export interface ProjectionKeyInput {
  itemKey: string;
  viewport: RenderViewport;
  scales: ScaleRevisions;
  layoutRevision: number;
  hpr: number;
  vpr: number;
}

export function projectionCacheKey(input: ProjectionKeyInput): string {
  return [
    input.itemKey,
    `v${input.viewport.firstBar}:${input.viewport.barSpacing}:${input.viewport.plotWidth}:${input.viewport.plotHeight}`,
    `s${input.scales.price}:${input.scales.time}`,
    `l${input.layoutRevision}`,
    `b${input.hpr}x${input.vpr}`,
  ].join("|");
}
