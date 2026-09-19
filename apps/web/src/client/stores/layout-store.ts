/**
 * Layout store — manages the dashboard layout.
 * Uses localStorage (not chrome.storage) since this is a web app.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface LayoutPane {
  id: string;
  type: "chart" | "screener" | "blank";
  symbol?: string;
  resolution?: string;
}

interface LayoutState {
  panes: LayoutPane[];
  activeSymbol: string;

  setActiveSymbol: (symbol: string) => void;
  addPane: (pane: LayoutPane) => void;
  removePane: (id: string) => void;
  updatePane: (id: string, updates: Partial<LayoutPane>) => void;
  setPanes: (panes: LayoutPane[]) => void;
}

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set) => ({
      panes: [{ id: "main", type: "chart", symbol: "NSE:NIFTY", resolution: "15" }],
      activeSymbol: "NSE:NIFTY",

      setActiveSymbol: (symbol) => set({ activeSymbol: symbol }),

      addPane: (pane) =>
        set((s) => ({ panes: [...s.panes, pane] })),

      removePane: (id) =>
        set((s) => ({ panes: s.panes.filter((p) => p.id !== id) })),

      updatePane: (id, updates) =>
        set((s) => ({
          panes: s.panes.map((p) =>
            p.id === id ? { ...p, ...updates } : p,
          ),
        })),

      setPanes: (panes) => set({ panes }),
    }),
    {
      name: "terminal-layout",
    },
  ),
);
