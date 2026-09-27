/**
 * JournalExecutionsWidget — Raw Executions Ledger Widget.
 * Displays raw broker fills, CSV ingestion for Zerodha Tradebook, and lot splitting.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useState, useMemo } from "react";
import {
  Upload,
  Scissors,
  RefreshCw,
  Search,
  Plus,
  Trash2,
  X,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
} from "lucide-react";
import type { WidgetProps } from "../../../types/layout.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useJournalStore, type ExecutionRecord } from "../../../stores/journal-store.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";
import { JournalSymbolCell } from "./journal-symbol-cell";
import { AddJournalAccountDialog } from "./add-journal-account-dialog";

function formatIST(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return dateStr;
  }
}

export function JournalExecutionsWidget(_props: WidgetProps): React.ReactElement {
  const {
    accounts,
    selectedAccountId,
    setSelectedAccountId,
    executions,
    totalExecutions,
    loading,
    error,
    loadJournal,
    fetchExecutions,
    importCsv,
    splitExecution,
    removeSplit,
    clearExecutions,
    syncAccount,
  } = useJournalStore();

  const [symbolSearch, setSymbolSearch] = useState("");
  const [sideFilter, setSideFilter] = useState<"all" | "buy" | "sell">("all");

  // Add Account Modal State
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Auto-dismiss sync feedback banner
  useEffect(() => {
    if (syncFeedback) {
      const timer = setTimeout(() => setSyncFeedback(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [syncFeedback]);

  // Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvInput, setCsvInput] = useState("");
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    duplicates: number;
    errors: string[];
  } | null>(null);

  // Split Modal State
  const [splitTarget, setSplitTarget] = useState<ExecutionRecord | null>(null);
  const [splitLots, setSplitLots] = useState<Array<{ quantity: string; customTradeId: string; notes: string }>>([
    { quantity: "", customTradeId: "", notes: "" },
    { quantity: "", customTradeId: "", notes: "" },
  ]);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitSubmitting, setSplitSubmitting] = useState(false);

  useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  const selectedAccount = useMemo(() => {
    return accounts.find((a) => a.id === selectedAccountId) ?? null;
  }, [accounts, selectedAccountId]);

  const handleSyncAccount = async () => {
    if (selectedAccount?.brokerAccountId) {
      setSyncing(true);
      setSyncFeedback(null);
      try {
        const res = await syncAccount(selectedAccount.id);
        if (res.success) {
          setSyncFeedback({
            type: "success",
            message: `Synced ${res.insertedCount} trade fills (${res.duplicateCount} duplicates skipped).`,
          });
        } else {
          setSyncFeedback({
            type: "error",
            message: res.error || "Sync failed",
          });
        }
      } catch (err: any) {
        setSyncFeedback({
          type: "error",
          message: err?.message || "Sync failed",
        });
      } finally {
        setSyncing(false);
      }
      return;
    }

    const linkedAccounts = accounts.filter((a) => Boolean(a.brokerAccountId));
    if (linkedAccounts.length === 0) return;

    setSyncing(true);
    setSyncFeedback(null);
    let totalNew = 0;
    let totalDups = 0;
    try {
      for (const acc of linkedAccounts) {
        const res = await syncAccount(acc.id);
        totalNew += res.insertedCount;
        totalDups += res.duplicateCount;
      }
      setSyncFeedback({
        type: "success",
        message: `Synced ${linkedAccounts.length} broker accounts: ${totalNew} new fills (${totalDups} duplicates skipped).`,
      });
    } catch (err: any) {
      setSyncFeedback({
        type: "error",
        message: err?.message || "Sync failed",
      });
    } finally {
      setSyncing(false);
    }
  };

  const filteredExecutions = useMemo(() => {
    let result = executions;
    if (selectedAccountId) {
      result = result.filter((e) => e.journalAccountId === selectedAccountId);
    }
    if (symbolSearch.trim()) {
      const q = symbolSearch.toUpperCase().trim();
      const symbolStore = useSymbolStore.getState();
      result = result.filter((e) => {
        const bare = e.symbol.includes(":") ? (e.symbol.split(":")[1] ?? e.symbol) : e.symbol;
        const meta = symbolStore.getSymbol(e.symbol) ?? symbolStore.getSymbol(bare);
        return (
          e.symbol.toUpperCase().includes(q) ||
          bare.toUpperCase().includes(q) ||
          (meta?.d && meta.d.toUpperCase().includes(q))
        );
      });
    }
    if (sideFilter !== "all") {
      result = result.filter((e) => e.side === sideFilter);
    }
    return result;
  }, [executions, selectedAccountId, symbolSearch, sideFilter]);

  const handleSymbolClick = (symbol: string) => {
    useLayoutStore.getState().updateGlobalContext({ symbol });
  };

  const handleOpenImport = () => {
    if (accounts.length === 0) {
      setShowAddAccountModal(true);
      return;
    }
    setCsvInput("");
    setImportResult(null);
    setShowImportModal(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === "string") {
        setCsvInput(text);
      }
    };
    reader.readAsText(file);
  };

  const handleDoImport = async () => {
    let accId = selectedAccountId || accounts[0]?.id;
    if (!accId) {
      await loadJournal();
      const currentStore = useJournalStore.getState();
      accId = currentStore.selectedAccountId || currentStore.accounts[0]?.id;
    }
    if (!csvInput.trim()) {
      setImportResult({ inserted: 0, duplicates: 0, errors: ["Please paste or upload CSV text"] });
      return;
    }

    const targetAccountId = accId || "default";
    setImportLoading(true);
    setImportResult(null);
    try {
      const res = await importCsv(targetAccountId, csvInput, "zerodha");
      setImportResult({
        inserted: res.insertedCount,
        duplicates: res.duplicateCount,
        errors: res.parseErrors || [],
      });
      if (res.insertedCount > 0) {
        setCsvInput("");
      }
    } catch (err: any) {
      setImportResult({
        inserted: 0,
        duplicates: 0,
        errors: [err?.message || "Import failed"],
      });
    } finally {
      setImportLoading(false);
    }
  };

  // Split Logic
  const handleOpenSplit = (exec: ExecutionRecord) => {
    setSplitTarget(exec);
    setSplitError(null);
    const half = (exec.quantity / 2).toFixed(2);
    setSplitLots([
      { quantity: half, customTradeId: "A", notes: "" },
      { quantity: (exec.quantity - parseFloat(half)).toFixed(2), customTradeId: "B", notes: "" },
    ]);
  };

  const currentSplitSum = useMemo(() => {
    return splitLots.reduce((sum, lot) => sum + (parseFloat(lot.quantity) || 0), 0);
  }, [splitLots]);

  const handleAddSplitRow = () => {
    setSplitLots((prev) => [...prev, { quantity: "", customTradeId: "", notes: "" }]);
  };

  const handleRemoveSplitRow = (index: number) => {
    setSplitLots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveSplit = async () => {
    if (!splitTarget) return;
    const targetQty = splitTarget.quantity;
    if (Math.abs(currentSplitSum - targetQty) > 0.001) {
      setSplitError(`Split sum (${currentSplitSum}) does not equal original quantity (${targetQty})`);
      return;
    }

    const payload = splitLots.map((s) => ({
      quantity: parseFloat(s.quantity),
      customTradeId: s.customTradeId.trim() || undefined,
      notes: s.notes.trim() || undefined,
    }));

    setSplitSubmitting(true);
    setSplitError(null);
    try {
      await splitExecution(splitTarget.brokerTradeId, payload);
      setSplitTarget(null);
    } catch (err: any) {
      setSplitError(err?.message || "Split failed");
    } finally {
      setSplitSubmitting(false);
    }
  };

  const handleRevertSplit = async () => {
    if (!splitTarget) return;
    setSplitSubmitting(true);
    setSplitError(null);
    try {
      await removeSplit(splitTarget.brokerTradeId);
      setSplitTarget(null);
    } catch (err: any) {
      setSplitError(err?.message || "Revert split failed");
    } finally {
      setSplitSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background text-foreground text-xs select-none">
      {/* ─── Top Bar ────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 border-b border-border bg-card/60">
        <div className="flex items-center gap-2">
          {/* Account Picker */}
          <select
            value={selectedAccountId || ""}
            onChange={(e) => setSelectedAccountId(e.target.value || null)}
            className="h-7 px-2 bg-muted/60 border border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="">All Accounts</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.label} ({acc.broker.toUpperCase()})
              </option>
            ))}
          </select>

          {/* Add Account Button */}
          <button
            onClick={() => setShowAddAccountModal(true)}
            title="Link Broker Account"
            className="flex items-center gap-1 h-7 px-2 bg-muted/60 hover:bg-muted border border-border rounded text-xs text-foreground transition-colors font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Add Account</span>
          </button>

          {/* Sync Broker Trades Button */}
          {(selectedAccount?.brokerAccountId || (!selectedAccountId && accounts.some((a) => Boolean(a.brokerAccountId)))) && (
            <button
              onClick={() => void handleSyncAccount()}
              disabled={syncing}
              title={
                selectedAccount?.lastSyncAt
                  ? `Sync today's trades from Zerodha (Last synced: ${formatIST(selectedAccount.lastSyncAt)})`
                  : "Sync today's trades from Zerodha"
              }
              className="flex items-center gap-1.5 h-7 px-2 bg-muted/60 hover:bg-muted border border-border rounded text-xs text-foreground transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin text-primary" : ""}`} />
              <span className="hidden sm:inline">Sync Now</span>
            </button>
          )}

          {/* Search Box */}
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 absolute left-2 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              placeholder="Search symbol..."
              value={symbolSearch}
              onChange={(e) => setSymbolSearch(e.target.value)}
              className="h-7 pl-7 pr-2 w-32 md:w-40 bg-muted/60 border border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-primary uppercase"
            />
          </div>

          {/* Side Filter */}
          <div className="flex items-center rounded border border-border bg-muted/40 p-0.5">
            {(["all", "buy", "sell"] as const).map((side) => (
              <button
                key={side}
                onClick={() => setSideFilter(side)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium capitalize transition-colors ${
                  sideFilter === side
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {side}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            {filteredExecutions.length} of {totalExecutions} fills
          </span>

          <button
            onClick={() => void fetchExecutions()}
            title="Refresh Executions"
            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>

          {totalExecutions > 0 && (
            <button
              onClick={() => {
                if (window.confirm("Are you sure you want to clear all executions for this account? This will reset matched trades.")) {
                  void clearExecutions(selectedAccountId || undefined);
                }
              }}
              title="Clear all executions for this account"
              className="p-1.5 rounded hover:bg-rose-500/10 text-muted-foreground hover:text-rose-500 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={handleOpenImport}
            className="flex items-center gap-1.5 h-7 px-2.5 bg-primary text-primary-foreground font-medium rounded hover:bg-primary/90 transition-colors shadow-sm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
        </div>
      </div>

      {/* ─── Sync Feedback Banner ───────────────────────────── */}
      {syncFeedback && (
        <div
          className={`flex items-center justify-between px-3 py-1.5 text-xs border-b ${
            syncFeedback.type === "success"
              ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
              : "bg-rose-500/10 text-rose-500 border-rose-500/20"
          }`}
        >
          <div className="flex items-center gap-1.5">
            {syncFeedback.type === "success" ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{syncFeedback.message}</span>
          </div>
          <button
            onClick={() => setSyncFeedback(null)}
            className="p-0.5 hover:opacity-75 transition-opacity"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ─── Executions Ledger Table ────────────────────────── */}
      <div className="flex-1 overflow-auto">
        {filteredExecutions.length === 0 ? (
          accounts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center text-muted-foreground">
              <FileSpreadsheet className="w-10 h-10 mb-2 stroke-[1.2] text-muted-foreground/50" />
              <p className="font-medium text-foreground text-sm">No Journal Account Linked</p>
              <p className="mt-1 max-w-sm text-xs">
                To start tracking and analyzing trades, link your Zerodha broker account.
              </p>
              <button
                onClick={() => setShowAddAccountModal(true)}
                className="mt-3 flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Link Broker Account</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center text-muted-foreground">
              <FileSpreadsheet className="w-10 h-10 mb-2 stroke-[1.2] text-muted-foreground/50" />
              <p className="font-medium text-foreground text-sm">No Executions Found</p>
              <p className="mt-1 max-w-sm text-xs">
                Upload a Zerodha Console Tradebook CSV or click Sync to fetch today&apos;s trade fills.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={handleOpenImport}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Tradebook CSV</span>
                </button>
                {selectedAccount?.brokerAccountId && (
                  <button
                    onClick={() => void handleSyncAccount()}
                    disabled={syncing}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-border bg-card rounded text-xs font-medium hover:bg-muted"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin text-primary" : ""}`} />
                    <span>Sync Today&apos;s Trades</span>
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur-sm border-b border-border z-10 text-[11px] text-muted-foreground font-semibold">
              <tr>
                <th className="py-2 px-3">Date / Time (IST)</th>
                <th className="py-2 px-3">Symbol</th>
                <th className="py-2 px-2 text-center">Side</th>
                <th className="py-2 px-3 text-right">Quantity</th>
                <th className="py-2 px-3 text-right">Price (₹)</th>
                <th className="py-2 px-3 text-right">Fee (₹)</th>
                <th className="py-2 px-3">Order ID</th>
                <th className="py-2 px-3">Trade ID</th>
                <th className="py-2 px-2 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {filteredExecutions.map((exec) => {
                const isBuy = exec.side === "buy";
                return (
                  <tr key={exec.id || exec.brokerTradeId} className="hover:bg-muted/40 transition-colors">
                    <td className="py-2 px-3 font-mono text-muted-foreground text-[11px] whitespace-nowrap">
                      {formatIST(exec.executedAt)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <JournalSymbolCell
                        symbol={exec.symbol}
                        onClick={() => handleSymbolClick(exec.symbol)}
                      />
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          isBuy ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-500"
                        }`}
                      >
                        {exec.side}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-medium whitespace-nowrap">
                      {exec.quantity.toLocaleString("en-IN")}
                    </td>
                    <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                      ₹{exec.price.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-muted-foreground whitespace-nowrap">
                      {exec.fee ? `₹${exec.fee.toFixed(2)}` : "—"}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      {exec.orderId || "—"}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                      {exec.brokerTradeId}
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <button
                        onClick={() => handleOpenSplit(exec)}
                        title="Split Execution Lot"
                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary transition-colors"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ─── Import CSV Modal ───────────────────────────────── */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-lg flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/40">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">Import Zerodha Console Tradebook</h3>
              </div>
              <button
                onClick={() => setShowImportModal(false)}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-muted-foreground">
                Download your tradebook CSV from Zerodha Console (Reports &gt; Tradebook), then upload or paste the contents below.
              </p>

              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Upload CSV File:
                </label>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  className="block w-full text-xs text-muted-foreground file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-medium file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Or Paste CSV Data:
                </label>
                <textarea
                  rows={6}
                  value={csvInput}
                  onChange={(e) => setCsvInput(e.target.value)}
                  placeholder="symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time&#10;FCL,INE045J01034,2026-08-05,NSE,EQ,EQ,buy,false,103,38.68,203740876,1100000033907590,2026-08-05T11:05:25"
                  className="w-full p-2 bg-muted/60 border border-border rounded font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                />
              </div>

              {importResult && (
                <div
                  className={`p-3 rounded text-xs ${
                    importResult.errors.length > 0 && importResult.inserted === 0
                      ? "bg-rose-500/10 border border-rose-500/20 text-rose-500"
                      : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-500"
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {importResult.inserted > 0 ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <AlertCircle className="w-4 h-4" />
                    )}
                    <span>
                      {importResult.inserted > 0
                        ? `Imported ${importResult.inserted} executions (${importResult.duplicates} duplicates skipped)`
                        : "Import failed"}
                    </span>
                  </div>
                  {importResult.errors.length > 0 && (
                    <ul className="mt-1 list-disc list-inside text-[11px] space-y-0.5 opacity-90">
                      {importResult.errors.slice(0, 3).map((err, idx) => (
                        <li key={idx}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-muted/20">
              <button
                onClick={() => setShowImportModal(false)}
                className="px-3 py-1.5 rounded border border-border hover:bg-muted text-xs font-medium"
              >
                Close
              </button>
              <button
                onClick={() => void handleDoImport()}
                disabled={importLoading || !csvInput.trim()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {importLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Import Trades</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Split Lot Modal ────────────────────────────────── */}
      {splitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-md flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/40">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">Split Execution Lot</h3>
              </div>
              <button
                onClick={() => setSplitTarget(null)}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {/* Target Fill Summary */}
              <div className="p-2.5 rounded bg-muted/50 border border-border space-y-1">
                <div className="flex items-center justify-between">
                  <JournalSymbolCell symbol={splitTarget.symbol} showName={true} />
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold uppercase ${
                      splitTarget.side === "buy" ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-500"
                    }`}
                  >
                    {splitTarget.side}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground font-mono text-[11px]">
                  <span>Total Quantity: {splitTarget.quantity}</span>
                  <span>Price: ₹{splitTarget.price.toFixed(2)}</span>
                </div>
              </div>

              {/* Split Lots */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>Split Portions</span>
                  <span
                    className={
                      Math.abs(currentSplitSum - splitTarget.quantity) < 0.001
                        ? "text-emerald-500 font-mono"
                        : "text-amber-500 font-mono font-bold"
                    }
                  >
                    Sum: {currentSplitSum} / {splitTarget.quantity}
                  </span>
                </div>

                {splitLots.map((lot, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="number"
                      placeholder="Qty"
                      value={lot.quantity}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitLots((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, quantity: val } : l)),
                        );
                      }}
                      className="w-24 h-7 px-2 bg-muted/60 border border-border rounded font-mono text-xs focus:ring-1 focus:ring-primary"
                    />
                    <input
                      type="text"
                      placeholder="Trade ID (opt)"
                      value={lot.customTradeId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitLots((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, customTradeId: val } : l)),
                        );
                      }}
                      className="w-24 h-7 px-2 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
                    />
                    <input
                      type="text"
                      placeholder="Notes (opt)"
                      value={lot.notes}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSplitLots((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, notes: val } : l)),
                        );
                      }}
                      className="flex-1 h-7 px-2 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
                    />
                    {splitLots.length > 2 && (
                      <button
                        onClick={() => handleRemoveSplitRow(idx)}
                        className="p-1 hover:text-rose-500 text-muted-foreground"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}

                <button
                  onClick={handleAddSplitRow}
                  className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium pt-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Split Lot</span>
                </button>
              </div>

              {splitError && (
                <div className="p-2 rounded bg-rose-500/10 border border-rose-500/20 text-rose-500 text-[11px]">
                  {splitError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/20">
              <button
                onClick={() => void handleRevertSplit()}
                disabled={splitSubmitting}
                className="text-xs text-rose-500 hover:underline font-medium"
              >
                Revert to Single Lot
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSplitTarget(null)}
                  className="px-3 py-1.5 rounded border border-border hover:bg-muted text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void handleSaveSplit()}
                  disabled={
                    splitSubmitting ||
                    Math.abs(currentSplitSum - splitTarget.quantity) > 0.001
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
                >
                  {splitSubmitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Splits</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Add Journal Account Modal ───────────────────────── */}
      <AddJournalAccountDialog
        open={showAddAccountModal}
        onClose={() => setShowAddAccountModal(false)}
      />
    </div>
  );
}
