/**
 * Tracks which screener instance the user is currently using.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";

interface State {
  screenerInstanceId: string | null;
  listId: string | null;
}

interface Actions {
  setActive: (screenerInstanceId: string, listId: string | null) => void;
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
