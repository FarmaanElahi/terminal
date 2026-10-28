/** Typed chart events. Controls and the orchestrator publish through this. */

import type {
  AtlasTheme,
  Bar,
  DrawingRecord,
  PaneState,
  ReplayState,
} from "../types.js";
import type { IndicatorStatus } from "../ports/IChartRenderer.js";
import type { NativeIndicatorOutput } from "../indicator/NativeIndicator.js";
import type { EngineAlert, EngineWarning } from "../ports/ScriptingEngine.js";

export type Unsubscribe = () => void;

export interface AtlasEventMap {
  ready: { bars: readonly Bar[] };
  destroy: Record<string, never>;
  error: { error: Error };
  "bars:loaded": { bars: readonly Bar[] };
  "theme:changed": { theme: AtlasTheme };
  "tool:changed": { tool: string };
  "measure:changed": { active: boolean };
  "panes:changed": { panes: readonly PaneState[] };
  "drawings:changed": { drawings: readonly DrawingRecord[] };
  "replay:changed": { state: ReplayState };
  "indicator:added": { id: string; type: string };
  "indicator:removed": { id: string };
  "indicator:inputs": { id: string };
  "indicator:output": { id: string; output: NativeIndicatorOutput };
  "indicator:data": { id: string; data: unknown };
  "indicator:status": { id: string; status: IndicatorStatus };
  "indicator:warning": { id: string; warning: EngineWarning };
  "indicator:alert": { id: string; alert: EngineAlert };
}

type Listener<T> = (payload: T) => void;

export class AtlasEmitter<T extends object> {
  private readonly listeners = new Map<keyof T, Set<Listener<unknown>>>();

  on<K extends keyof T>(event: K, listener: Listener<T[K]>): Unsubscribe {
    const set = this.listeners.get(event) ?? new Set<Listener<unknown>>();
    set.add(listener as Listener<unknown>);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener as Listener<unknown>);
      if (set.size === 0) this.listeners.delete(event);
    };
  }

  emit<K extends keyof T>(event: K, payload: T[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch {
        // A host listener must never break the engine's frame or lifecycle.
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
