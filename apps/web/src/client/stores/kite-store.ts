/**
 * Reactive Zustand store mirror for broker accounts and settings.
 * Synchronizes across tabs and connects with the encrypted server vault.
 * Zero plaintext secrets in localStorage.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";
import {
  addAccount as addAccountStorage,
  createAccountOnServer,
  deleteAccountOnServer,
  fetchAccountsFromServer,
  getKiteSettings,
  isTokenStale,
  KITE_ACCOUNTS_STORAGE_KEY,
  KITE_SETTINGS_STORAGE_KEY,
  listAccounts,
  removeAccount as removeAccountStorage,
  setKiteSettings,
  updateAccount as updateAccountStorage,
  updateAccountOnServer,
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
  fetchAccounts: () => Promise<void>;
  createAccountCloud: (account: {
    label: string;
    apiKey: string;
    apiSecret: string;
    broker?: string;
    isDefault?: boolean;
  }) => Promise<KiteAccount>;
  updateAccountCloud: (
    id: string,
    patch: {
      label?: string;
      apiKey?: string;
      apiSecret?: string;
      isDefault?: boolean;
    },
  ) => Promise<KiteAccount>;
  addAccount: (account: Omit<KiteAccount, "id">) => KiteAccount;
  updateAccount: (id: string, patch: Partial<Omit<KiteAccount, "id">>) => void;
  removeAccount: (id: string) => void;
  markExpired: (id: string) => void;
  setMargins: (accountId: string, available: number) => void;
}

export const useKiteStore = create<KiteStoreState>((set, get) => ({
  accounts: [],
  defaultAccountId: null,
  hydrated: false,
  marginsCache: {},

  setAccountsLocal: (accounts) => set({ accounts, hydrated: true }),

  setDefaultAccountId: (id) => {
    setKiteSettings({ defaultAccountId: id });
    set({ defaultAccountId: id });
  },

  fetchAccounts: async () => {
    try {
      const serverAccounts = await fetchAccountsFromServer();
      if (serverAccounts.length > 0) {
        set((state) => {
          const currentDef = state.defaultAccountId;
          const defaultAcc = serverAccounts.find((a) => a.isDefault) ?? serverAccounts[0];
          return {
            accounts: serverAccounts,
            defaultAccountId: currentDef && serverAccounts.some((a) => a.id === currentDef)
              ? currentDef
              : (defaultAcc?.id ?? null),
            hydrated: true,
          };
        });
      }
    } catch (err) {
      console.warn("[kite-store] failed to fetch server accounts:", err);
    }
  },

  createAccountCloud: async (account) => {
    const created = await createAccountOnServer(account);
    set((state) => ({
      accounts: [...state.accounts.filter((a) => a.id !== created.id), created],
      defaultAccountId: state.defaultAccountId ?? created.id,
    }));
    return created;
  },

  updateAccountCloud: async (id, patch) => {
    const updated = await updateAccountOnServer(id, patch);
    set((state) => ({
      accounts: state.accounts.map((a) => (a.id === id ? { ...a, ...updated } : a)),
    }));
    return updated;
  },

  addAccount: (account) => {
    // If apiKey and apiSecret provided, create encrypted cloud account in background
    if (account.apiKey && account.apiSecret) {
      void get().createAccountCloud({
        label: account.label,
        apiKey: account.apiKey,
        apiSecret: account.apiSecret,
        broker: account.broker,
        isDefault: account.isDefault,
      });
    }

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
    set((state) => ({
      accounts: state.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
  },

  removeAccount: (id) => {
    removeAccountStorage(id);
    void deleteAccountOnServer(id).catch((err) => {
      console.warn("[kite-store] failed to delete from server:", err);
    });

    set((state) => {
      const accounts = state.accounts.filter((a) => a.id !== id);
      return {
        accounts,
        defaultAccountId:
          state.defaultAccountId === id ? (accounts[0]?.id ?? null) : state.defaultAccountId,
      };
    });
  },

  markExpired: (id) => {
    updateAccountStorage(id, { expired: true });
    set((state) => ({
      accounts: state.accounts.map((a) => (a.id === id ? { ...a, ...patchExpired(a) } : a)),
    }));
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

function patchExpired(acc: KiteAccount): Partial<KiteAccount> {
  return { expired: true };
}

let listenerInstalled = false;

/**
 * Hydrates accounts from server and memory/localStorage and installs listeners.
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

  // Fetch fresh server accounts in background
  if (typeof window !== "undefined") {
    void useKiteStore.getState().fetchAccounts();
  }

  if (listenerInstalled || typeof window === "undefined") return;
  listenerInstalled = true;

  const syncAccounts = () => {
    void useKiteStore.getState().fetchAccounts();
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
