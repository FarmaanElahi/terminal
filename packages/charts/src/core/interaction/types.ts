/**
 * Pure gesture-session and viewport snapshot types.
 *
 * No DOM, chart models, or controllers. T07b owns the reducer that consumes
 * these types; T02 owns the viewport state the snapshot mirrors.
 */

import type { GesturePoint } from "../gestures.js";

export type { GesturePoint } from "../gestures.js";

export type GesturePhase =
  | "idle"
  | "pressed"
  | "panning"
  | "axis"
  | "source"
  | "pinch"
  | "tool"
  | "box-select"
  | "tracking"
  | "kinetic"
  | "splitter";

export type GestureSurface =
  | "plot"
  | "priceAxis"
  | "timeAxis"
  | "splitter"
  | "layoutSplitter";

export type PriceScaleMode = "regular" | "percent" | "indexed-to-100" | "log";

export type PriceScaleSide = "left" | "right" | "overlay";

export type PressSelection =
  | { kind: "drawing"; id: string }
  | { kind: "study"; id: string }
  | { kind: "series"; id: string }
  | { kind: "none" };

export interface GestureModifiers {
  shift: boolean;
  /** Platform primary modifier: Meta on macOS, Control elsewhere. */
  mod: boolean;
  alt: boolean;
}

export interface TimeViewportSnapshot {
  firstBar: number;
  barSpacing: number;
  /** Derived empty-bars offset; optional because firstBar+spacing is authoritative. */
  rightOffset?: number;
  rightOffsetPct?: number | null;
  baseIndex?: number;
}

export interface PriceScaleSnapshot {
  paneId: string;
  scaleId: string;
  /** Optional descriptive metadata; restore only needs range/auto. */
  side?: PriceScaleSide;
  mode?: PriceScaleMode;
  autoScale: boolean;
  min: number;
  max: number;
}

/** Multi-pane viewport snapshot consumed by the history transaction port. */
export interface InteractionViewportSnapshot {
  time: TimeViewportSnapshot | null;
  scales: readonly PriceScaleSnapshot[];
}

/** Controller-owned transaction marker; the session never owns the port. */
export interface ViewportTransactionState {
  label: string;
  active: boolean;
}

export interface GestureSession {
  phase: GesturePhase;
  surface: GestureSurface;
  pointerId: number | null;
  downPoint: GesturePoint | null;
  /** Position at which the drag crossed the pan threshold. */
  anchorPoint: GesturePoint | null;
  lastPoint: GesturePoint | null;
  /** Result of the press-selection hit test at the down point. */
  pressSelection: PressSelection;
  modifiers: GestureModifiers;
  transaction: ViewportTransactionState | null;
  longPressTimer: number | null;
}

const NO_MODIFIERS: GestureModifiers = { shift: false, mod: false, alt: false };

/** Fresh idle session. Returns a new object on every call. */
export function createGestureSession(overrides: Partial<GestureSession> = {}): GestureSession {
  return {
    phase: "idle",
    surface: "plot",
    pointerId: null,
    downPoint: null,
    anchorPoint: null,
    lastPoint: null,
    pressSelection: { kind: "none" },
    transaction: null,
    longPressTimer: null,
    ...overrides,
    modifiers: { ...NO_MODIFIERS, ...(overrides.modifiers ?? {}) },
  };
}
