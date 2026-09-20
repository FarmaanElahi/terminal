/**
 * Reactive Zustand store mirror of `chrome.storage.local["terminal:kite-accounts"]`.
 *
 * The sidepanel reads accounts via this store; mutations go through
 * `apps/extension/src/lib/kite-credentials.ts` so the SW's
 * `chrome.storage.onChanged` listener stays the single source of truth.
 *
 * Hydrate by calling `hydrateKiteStore()` once during app boot (see
 * `App.tsx` / `Shell.tsx`).
 */

import { create } from "zustand";

import {
  KITE_ACCOUNTS_STORAGE_KEY,
  listAccounts,
  type KiteAccount,
} from "../lib/kite-credentials.js";

interface KiteStoreState {
  accounts: KiteAccount[];
  hydrated: boolean;
  setAccountsLocal: (accounts: KiteAccount[]) => void;
}

export const useKiteStore = create<KiteStoreState>((set) => ({
  accounts: [],
  hydrated: false,
  setAccountsLocal: (accounts) => set({ accounts, hydrated: true }),
}));

let listenerInstalled = false;

/** Idempotent — safe to call from multiple boot points. */
export async function hydrateKiteStore(): Promise<void> {
  const accounts = await listAccounts();
  useKiteStore.getState().setAccountsLocal(accounts);
  if (listenerInstalled) return;
  listenerInstalled = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const change = changes[KITE_ACCOUNTS_STORAGE_KEY];
    if (change === undefined) return;
    const next = Array.isArray(change.newValue) ? change.newValue : [];
    useKiteStore.getState().setAccountsLocal(next as KiteAccount[]);
  });
}
