/**
 * Small UI bus shared by the app header (React) and the Vela workspace (imperative).
 *
 * Vela's chrome is plain DOM, so dialogs the header owns need a store rather than
 * prop drilling through the mount boundary.
 */

import { create } from "zustand";

interface ChartUiState {
  workspacesOpen: boolean;
  keymapOpen: boolean;
  showWorkspaces: () => void;
  hideWorkspaces: () => void;
  showKeymap: () => void;
  hideKeymap: () => void;
}

export const useChartUiStore = create<ChartUiState>((set) => ({
  workspacesOpen: false,
  keymapOpen: false,
  showWorkspaces: () => set({ workspacesOpen: true, keymapOpen: false }),
  hideWorkspaces: () => set({ workspacesOpen: false }),
  showKeymap: () => set({ keymapOpen: true, workspacesOpen: false }),
  hideKeymap: () => set({ keymapOpen: false }),
}));
