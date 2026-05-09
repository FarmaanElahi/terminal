/**
 * Imperative store driving the global Kite accounts dialog. Mirrors
 * `kite-order-dialog-store.ts`. Any widget can call
 * `useKiteAccountsDialog().show()` and the singleton
 * `<KiteAccountsDialog />` mounted at the app root opens.
 *
 * Used by the chart widget's "Login / Switch account" banner and the
 * TT broker's `kiteOpenAccountsDialog` RPC. The header still has its
 * own button — both routes call into this store.
 */

import { create } from "zustand";

interface KiteAccountsDialogStore {
  open: boolean;
  show: () => void;
  hide: () => void;
}

export const useKiteAccountsDialog = create<KiteAccountsDialogStore>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));
