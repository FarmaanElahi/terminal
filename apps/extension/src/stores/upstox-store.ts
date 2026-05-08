/**
 * Reactive Zustand store mirror of `chrome.storage.local["terminal:upstox-accounts"]`.
 * Counterpart to `kite-store.ts`.
 */

import { create } from "zustand";

import {
  UPSTOX_ACCOUNTS_STORAGE_KEY,
  listAccounts,
  type UpstoxAccount,
} from "../lib/upstox-credentials.js";

interface UpstoxStoreState {
  accounts: UpstoxAccount[];
  hydrated: boolean;
  setAccountsLocal: (accounts: UpstoxAccount[]) => void;
}

export const useUpstoxStore = create<UpstoxStoreState>((set) => ({
  accounts: [],
  hydrated: false,
  setAccountsLocal: (accounts) => set({ accounts, hydrated: true }),
}));

let listenerInstalled = false;

export async function hydrateUpstoxStore(): Promise<void> {
  const accounts = await listAccounts();
  useUpstoxStore.getState().setAccountsLocal(accounts);
  if (listenerInstalled) return;
  listenerInstalled = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const change = changes[UPSTOX_ACCOUNTS_STORAGE_KEY];
    if (change === undefined) return;
    const next = Array.isArray(change.newValue) ? change.newValue : [];
    useUpstoxStore.getState().setAccountsLocal(next as UpstoxAccount[]);
  });
}
