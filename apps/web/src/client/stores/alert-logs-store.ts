/**
 * Fired-alert history + unread badge. The server is the source of truth for
 * logs; "read" is a client-local watermark (per browser) so the badge survives
 * reloads without extra round-trips.
 */

import { create } from "zustand";
import type { AlertLog } from "../../server/alerts/types.js";

const READ_KEY = "terminal:alerts:lastReadTs";

function loadLastRead(): string {
  try {
    return localStorage.getItem(READ_KEY) ?? "";
  } catch {
    return "";
  }
}

function countUnread(logs: AlertLog[], lastRead: string): number {
  let n = 0;
  for (const l of logs) if (l.timestamp > lastRead) n++;
  return n;
}

interface AlertLogsState {
  logs: AlertLog[];
  lastReadTs: string;
  unreadCount: number;
  setLogs: (logs: AlertLog[]) => void;
  addLog: (log: AlertLog) => void;
  markAllRead: () => void;
}

export const useAlertLogsStore = create<AlertLogsState>((set, get) => {
  const lastReadTs = loadLastRead();
  return {
    logs: [],
    lastReadTs,
    unreadCount: 0,

    setLogs: (logs) => set({ logs, unreadCount: countUnread(logs, get().lastReadTs) }),

    addLog: (log) => {
      const cur = get().logs;
      if (cur.some((l) => l.id === log.id)) return;
      const logs = [log, ...cur].slice(0, 500);
      set({ logs, unreadCount: countUnread(logs, get().lastReadTs) });
    },

    markAllRead: () => {
      const newest = get().logs[0]?.timestamp ?? new Date().toISOString();
      try {
        localStorage.setItem(READ_KEY, newest);
      } catch {
        /* storage unavailable */
      }
      set({ lastReadTs: newest, unreadCount: 0 });
    },
  };
});
