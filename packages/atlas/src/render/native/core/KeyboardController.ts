/**
 * Keyboard navigation for the native renderer. It classifies keys into chart
 * intents and dispatches them to the renderer; it owns no viewport state.
 */

export interface KeyboardControllerDeps {
  /** Pan by bars. Positive moves toward the latest bar. */
  panByBars(bars: number): void;
  /** Step zoom one notch. Positive is in, right-edge anchored. */
  zoomByStep(direction: 1 | -1): void;
  /** Move the crosshair by bars, scrolling it into view. */
  stepCrosshair(delta: number): void;
  /** Jump the crosshair to a data edge. */
  jumpToEdge(edge: "first" | "last"): void;
  /** Reset the viewport and manual price scale. */
  resetView(): void;
  /** Return to the latest bars while keeping the current zoom. */
  scrollToRealtime(): void;
  /** Hide the crosshair. */
  clearCrosshair(): void;
  /** Optional first chance for drawings or other focused tools. */
  preempt?(event: KeyboardEvent): boolean;
}

export type KeyAction =
  | { kind: "pan"; bars: number }
  | { kind: "zoom"; direction: 1 | -1 }
  | { kind: "step"; delta: number }
  | { kind: "edge"; edge: "first" | "last" }
  | { kind: "reset" }
  | { kind: "realtime" }
  | { kind: "clear" };

const PAN_BARS = 10;

/** Pure keydown classification. Ctrl/Cmd chords belong to the host. */
export function keyToAction(
  event: Pick<KeyboardEvent, "key" | "shiftKey"> & {
    code?: string;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
  },
): KeyAction | null {
  if (event.ctrlKey || event.metaKey) return null;
  if (event.altKey && (event.code === "KeyR" || event.key.toLowerCase() === "r")) {
    return { kind: "reset" };
  }
  switch (event.key) {
    case "ArrowLeft":
      return event.shiftKey
        ? { kind: "pan", bars: -PAN_BARS }
        : { kind: "step", delta: -1 };
    case "ArrowRight":
      if (event.altKey && event.shiftKey) return { kind: "realtime" };
      return event.shiftKey
        ? { kind: "pan", bars: PAN_BARS }
        : { kind: "step", delta: 1 };
    case "+":
    case "=":
      return { kind: "zoom", direction: 1 };
    case "-":
    case "_":
      return { kind: "zoom", direction: -1 };
    case "Home":
      return { kind: "edge", edge: "first" };
    case "End":
      return { kind: "edge", edge: "last" };
    case "Escape":
      return { kind: "clear" };
    default:
      return null;
  }
}

export class KeyboardController {
  private target: HTMLElement | null = null;

  constructor(private readonly deps: KeyboardControllerDeps) {}

  attach(target: HTMLElement): void {
    if (this.target === target) return;
    this.detach();
    if (!target || typeof target.addEventListener !== "function") return;
    this.target = target;
    target.addEventListener("keydown", this.handleKeyDown);
  }

  detach(): void {
    this.target?.removeEventListener("keydown", this.handleKeyDown);
    this.target = null;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.deps.preempt?.(event)) {
      event.preventDefault();
      return;
    }
    const action = keyToAction(event);
    if (!action) return;
    event.preventDefault();
    switch (action.kind) {
      case "pan":
        this.deps.panByBars(action.bars);
        break;
      case "zoom":
        this.deps.zoomByStep(action.direction);
        break;
      case "step":
        this.deps.stepCrosshair(action.delta);
        break;
      case "edge":
        this.deps.jumpToEdge(action.edge);
        break;
      case "reset":
        this.deps.resetView();
        break;
      case "realtime":
        this.deps.scrollToRealtime();
        break;
      case "clear":
        this.deps.clearCrosshair();
        break;
    }
  };
}
