/** Cursor resolution from the current gesture/hover state. */

import type { GesturePhase, GestureSurface } from "./types.js";

export type CursorToken =
  | "crosshair"
  | "default"
  | "pointer"
  | "grab"
  | "grabbing"
  | "move"
  | "ns-resize"
  | "ew-resize"
  | "text"
  | "eraser"
  | "zoom-in"
  | "none";

export interface CursorInput {
  phase: GesturePhase;
  surface: GestureSurface;
  /** Axis under the pointer or currently being dragged. */
  axis: "price" | "time" | null;
  overSelectableSource: boolean;
  overHandle: boolean;
  alertTrash: boolean;
  toolIsCursor: boolean;
  /** Touch/replay tracking modes hide the cursor. */
  tracking: boolean;
  /** Pointer is over an engine pane splitter. */
  overSplitter?: boolean;
}

export function resolveCursor(input: CursorInput): CursorToken {
  if (input.tracking) return "none";
  if (input.phase === "pinch") return "none";
  if (input.phase === "kinetic") return "grabbing";
  if (input.phase === "splitter") return "ns-resize";
  if (input.overSplitter) return "ns-resize";

  if (input.phase === "panning" || input.phase === "source") {
    return input.axis === "price"
      ? "ns-resize"
      : input.axis === "time"
        ? "ew-resize"
        : "grabbing";
  }
  if (input.phase === "axis") {
    return input.axis === "time" ? "ew-resize" : "ns-resize";
  }
  if (input.axis === "price") return "ns-resize";
  if (input.axis === "time") return "ew-resize";

  if (input.alertTrash) return "pointer";
  if (!input.toolIsCursor) return "crosshair";
  if (input.overHandle) return "default";
  if (input.overSelectableSource) return "move";
  return "crosshair";
}
