/**
 * Session-scoped UI state for the color-ribbon affordance.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";

interface ColorTagState {
  lastColorListId: string | null;
}

interface ColorTagActions {
  setLastColorListId: (id: string | null) => void;
}

export const useColorTagStore = create<ColorTagState & ColorTagActions>(
  (set) => ({
    lastColorListId: null,
    setLastColorListId: (id) => set({ lastColorListId: id }),
  }),
);
