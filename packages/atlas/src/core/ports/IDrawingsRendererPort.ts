import type {
  DrawingAnchor,
  DrawingScene,
} from "../drawing/types.js";

/** Screen-space point used by drawing gestures and hit-testing. */
export interface DrawingsPoint {
  x: number;
  y: number;
}

export interface DrawingsAnchorHit {
  anchor: DrawingAnchor;
  paneId: string;
}

export interface DrawingsPointerEvent {
  phase: "anchor" | "move" | "cancel";
  point: DrawingsPoint;
  anchor: DrawingAnchor | null;
  paneId: string | null;
}

export type DrawingsPointerHandler = (event: DrawingsPointerEvent) => void;

export interface DrawingsTextEditEvent {
  id: string;
  text: string;
  action: "change" | "commit" | "cancel";
}

export type DrawingsTextEditHandler = (event: DrawingsTextEditEvent) => void;

/**
 * Renderer-owned surface for drawing presentation and gestures.
 *
 * The core DrawingController owns drawing state, tools, serialization and
 * command flow. A renderer owns projection, hit-testing, pointer acquisition,
 * inline text chrome and painting. A renderer with no drawing support simply
 * leaves this port absent.
 */
export interface IDrawingsRendererPort {
  setScene(scene: DrawingScene): void;
  setPointerHandler(handler: DrawingsPointerHandler | null): void;
  setTextEditHandler(handler: DrawingsTextEditHandler | null): void;
  anchorAt(point: DrawingsPoint): DrawingsAnchorHit | null;
  drawingAt(point: DrawingsPoint): string | null;
}
