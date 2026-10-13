/** Stack of on-screen alert toasts (TradingView-style). Newest first. */

import { create } from "zustand";
import type { AlertFiredEvent } from "../../server/alerts/types.js";

export interface AlertToast extends Omit<AlertFiredEvent, "type"> {
  /** Unique per toast instance (logId). */
  id: string;
}

const MAX_VISIBLE = 5;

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
      const { type: _type, ...rest } = ev;
      return { toasts: [{ ...rest, id: ev.logId }, ...s.toasts].slice(0, MAX_VISIBLE) };
    }),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}));
