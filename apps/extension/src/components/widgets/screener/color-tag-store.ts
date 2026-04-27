/**
 * Session-scoped UI state for the color-ribbon affordance.
 *
 * The "last-used color list" is what a single click on the ribbon toggles
 * the symbol into/out of — i.e. it's the *current paint* in the analogy. We
 * intentionally don't persist this across reloads: the ribbon defaults back
 * to "no color selected" each session, prompting the user to right-click and
 * pick one. That matches terminal-data's behaviour and avoids the surprise
 * of a click adding a symbol to a list the user forgot they had selected
 * three days ago.
 *
 * Color *lists themselves* remain persistent in `prefs-store`; only the
 * "what does a single click do" pointer is here.
 */

import { create } from "zustand";

interface ColorTagState {
  /** Id of the most recently activated color list, or null = none picked. */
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
