/**
 * Framework-level widget state store — keyed by widget `instanceId`.
 *
 * State here survives:
 *   - Component unmount/remount (tab switch, float, dock, split)
 *   - Layout mutations (moving / resizing / removing other panes)
 *
 * State is NOT persisted — it's reconstructed from live data (quotes, cache)
 * on demand.
 *
 * Port of terminal-data/src/web/src/stores/widget-state-store.ts
 */

import { create } from "zustand";

type StateMap = Record<string, Record<string, unknown>>;

interface WidgetStateStore {
  /** instanceId → key → value */
  states: StateMap;
  set: (instanceId: string, key: string, value: unknown) => void;
  merge: (instanceId: string, patch: Record<string, unknown>) => void;
  get: (instanceId: string, key: string) => unknown;
  clear: (instanceId: string) => void;
}

export const useWidgetStateStore = create<WidgetStateStore>((set, get) => ({
  states: {},

  set: (instanceId, key, value) => {
    set((state) => ({
      states: {
        ...state.states,
        [instanceId]: { ...state.states[instanceId], [key]: value },
      },
    }));
  },

  merge: (instanceId, patch) => {
    set((state) => {
      const current = state.states[instanceId] ?? {};
      const resolved: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(patch)) {
        if (typeof val === "function") {
          resolved[key] = (val as (prev: unknown) => unknown)(current[key]);
        } else {
          resolved[key] = val;
        }
      }
      return {
        states: {
          ...state.states,
          [instanceId]: { ...current, ...resolved },
        },
      };
    });
  },

  get: (instanceId, key) => get().states[instanceId]?.[key],

  clear: (instanceId) => {
    set((state) => {
      const copy = { ...state.states };
      delete copy[instanceId];
      return { states: copy };
    });
  },
}));
