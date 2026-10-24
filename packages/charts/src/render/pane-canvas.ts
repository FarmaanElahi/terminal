/**
 * Stage-B pane-local canvas topology. This is the T03c primitive: one base and
 * one top canvas per pane plus base/top canvases per axis side. It is not wired
 * into AtlasChart yet; stage A remains the production path until T03c lands.
 */

import { BoundCanvas } from "./bound-canvas.js";
import type { CanvasRenderingInfo } from "./bound-canvas.js";
import { InvalidationLevel } from "./invalidation.js";
import type { LayerId, LayerSnapshot, RenderTarget } from "./render-source.js";

export type PaneAxisSide = "left" | "right";

export interface PaneCanvasHosts {
  readonly paneId: string;
  readonly pane: HTMLElement;
  readonly axes?: Partial<Record<PaneAxisSide, HTMLElement>>;
}

export interface PaneCanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface PaneCanvasResize {
  readonly pane: PaneCanvasSize;
  readonly axes?: Partial<Record<PaneAxisSide, PaneCanvasSize>>;
}

interface AxisCanvases {
  readonly base: BoundCanvas;
  readonly top: BoundCanvas;
}

export class PaneCanvasStack {
  readonly paneId: string;
  readonly base: BoundCanvas;
  readonly top: BoundCanvas;
  readonly axes = new Map<PaneAxisSide, AxisCanvases>();

  constructor(hosts: PaneCanvasHosts) {
    this.paneId = hosts.paneId;
    this.base = this._create(hosts.pane, "base", false);
    this.top = this._create(hosts.pane, "top", true);
    for (const side of ["left", "right"] as const) {
      const host = hosts.axes?.[side];
      if (!host) continue;
      this.axes.set(side, {
        base: this._create(host, `${side}-base`, false),
        top: this._create(host, `${side}-top`, true),
      });
    }
  }

  /** CSS/device resize for the pane and every present axis side. */
  resize(sizes: PaneCanvasResize): boolean {
    let changed = this.base.resize(sizes.pane.width, sizes.pane.height);
    changed = this.top.resize(sizes.pane.width, sizes.pane.height) || changed;
    for (const [side, canvases] of this.axes) {
      const size = sizes.axes?.[side];
      if (!size) continue;
      changed = canvases.base.resize(size.width, size.height) || changed;
      changed = canvases.top.resize(size.width, size.height) || changed;
    }
    return changed;
  }

  clear(target: "base" | "top" | "axis-base" | "axis-top", side: PaneAxisSide = "right"): void {
    if (target === "base") {
      this.base.clear();
      return;
    }
    if (target === "top") {
      this.top.clear();
      return;
    }
    const axis = this.axes.get(side);
    if (!axis) return;
    (target === "axis-base" ? axis.base : axis.top).clear();
  }

  info(side?: PaneAxisSide): CanvasRenderingInfo {
    if (!side) return this.base.info;
    return this.axes.get(side)?.base.info ?? this.base.info;
  }

  snapshot(): ReadonlyMap<LayerId, LayerSnapshot> {
    const map = new Map<LayerId, LayerSnapshot>();
    const paneBase = `pane:${this.paneId}:base` as LayerId;
    const paneTop = `pane:${this.paneId}:top` as LayerId;
    map.set(paneBase, snapshotOf(this.base));
    map.set(paneTop, snapshotOf(this.top));
    for (const [side, canvases] of this.axes) {
      map.set(`axis:${this.paneId}:${side}:base` as LayerId, snapshotOf(canvases.base));
      map.set(`axis:${this.paneId}:${side}:top` as LayerId, snapshotOf(canvases.top));
    }
    return map;
  }

  destroy(): void {
    this.base.destroy();
    this.top.destroy();
    for (const canvases of this.axes.values()) {
      canvases.base.destroy();
      canvases.top.destroy();
    }
    this.axes.clear();
  }

  private _create(host: HTMLElement, suffix: string, top: boolean): BoundCanvas {
    const canvas = new BoundCanvas(host, {
      className: `atlas-canvas atlas-canvas--pane-${suffix}`,
    });
    canvas.canvas.style.pointerEvents = top ? "auto" : "none";
    canvas.canvas.style.zIndex = top ? "2" : "1";
    return canvas;
  }
}

function snapshotOf(canvas: BoundCanvas): LayerSnapshot {
  const info = canvas.info;
  return {
    mediaSize: { width: info.mediaWidth, height: info.mediaHeight },
    bitmapSize: { width: info.bitmapWidth, height: info.bitmapHeight },
    hpr: info.hpr,
    vpr: info.vpr,
    degraded: info.degraded,
    context: canvas.ctx,
  };
}

/** Stage-B logical targets backed by pane-local canvases. */
export function createPaneTargets(
  paneId: string,
  sides: readonly PaneAxisSide[] = ["right"],
): readonly RenderTarget[] {
  const targets: RenderTarget[] = [
    {
      id: `pane:${paneId}:base`,
      kind: "base",
      paneId,
      scaleId: null,
      side: null,
      layer: `pane:${paneId}:base`,
      clearLevel: InvalidationLevel.Light,
      channel: "data",
    },
    {
      id: `pane:${paneId}:drawings`,
      kind: "base",
      paneId,
      scaleId: null,
      side: null,
      layer: `pane:${paneId}:base`,
      clearLevel: InvalidationLevel.Light,
      channel: "drawings",
    },
    {
      id: `pane:${paneId}:top`,
      kind: "top",
      paneId,
      scaleId: null,
      side: null,
      layer: `pane:${paneId}:top`,
      clearLevel: InvalidationLevel.Cursor,
      channel: "overlay",
    },
  ];
  for (const side of sides) {
    targets.push(
      {
        id: `axis:${paneId}:${side}:base`,
        kind: "axis-base",
        paneId,
        scaleId: `${paneId}:${side}`,
        side,
        layer: `axis:${paneId}:${side}:base`,
        clearLevel: InvalidationLevel.Light,
        channel: "grid",
      },
      {
        id: `axis:${paneId}:${side}:top`,
        kind: "axis-top",
        paneId,
        scaleId: `${paneId}:${side}`,
        side,
        layer: `axis:${paneId}:${side}:top`,
        clearLevel: InvalidationLevel.Cursor,
        channel: "overlay",
      },
    );
  }
  return targets;
}
