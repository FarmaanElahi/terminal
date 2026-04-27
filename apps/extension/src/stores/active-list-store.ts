/**
 * Tracks which screener instance the user is "currently using" — i.e.
 * which list its toolbar shows. The command palette reads from this so
 * `Cmd/Ctrl+K` can scope its add/remove operations to that list rather
 * than asking the user to pick a target every time.
 *
 * Last-write-wins. With multiple screener tabs open, the most recently
 * mounted / re-rendered one wins; that matches what the user perceives
 * as "the active list" without us needing to plumb focus tracking
 * through every widget instance.
 *
 * Session-only — no persistence. The next reload reinitialises from the
 * (also session-scoped) screener-widget mount order.
 */

import { create } from "zustand";

interface State {
  /** Screener instance id that owns the active list, or null when no
   *  screener is mounted. */
  screenerInstanceId: string | null;
  /** The list id the active screener is showing; null when nothing is
   *  selected. The palette resolves this against the prefs store to get
   *  the live `List` object. */
  listId: string | null;
}

interface Actions {
  setActive: (screenerInstanceId: string, listId: string | null) => void;
  /** Clear when the screener unmounts and was the latest contributor. */
  clearIf: (screenerInstanceId: string) => void;
}

export const useActiveListStore = create<State & Actions>((set, get) => ({
  screenerInstanceId: null,
  listId: null,
  setActive: (screenerInstanceId, listId) =>
    set({ screenerInstanceId, listId }),
  clearIf: (screenerInstanceId) => {
    if (get().screenerInstanceId === screenerInstanceId) {
      set({ screenerInstanceId: null, listId: null });
    }
  },
}));
