/**
 * Small typed event emitter used by the workspace lifecycle.
 *
 * Listener failures are isolated so one host listener cannot break lifecycle
 * settlement or prevent other listeners from running.
 */

import type { Unsubscribe } from "./types.js";

type StoredListener = (payload: never) => void;

export class WorkspaceEmitter<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<StoredListener>>();

  on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): Unsubscribe {
    let listeners = this.listeners.get(event);
    if (!listeners) {
      listeners = new Set<StoredListener>();
      this.listeners.set(event, listeners);
    }
    const stored = listener as unknown as StoredListener;
    listeners.add(stored);
    return () => {
      const current = this.listeners.get(event);
      if (!current) return;
      current.delete(stored);
      if (current.size === 0) this.listeners.delete(event);
    };
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const listeners = this.listeners.get(event);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      try {
        (listener as unknown as (value: Events[K]) => void)(payload);
      } catch (error) {
        reportListenerFailure(event, error);
      }
    }
  }

  listenerCount(event?: keyof Events): number {
    if (event !== undefined) return this.listeners.get(event)?.size ?? 0;
    let total = 0;
    for (const listeners of this.listeners.values()) total += listeners.size;
    return total;
  }

  clear(): void {
    this.listeners.clear();
  }
}

function reportListenerFailure(event: PropertyKey, error: unknown): void {
  if (typeof console === "undefined" || typeof console.error !== "function") return;
  console.error(`[atlas-workspace] listener for "${String(event)}" failed.`, error);
}
