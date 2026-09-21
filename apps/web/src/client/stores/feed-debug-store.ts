/**
 * Feed Debug Store — Manages telemetry events and live diagnostics for the Upstox feed.
 * Bridges WsChartTransport debug events with the UI and prefs store.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";
import type { FeedDebugEvent } from "../../server/feed/feed-protocol";
import { WsChartTransport } from "../chart/ws-chart-transport";
import { usePrefsStore } from "./prefs-store";

const MAX_DEBUG_EVENTS = 500;

export interface FeedDebugStore {
  events: FeedDebugEvent[];
  enabled: boolean;
  addEvent: (event: FeedDebugEvent) => void;
  addEvents: (events: FeedDebugEvent[]) => void;
  clearEvents: () => void;
  setEnabled: (enabled: boolean) => void;
}

export const useFeedDebugStore = create<FeedDebugStore>((set, get) => {
  const initialEnabled = Boolean(
    usePrefsStore.getState().settings.feedDebugEventsEnabled,
  );

  return {
    events: [],
    enabled: initialEnabled,

    addEvent: (event: FeedDebugEvent) => {
      set((state) => {
        // Prevent duplicate IDs if replayed
        if (state.events.some((e) => e.id === event.id)) {
          return state;
        }
        const next = [event, ...state.events];
        return {
          events: next.length > MAX_DEBUG_EVENTS ? next.slice(0, MAX_DEBUG_EVENTS) : next,
        };
      });
    },

    addEvents: (newEvents: FeedDebugEvent[]) => {
      set((state) => {
        const existingIds = new Set(state.events.map((e) => e.id));
        const filteredNew = newEvents.filter((e) => !existingIds.has(e.id));
        if (filteredNew.length === 0) return state;

        // Sort descending by timestamp (newest first)
        const combined = [...filteredNew, ...state.events].sort((a, b) => b.ts - a.ts);
        return {
          events: combined.length > MAX_DEBUG_EVENTS ? combined.slice(0, MAX_DEBUG_EVENTS) : combined,
        };
      });
    },

    clearEvents: () => set({ events: [] }),

    setEnabled: (enabled: boolean) => {
      set({ enabled });
      usePrefsStore.getState().updateSettings({ feedDebugEventsEnabled: enabled });
      WsChartTransport.getInstance().setDebugEnabled(enabled);
    },
  };
});

// Subscribe to WsChartTransport events
if (typeof window !== "undefined") {
  const transport = WsChartTransport.getInstance();

  // If enabled initially in prefs, configure transport
  const initialPref = Boolean(usePrefsStore.getState().settings.feedDebugEventsEnabled);
  if (initialPref) {
    transport.setDebugEnabled(true);
  }

  transport.subscribeDebug((event: FeedDebugEvent) => {
    useFeedDebugStore.getState().addEvent(event);
  });

  // Keep in sync with prefs store updates
  usePrefsStore.subscribe((state, prevState) => {
    const nextEnabled = Boolean(state.settings.feedDebugEventsEnabled);
    const prevEnabled = Boolean(prevState.settings.feedDebugEventsEnabled);
    if (nextEnabled !== prevEnabled) {
      if (useFeedDebugStore.getState().enabled !== nextEnabled) {
        useFeedDebugStore.setState({ enabled: nextEnabled });
      }
      transport.setDebugEnabled(nextEnabled);
    }
  });
}
