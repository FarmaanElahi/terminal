/**
 * Trading Journal Zustand Client Store.
 * Connects with server journal endpoints, manages trade state, raw executions,
 * accounts, filters, and import/split actions.
 * Zero non-null assertions (!).
 */

import { create } from "zustand";
import type {
  Trade,
  TradeLeg,
  OrderSide,
  TradeStatus,
  CapitalLedgerEntry,
  CapitalLedgerEventType,
  EnrichedTradeMetrics,
  JournalCapitalSummary,
  JournalPeriodSummary,
} from "../../server/journal/types";
export type {
  Trade,
  TradeLeg,
  OrderSide,
  TradeStatus,
  CapitalLedgerEntry,
  CapitalLedgerEventType,
  EnrichedTradeMetrics,
  JournalCapitalSummary,
  JournalPeriodSummary,
};

export interface JournalAccountInfo {
  id: string;
  journalId: string;
  label: string;
  broker: string;
  brokerAccountId: string | null;
  syncStatus: string;
  lastSyncAt: string | null;
}

export interface JournalInfo {
  id: string;
  name: string;
  calcMethod: string;
  currency: string;
  timeZone: string;
}

export interface ExecutionRecord {
  id: string;
  journalAccountId: string;
  brokerTradeId: string;
  orderId?: string | null;
  symbol: string;
  exchange: string;
  assetClass: string;
  side: OrderSide;
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
  source: string;
}

export interface IngestResponse {
  success: boolean;
  insertedCount: number;
  duplicateCount: number;
  totalReceived: number;
  parseErrors: string[];
}

interface JournalStoreState {
  journal: JournalInfo | null;
  accounts: JournalAccountInfo[];
  selectedAccountId: string | null;

  trades: Trade[];
  totalTrades: number;
  tradeSymbolFilter: string;
  tradeStatusFilter: "all" | "open" | "closed";

  executions: ExecutionRecord[];
  totalExecutions: number;
  execSymbolFilter: string;
  execSideFilter: "all" | "buy" | "sell";

  loading: boolean;
  error: string | null;

  capitalSummary: JournalCapitalSummary | null;
  capitalLedger: CapitalLedgerEntry[];
  tradeMetricsMap: Record<string, EnrichedTradeMetrics>;
  selectedPeriod: string;

  // Actions
  loadJournal: () => Promise<void>;
  setSelectedAccountId: (id: string | null) => void;
  setSelectedPeriod: (period: string) => Promise<void>;
  loadCapital: (period?: string) => Promise<void>;
  addLedgerEntry: (entry: {
    eventType: CapitalLedgerEventType;
    amount: number;
    timestamp: string | number | Date;
    journalAccountId?: string | null;
    notes?: string | null;
  }) => Promise<boolean>;
  updateLedgerEntry: (
    id: string,
    entry: {
      eventType?: CapitalLedgerEventType;
      amount?: number;
      timestamp?: string | number | Date;
      journalAccountId?: string | null;
      notes?: string | null;
    },
  ) => Promise<boolean>;
  deleteLedgerEntry: (id: string) => Promise<boolean>;
  fetchTrades: (customFilters?: { symbol?: string; status?: "all" | "open" | "closed" }) => Promise<void>;
  fetchExecutions: (customFilters?: { symbol?: string; side?: "all" | "buy" | "sell" }) => Promise<void>;
  setTradeSymbolFilter: (symbol: string) => void;
  setTradeStatusFilter: (status: "all" | "open" | "closed") => void;
  setExecSymbolFilter: (symbol: string) => void;
  setExecSideFilter: (side: "all" | "buy" | "sell") => void;
  importCsv: (accountId: string, csvText: string, adapter?: string) => Promise<IngestResponse>;
  splitExecution: (
    executionId: string,
    splits: Array<{ quantity: number; customTradeId?: string; notes?: string }>,
  ) => Promise<boolean>;
  removeSplit: (executionId: string) => Promise<boolean>;
  updateAnnotation: (
    tradeKey: string,
    annotation: {
      customName?: string;
      tags?: string[];
      notes?: string;
      stopLoss?: number;
      profitTarget?: number;
    },
  ) => Promise<boolean>;
  createAccount: (label: string, broker?: string, brokerAccountId?: string) => Promise<JournalAccountInfo | null>;
  syncAccount: (accountId: string) => Promise<{
    success: boolean;
    insertedCount: number;
    duplicateCount: number;
    totalReceived: number;
    error?: string;
  }>;
  deleteAccount: (id: string) => Promise<boolean>;
  clearExecutions: (accountId?: string) => Promise<boolean>;
  recomputeTrades: () => Promise<void>;
}

export const useJournalStore = create<JournalStoreState>((set, get) => ({
  journal: null,
  accounts: [],
  selectedAccountId: null,

  capitalSummary: null,
  capitalLedger: [],
  tradeMetricsMap: {},
  selectedPeriod: "current_year",

  trades: [],
  totalTrades: 0,
  tradeSymbolFilter: "",
  tradeStatusFilter: "all",

  executions: [],
  totalExecutions: 0,
  execSymbolFilter: "",
  execSideFilter: "all",

  loading: false,
  error: null,

  loadJournal: async () => {
    set({ loading: true, error: null });
    try {
      const res = await fetch("/api/journal", { credentials: "include" });
      if (!res.ok) {
        throw new Error(`Failed to load journal: HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        journal: JournalInfo;
        accounts: JournalAccountInfo[];
      };

      const selected =
        get().selectedAccountId ?? (data.accounts.length > 0 && data.accounts[0] ? data.accounts[0].id : null);

      set({
        journal: data.journal,
        accounts: data.accounts,
        selectedAccountId: selected,
        loading: false,
      });

      // Concurrently fetch initial trades, executions & capital
      await Promise.all([get().fetchTrades(), get().fetchExecutions(), get().loadCapital()]);
    } catch (err: any) {
      set({ error: err?.message || "Failed to initialize journal", loading: false });
    }
  },

  setSelectedAccountId: (id: string | null) => {
    set({ selectedAccountId: id });
  },

  setSelectedPeriod: async (period: string) => {
    set({ selectedPeriod: period });
    await get().loadCapital(period);
  },

  loadCapital: async (period?: string) => {
    const activePeriod = period ?? get().selectedPeriod;
    try {
      const res = await fetch(`/api/journal/capital?period=${encodeURIComponent(activePeriod)}`, {
        credentials: "include",
      });
      if (res.ok) {
        const json = (await res.json()) as {
          summary: JournalCapitalSummary;
          ledger: CapitalLedgerEntry[];
          tradeMetrics: Record<string, EnrichedTradeMetrics>;
        };
        set({
          capitalSummary: json.summary,
          capitalLedger: json.ledger,
          tradeMetricsMap: json.tradeMetrics,
        });
      }
    } catch (err) {
      console.warn("[journal-store] Failed to load capital:", err);
    }
  },

  addLedgerEntry: async (entry) => {
    try {
      const res = await fetch("/api/journal/capital/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...entry,
          timestamp: new Date(entry.timestamp).toISOString(),
        }),
        credentials: "include",
      });
      if (!res.ok) return false;
      await get().loadCapital();
      return true;
    } catch (err) {
      console.warn("[journal-store] Add ledger entry error:", err);
      return false;
    }
  },

  updateLedgerEntry: async (id, entry) => {
    try {
      const res = await fetch(`/api/journal/capital/ledger/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...entry,
          timestamp: entry.timestamp ? new Date(entry.timestamp).toISOString() : undefined,
        }),
        credentials: "include",
      });
      if (!res.ok) return false;
      await get().loadCapital();
      return true;
    } catch (err) {
      console.warn("[journal-store] Update ledger entry error:", err);
      return false;
    }
  },

  deleteLedgerEntry: async (id) => {
    try {
      const res = await fetch(`/api/journal/capital/ledger/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) return false;
      await get().loadCapital();
      return true;
    } catch (err) {
      console.warn("[journal-store] Delete ledger entry error:", err);
      return false;
    }
  },

  fetchTrades: async (customFilters) => {
    const symbol = customFilters?.symbol !== undefined ? customFilters.symbol : get().tradeSymbolFilter;
    const status = customFilters?.status !== undefined ? customFilters.status : get().tradeStatusFilter;

    const params = new URLSearchParams();
    if (symbol.trim()) params.set("symbol", symbol.trim());
    if (status && status !== "all") params.set("status", status);
    params.set("limit", "100");

    try {
      const res = await fetch(`/api/journal/trades?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { trades: Trade[]; total: number };
      set({ trades: data.trades, totalTrades: data.total });
    } catch (err: any) {
      console.warn("[journal-store] Failed to fetch trades:", err);
    }
  },

  fetchExecutions: async (customFilters) => {
    const symbol = customFilters?.symbol !== undefined ? customFilters.symbol : get().execSymbolFilter;
    const side = customFilters?.side !== undefined ? customFilters.side : get().execSideFilter;

    const params = new URLSearchParams();
    if (symbol.trim()) params.set("symbol", symbol.trim());
    if (side && side !== "all") params.set("side", side);
    params.set("limit", "200");

    try {
      const res = await fetch(`/api/journal/executions?${params.toString()}`, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { executions: ExecutionRecord[]; total: number };
      set({ executions: data.executions, totalExecutions: data.total });
    } catch (err: any) {
      console.warn("[journal-store] Failed to fetch executions:", err);
    }
  },

  setTradeSymbolFilter: (symbol: string) => {
    set({ tradeSymbolFilter: symbol });
    void get().fetchTrades({ symbol });
  },

  setTradeStatusFilter: (status: "all" | "open" | "closed") => {
    set({ tradeStatusFilter: status });
    void get().fetchTrades({ status });
  },

  setExecSymbolFilter: (symbol: string) => {
    set({ execSymbolFilter: symbol });
    void get().fetchExecutions({ symbol });
  },

  setExecSideFilter: (side: "all" | "buy" | "sell") => {
    set({ execSideFilter: side });
    void get().fetchExecutions({ side });
  },

  importCsv: async (accountId: string, csvText: string, adapter = "zerodha") => {
    set({ loading: true, error: null });
    try {
      const effectiveAccountId =
        accountId && accountId !== "undefined" && accountId !== "null"
          ? accountId
          : get().selectedAccountId || get().accounts[0]?.id;

      if (!effectiveAccountId) {
        throw new Error("No journal account found. Please link or add an account first.");
      }

      const res = await fetch(`/api/journal/accounts/${encodeURIComponent(effectiveAccountId)}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText, adapter }),
        credentials: "include",
      });

      const json = (await res.json()) as IngestResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Import failed with HTTP ${res.status}`);
      }

      set({ loading: false });
      // Refresh both trades and executions
      await Promise.all([get().fetchTrades(), get().fetchExecutions()]);
      return json;
    } catch (err: any) {
      set({ loading: false, error: err?.message || "Import failed" });
      throw err;
    }
  },

  splitExecution: async (executionId, splits) => {
    try {
      const res = await fetch(`/api/journal/executions/${encodeURIComponent(executionId)}/split`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ splits }),
        credentials: "include",
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error((json as any).error || `Split failed with HTTP ${res.status}`);
      }

      await Promise.all([get().fetchTrades(), get().fetchExecutions()]);
      return true;
    } catch (err: any) {
      set({ error: err?.message || "Split operation failed" });
      throw err;
    }
  },

  removeSplit: async (executionId) => {
    try {
      const res = await fetch(`/api/journal/executions/${encodeURIComponent(executionId)}/split`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error((json as any).error || `Remove split failed with HTTP ${res.status}`);
      }

      await Promise.all([get().fetchTrades(), get().fetchExecutions()]);
      return true;
    } catch (err: any) {
      set({ error: err?.message || "Remove split failed" });
      throw err;
    }
  },

  updateAnnotation: async (tradeKey, annotation) => {
    try {
      const res = await fetch(`/api/journal/trades/${encodeURIComponent(tradeKey)}/annotation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(annotation),
        credentials: "include",
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error((json as any).error || `Annotation failed with HTTP ${res.status}`);
      }

      await get().fetchTrades();
      return true;
    } catch (err: any) {
      set({ error: err?.message || "Annotation failed" });
      throw err;
    }
  },

  createAccount: async (label, broker = "zerodha", brokerAccountId) => {
    try {
      const res = await fetch("/api/journal/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, broker, brokerAccountId }),
        credentials: "include",
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error((json as any).error || `Failed to create account (HTTP ${res.status})`);
      }
      const json = (await res.json()) as { account: JournalAccountInfo };
      set((state) => ({
        accounts: [...state.accounts, json.account],
        selectedAccountId: json.account.id,
      }));
      return json.account;
    } catch (err: any) {
      console.warn("[journal-store] Create account error:", err);
      throw err;
    }
  },

  syncAccount: async (accountId: string) => {
    set({ loading: true });
    try {
      const res = await fetch(`/api/journal/accounts/${encodeURIComponent(accountId)}/sync`, {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json()) as {
        success: boolean;
        insertedCount?: number;
        duplicateCount?: number;
        totalReceived?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Sync failed with HTTP ${res.status}`);
      }
      await Promise.all([
        get().loadJournal(),
        get().fetchTrades(),
        get().fetchExecutions(),
      ]);
      return {
        success: true,
        insertedCount: data.insertedCount ?? 0,
        duplicateCount: data.duplicateCount ?? 0,
        totalReceived: data.totalReceived ?? 0,
      };
    } catch (err: any) {
      console.warn("[journal-store] Sync account error:", err);
      return {
        success: false,
        insertedCount: 0,
        duplicateCount: 0,
        totalReceived: 0,
        error: err?.message || "Sync failed",
      };
    } finally {
      set({ loading: false });
    }
  },

  deleteAccount: async (id) => {
    try {
      const res = await fetch(`/api/journal/accounts/${encodeURIComponent(id)}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) return false;
      set((state) => {
        const remaining = state.accounts.filter((a) => a.id !== id);
        return {
          accounts: remaining,
          selectedAccountId: state.selectedAccountId === id ? (remaining[0]?.id ?? null) : state.selectedAccountId,
        };
      });
      await Promise.all([get().fetchTrades(), get().fetchExecutions()]);
      return true;
    } catch (err) {
      console.warn("[journal-store] Delete account error:", err);
      return false;
    }
  },

  clearExecutions: async (accountId?: string) => {
    set({ loading: true });
    try {
      const targetId =
        accountId || get().selectedAccountId || get().accounts[0]?.id || "default";
      const res = await fetch(`/api/journal/accounts/${encodeURIComponent(targetId)}/clear`, {
        method: "POST",
        credentials: "include",
      });

      if (!res.ok) return false;
      await Promise.all([get().fetchTrades(), get().fetchExecutions()]);
      return true;
    } catch (err) {
      console.warn("[journal-store] Clear executions error:", err);
      return false;
    } finally {
      set({ loading: false });
    }
  },

  recomputeTrades: async () => {
    set({ loading: true });
    try {
      const res = await fetch("/api/journal/recompute", {
        method: "POST",
        credentials: "include",
      });
      if (res.ok) {
        await Promise.all([get().fetchTrades(), get().loadCapital()]);
      }
    } catch (err) {
      console.warn("[journal-store] Recompute error:", err);
    } finally {
      set({ loading: false });
    }
  },
}));
