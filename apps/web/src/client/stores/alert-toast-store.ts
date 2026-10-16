/** Stack of on-screen alert toasts (TradingView-style). Newest first. */

import { create } from "zustand";
import type { AlertFiredEvent } from "../../server/alerts/types.js";

export interface AlertToast extends Omit<AlertFiredEvent, "type"> {
  /** Unique per toast instance (logId). */
  id: string;
}

export interface AlertNotice {
  id: string;
  kind: "update" | "cancel" | "info" | "error";
  title: string;
  message: string;
  symbol?: string;
  undo?: () => Promise<void> | void;
  edit?: () => void;
  timestamp: number;
}

const MAX_VISIBLE = 5;
const DEDUP_WINDOW_MS = 10_000;
const recentEvents = new Map<string, number>();

function isDuplicate(ev: AlertFiredEvent): boolean {
  if (ev.test === true) {
    return false;
  }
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

export interface AlertToastState {
  toasts: AlertToast[];
  notices: AlertNotice[];
  push: (ev: AlertFiredEvent) => void;
  dismiss: (id: string) => void;
  clear: () => void;
  pushNotice: (notice: Omit<AlertNotice, "id" | "timestamp">) => string;
  dismissNotice: (id: string) => void;
  clearNotices: () => void;
}

export const useAlertToastStore = create<AlertToastState>((set) => ({
  toasts: [],
  notices: [],
  push: (ev) =>
    set((s) => {
      if (s.toasts.some((t) => t.id === ev.logId)) return s;
      if (isDuplicate(ev)) return s;
      const { type: _type, ...rest } = ev;
      return { toasts: [{ ...rest, id: ev.logId }, ...s.toasts].slice(0, MAX_VISIBLE) };
    }),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
  pushNotice: (notice) => {
    const id = `notice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newNotice: AlertNotice = {
      ...notice,
      id,
      timestamp: Date.now(),
    };
    set((s) => ({
      notices: [newNotice, ...s.notices].slice(0, MAX_VISIBLE),
    }));
    return id;
  },
  dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
  clearNotices: () => set({ notices: [] }),
}));
