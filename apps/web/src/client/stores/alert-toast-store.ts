/** Stack of on-screen alert toasts (TradingView-style). Newest first. */

import { create } from "zustand";
import type { AlertFiredEvent } from "../../server/alerts/types.js";

export interface AlertToast extends Omit<AlertFiredEvent, "type"> {
  /** Unique per toast instance (logId). */
  id: string;
}

const MAX_VISIBLE = 5;
const DEDUP_WINDOW_MS = 10_000;
const recentEvents = new Map<string, number>();

function isDuplicate(ev: AlertFiredEvent): boolean {
  const now = Date.now();
  // Evict stale entries older than 2 * DEDUP_WINDOW_MS
  for (const [key, ts] of recentEvents.entries()) {
    if (now - ts > DEDUP_WINDOW_MS * 2) recentEvents.delete(key);
  }

  const logKey = `log:${ev.logId}`;
  const alertSymKey = `alert:${ev.alertId}:${ev.symbol}`;

  if (recentEvents.has(logKey)) return true;
  const lastAlertTime = recentEvents.get(alertSymKey);
  if (lastAlertTime && now - lastAlertTime < DEDUP_WINDOW_MS) return true;

  recentEvents.set(logKey, now);
  recentEvents.set(alertSymKey, now);
  return false;
}

interface AlertToastState {
  toasts: AlertToast[];
  push: (ev: AlertFiredEvent) => void;
  dismiss: (id: string) => void;
  clear: () => void;
}

export const useAlertToastStore = create<AlertToastState>((set) => ({
  toasts: [],
  push: (ev) =>
    set((s) => {
      if (s.toasts.some((t) => t.id === ev.logId)) return s;
      if (isDuplicate(ev)) return s;
      const { type: _type, ...rest } = ev;
      return { toasts: [{ ...rest, id: ev.logId }, ...s.toasts].slice(0, MAX_VISIBLE) };
    }),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}));
