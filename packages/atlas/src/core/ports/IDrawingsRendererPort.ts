import type {
  DrawingAnchor,
  DrawingProps,
  DrawingScene,
  DrawingStyle,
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
  phase: "anchor" | "move" | "finish" | "cancel";
  point: DrawingsPoint;
  anchor: DrawingAnchor | null;
  paneId: string | null;
}

export type DrawingsPointerHandler = (event: DrawingsPointerEvent) => void;

/** A renderer edit is deliberately plain data; it never crosses as a Drawing instance. */
export interface DrawingsPatch {
  anchors?: readonly DrawingAnchor[];
  style?: Partial<DrawingStyle>;
  /** `null` removes the optional property. */
  text?: string | null;
  glyph?: string | null;
  size?: "small" | "normal" | "large" | "huge" | null;
  props?: Partial<DrawingProps> | null;
  visible?: boolean;
  locked?: boolean;
  zOrder?: number;
  paneId?: string;
}

export interface DrawingsEditEvent {
  id: string;
  patch: DrawingsPatch;
}

export type DrawingsEditHandler = (event: DrawingsEditEvent) => void;

export type DrawingsSelectionHandler = (id: string | null) => void;

export interface DrawingsActionEvent {
  kind: "delete" | "duplicate";
  id: string;
}

export type DrawingsActionHandler = (event: DrawingsActionEvent) => void;

export interface DrawingsTextEditEvent {
  id: string;
  text: string;
  action: "open" | "change" | "commit" | "cancel";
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
  setSelectionHandler(handler: DrawingsSelectionHandler | null): void;
  setEditHandler(handler: DrawingsEditHandler | null): void;
  setActionHandler(handler: DrawingsActionHandler | null): void;
  anchorAt(point: DrawingsPoint): DrawingsAnchorHit | null;
  drawingAt(point: DrawingsPoint): string | null;
  /** Toggle the renderer-local transient measurement ruler. */
  toggleMeasure?(): boolean;
  /** Enable/disable the transparent measurement ruler mode. */
  setMeasureActive?(active: boolean): void;
  /** Notify the controller when measurement mode changes (Escape/right-click included). */
  setMeasureChangeHandler?(handler: ((active: boolean) => void) | null): void;
}
