/**
 * Registry-driven keyboard controller.
 *
 * Matches keys through `core/shortcuts.ts`, enforces the focus/input guard,
 * runs the 1-bar arrow repeat and the Mod+Arrow zoom, and delegates the Escape
 * ladder to AtlasChart. Drawing-move keys stay deferred until T08.
 */

import { isTypingTarget, matchShortcut, shortcutFromEvent } from "../shortcuts.js";
import type { ShortcutDefinition, ShortcutEventLike, TypingTargetLike } from "../shortcuts.js";

export interface KeyboardInput extends ShortcutEventLike {
  target?: TypingTargetLike | null;
  defaultPrevented?: boolean;
  repeat?: boolean;
  preventDefault?: () => void;
}

export interface KeyboardHost {
  usable(): boolean;
  /** Focus must be on the chart host or the document body. */
  activeElementAllowed(): boolean;
  panBars(bars: number): void;
  zoom(direction: 1 | -1): void;
  moveCrosshair(dx: number, dy: number): void;
  cancel(): void;
  activateTool(toolId: string): void;
  undo(): void;
  redo(): void;
  deleteSelection(): void;
  placeAnchor(): void;
  announce(): void;
  resetView(): void;
  fitContent(): void;
}

export interface KeyboardOptions {
  definitions?: readonly ShortcutDefinition[];
  setTimeoutFn?: (fn: () => void, ms: number) => unknown;
  clearTimeoutFn?: (handle: unknown) => void;
}

interface HeldPan {
  direction: 1 | -1;
}

export class KeyboardController {
  private readonly host: KeyboardHost;
  private readonly definitions: readonly ShortcutDefinition[] | undefined;
  private readonly setTimeoutFn: (fn: () => void, ms: number) => unknown;
  private readonly clearTimeoutFn: (handle: unknown) => void;
  private held: HeldPan | null = null;
  private timer: unknown = null;

  constructor(host: KeyboardHost, options: KeyboardOptions = {}) {
    this.host = host;
    this.definitions = options.definitions;
    this.setTimeoutFn = options.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  handleKeyDown(event: KeyboardInput): boolean {
    if (event.defaultPrevented) return false;
    if (event.target && isTypingTarget(event.target)) return false;
    if (!this.host.usable() || !this.host.activeElementAllowed()) return false;
    if (event.repeat) return false;

    const definition = matchShortcut(event, {
      scope: "chart",
      typing: false,
      ...(this.definitions ? { definitions: this.definitions } : {}),
    });
    if (!definition) return false;

    const chord = shortcutFromEvent(event);
    const handled = this._dispatch(definition.id, chord);
    if (handled) event.preventDefault?.();
    return handled;
  }

  handleKeyUp(event: KeyboardInput): boolean {
    if (!this.held) return false;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
    this.cancelRepeat();
    return true;
  }

  cancelRepeat(): void {
    this.held = null;
    if (this.timer !== null) {
      this.clearTimeoutFn(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.cancelRepeat();
  }

  private _dispatch(id: string, chord: string): boolean {
    switch (id) {
      case "edit.undo":
        this.host.undo();
        return true;
      case "edit.redo":
        this.host.redo();
        return true;
      case "chart.pan-left":
        this._startPan(-1);
        return true;
      case "chart.pan-right":
        this._startPan(1);
        return true;
      case "chart.zoom-in":
        this.host.zoom(1);
        return true;
      case "chart.zoom-out":
        this.host.zoom(-1);
        return true;
      case "chart.reset-view":
        this.host.resetView();
        return true;
      case "chart.fit-content":
        this.host.fitContent();
        return true;
      case "tool.cursor":
        this.host.activateTool("cursor");
        return true;
      case "drawing.delete":
        this.host.deleteSelection();
        return true;
      case "a11y.place-anchor":
        this.host.placeAnchor();
        return true;
      case "a11y.announce":
        this.host.announce();
        return true;
      case "a11y.cancel":
        this.cancelRepeat();
        this.host.cancel();
        return true;
      case "a11y.inspect-bars": {
        if (chord.endsWith("arrowleft")) this.host.moveCrosshair(-1, 0);
        else if (chord.endsWith("arrowright")) this.host.moveCrosshair(1, 0);
        else if (chord.endsWith("arrowup")) this.host.moveCrosshair(0, -8);
        else if (chord.endsWith("arrowdown")) this.host.moveCrosshair(0, 8);
        else return false;
        return true;
      }
      default:
        if (id.startsWith("tool.")) {
          this.host.activateTool(id.slice("tool.".length));
          return true;
        }
        return false;
    }
  }

  private _startPan(direction: 1 | -1): void {
    this.cancelRepeat();
    this.held = { direction };
    this.host.panBars(direction);
    this._schedule(300);
  }

  private _schedule(delayMs: number): void {
    this.timer = this.setTimeoutFn(() => {
      this.timer = null;
      if (!this.held) return;
      this.host.panBars(this.held.direction);
      this._schedule(100);
    }, delayMs);
  }
}
