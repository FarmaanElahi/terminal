/**
 * Reactive Zustand store mirror of localStorage["terminal:kite-accounts"] and settings.
 * Synchronizes across tabs using window storage events and locally via custom events.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";
import {
  addAccount as addAccountStorage,
  getKiteSettings,
  isTokenStale,
  KITE_ACCOUNTS_STORAGE_KEY,
  KITE_SETTINGS_STORAGE_KEY,
  listAccounts,
  removeAccount as removeAccountStorage,
  setKiteSettings,
  updateAccount as updateAccountStorage,
  type KiteAccount,
} from "../lib/kite/kite-accounts.js";

export interface AccountMargins {
  available: number;
  fetchedAt: number;
}

interface KiteStoreState {
  accounts: KiteAccount[];
  defaultAccountId: string | null;
  hydrated: boolean;
  marginsCache: Record<string, AccountMargins>;

  // Actions
  setAccountsLocal: (accounts: KiteAccount[]) => void;
  setDefaultAccountId: (id: string | null) => void;
  addAccount: (account: Omit<KiteAccount, "id">) => KiteAccount;
  updateAccount: (id: string, patch: Partial<Omit<KiteAccount, "id">>) => void;
  removeAccount: (id: string) => void;
  markExpired: (id: string) => void;
  setMargins: (accountId: string, available: number) => void;
}

export const useKiteStore = create<KiteStoreState>((set) => ({
  accounts: [],
  defaultAccountId: null,
  hydrated: false,
  marginsCache: {},

  setAccountsLocal: (accounts) => set({ accounts, hydrated: true }),

  setDefaultAccountId: (id) => {
    setKiteSettings({ defaultAccountId: id });
    set({ defaultAccountId: id });
  },

  addAccount: (account) => {
    const created = addAccountStorage(account);
    const accounts = listAccounts();
    set((state) => ({
      accounts,
      defaultAccountId: state.defaultAccountId ?? created.id,
    }));
    return created;
  },

  updateAccount: (id, patch) => {
    updateAccountStorage(id, patch);
    set({ accounts: listAccounts() });
  },

  removeAccount: (id) => {
    removeAccountStorage(id);
    const accounts = listAccounts();
    set((state) => ({
      accounts,
      defaultAccountId: state.defaultAccountId === id ? (accounts[0]?.id ?? null) : state.defaultAccountId,
    }));
  },

  markExpired: (id) => {
    updateAccountStorage(id, { expired: true });
    set({ accounts: listAccounts() });
  },

  setMargins: (accountId, available) => {
    set((state) => ({
      marginsCache: {
        ...state.marginsCache,
        [accountId]: { available, fetchedAt: Date.now() },
      },
    }));
  },
}));

let listenerInstalled = false;

/**
 * Hydrates accounts from localStorage and installs storage/custom event listeners.
 */
export function hydrateKiteStore(): void {
  const accounts = listAccounts();
  const settings = getKiteSettings();
  const defaultAccId = settings.defaultAccountId ?? accounts[0]?.id ?? null;

  useKiteStore.setState({
    accounts,
    defaultAccountId: defaultAccId,
    hydrated: true,
  });

  if (listenerInstalled || typeof window === "undefined") return;
  listenerInstalled = true;

  const syncAccounts = () => {
    const fresh = listAccounts();
    const currentDef = useKiteStore.getState().defaultAccountId;
    useKiteStore.setState({
      accounts: fresh,
      defaultAccountId: currentDef && fresh.some((a) => a.id === currentDef)
        ? currentDef
        : (fresh[0]?.id ?? null),
    });
  };

  const syncSettings = () => {
    const s = getKiteSettings();
    if (s.defaultAccountId !== undefined) {
      useKiteStore.setState({ defaultAccountId: s.defaultAccountId });
    }
  };

  // Cross-tab storage changes
  window.addEventListener("storage", (e) => {
    if (e.key === KITE_ACCOUNTS_STORAGE_KEY) {
      syncAccounts();
    } else if (e.key === KITE_SETTINGS_STORAGE_KEY) {
      syncSettings();
    }
  });

  // Local window events
  window.addEventListener("terminal:kite-accounts-changed", syncAccounts);
  window.addEventListener("terminal:kite-settings-changed", syncSettings);
}

// Auto-hydrate on load
if (typeof window !== "undefined") {
  hydrateKiteStore();
}
