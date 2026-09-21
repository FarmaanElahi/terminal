/**
 * Zustand store to control the Common Settings Dialog.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";

export type SettingsTab = "data" | "trading" | "general" | "upstox";

interface SettingsDialogState {
  open: boolean;
  activeTab: SettingsTab;

  show: (tab?: SettingsTab) => void;
  hide: () => void;
  setActiveTab: (tab: SettingsTab) => void;
}

export const useSettingsDialogStore = create<SettingsDialogState>((set) => ({
  open: false,
  activeTab: "data",

  show: (tab = "data") => set({ open: true, activeTab: tab }),
  hide: () => set({ open: false }),
  setActiveTab: (activeTab) => set({ activeTab }),
}));
