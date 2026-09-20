/**
 * Tiny zustand slice for the global command palette (`Cmd/Ctrl+K`).
 *
 * The palette is a sidepanel-wide modal — any widget can call
 * `useCommandPaletteStore.getState().setOpen(true, "TICKER")` to open it
 * preseeded with a query. The keyboard shortcut listener lives in
 * `sidepanel/App.tsx`; the modal mounts there too.
 *
 * State is intentionally session-only: an open palette doesn't survive a
 * reload, and the seed query is consumed once on open. Persisting either
 * would just surprise the user.
 */

import { create } from "zustand";

interface State {
  isOpen: boolean;
  initialQuery: string;
}

interface Actions {
  setOpen: (open: boolean, initialQuery?: string) => void;
}

export const useCommandPaletteStore = create<State & Actions>((set) => ({
  isOpen: false,
  initialQuery: "",
  setOpen: (open, initialQuery = "") =>
    set({ isOpen: open, initialQuery: open ? initialQuery : "" }),
}));
