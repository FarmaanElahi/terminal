/**
 * Session-only ring buffer of alert fires. The Logs tab in the alerts
 * widget reads from here.
 *
 * Not persisted to prefs.json — alert logs are noisy, and surviving
 * reloads isn't worth the disk churn. If the user wants long-term
 * tracking, the in-app toast + chrome.notifications path covers that
 * already.
 */

import type { AlertLog } from "@terminal/shared";
import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

const MAX_LOGS = 200;

interface State {
  logs: AlertLog[];
}

interface Actions {
  /** Append a new log. Returns the assigned id. */
  push: (input: Omit<AlertLog, "id" | "timestamp">) => string;
  /** Mark a single log read. */
  markRead: (id: string) => void;
  /** Mark every log read — used by the "clear" affordance. */
  markAllRead: () => void;
  /** Drop everything (testing / "clear logs" button). */
  clear: () => void;
}

export const useAlertLogsStore = create<State & Actions>((set) => ({
  logs: [],
  push: (input) => {
    const id = uuidv4().slice(0, 8);
    const log: AlertLog = {
      id,
      timestamp: new Date().toISOString(),
      read: false,
      ...input,
    };
    set((state) => ({
      // Newest first; clamp to MAX_LOGS so the Logs tab never grows
      // unbounded during a long session.
      logs: [log, ...state.logs].slice(0, MAX_LOGS),
    }));
    return id;
  },
  markRead: (id) => {
    set((state) => ({
      logs: state.logs.map((l) => (l.id === id ? { ...l, read: true } : l)),
    }));
  },
  markAllRead: () => {
    set((state) => ({
      logs: state.logs.map((l) => (l.read ? l : { ...l, read: true })),
    }));
  },
  clear: () => set({ logs: [] }),
}));
