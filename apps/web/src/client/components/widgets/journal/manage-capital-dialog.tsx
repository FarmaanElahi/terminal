/**
 * ManageCapitalDialog — Modal to view and record capital events (Initial Balance, Deposits, Withdrawals, Charges).
 * Backed by journal_capital_ledger in D1.
 * Zero non-null assertions (!).
 */

import React, { useState } from "react";
import {
  X,
  Wallet,
  Plus,
  Trash2,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Receipt,
  Scale,
  Calendar,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import { useJournalStore, type CapitalLedgerEventType } from "../../../stores/journal-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function ManageCapitalDialog({ open, onClose }: Props): React.ReactElement | null {
  const { capitalSummary, capitalLedger, accounts, addLedgerEntry, deleteLedgerEntry } = useJournalStore();
  const privacyMode = usePrefsStore((s) => s.settings.journalPrivacyMode ?? false);

  const [eventType, setEventType] = useState<CapitalLedgerEventType>("deposit");
  const [amount, setAmount] = useState<string>("");
  const [date, setDate] = useState<string>(new Date().toISOString().split("T")[0] || "");
  const [journalAccountId, setJournalAccountId] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount)) {
      setError("Please enter a valid amount");
      return;
    }

    if (eventType !== "carried_forward_pnl" && parsedAmount <= 0) {
      setError("Please enter a valid amount greater than 0");
      return;
    }

    if (eventType === "carried_forward_pnl" && parsedAmount === 0) {
      setError("Carried-forward P&L amount cannot be zero");
      return;
    }

    if (!date) {
      setError("Please select a date");
      return;
    }

    setSubmitting(true);
    try {
      const success = await addLedgerEntry({
        eventType,
        amount: parsedAmount,
        timestamp: new Date(date + "T12:00:00Z").toISOString(),
        journalAccountId: journalAccountId ? journalAccountId : null,
        notes: notes.trim() ? notes.trim() : null,
      });

      if (!success) {
        setError("Failed to add capital event. Please try again.");
      } else {
        setAmount("");
        setNotes("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this capital entry?")) return;
    setDeletingId(id);
    try {
      await deleteLedgerEntry(id);
    } finally {
      setDeletingId(null);
    }
  };

  const getEventBadge = (type: CapitalLedgerEventType, amt?: number) => {
    switch (type) {
      case "initial_balance":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">
            <Scale className="w-3 h-3" /> Initial Balance
          </span>
        );
      case "deposit":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <ArrowDownLeft className="w-3 h-3" /> Deposit (+)
          </span>
        );
      case "withdrawal":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30">
            <ArrowUpRight className="w-3 h-3" /> Withdrawal (-)
          </span>
        );
      case "charges":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Receipt className="w-3 h-3" /> Charges / Fees (-)
          </span>
        );
      case "carried_forward_pnl":
        if (amt !== undefined && amt < 0) {
          return (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30">
              <TrendingDown className="w-3 h-3" /> CF Loss (-)
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <TrendingUp className="w-3 h-3" /> CF Profit (+)
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-lg shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-foreground">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/20">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded bg-primary/10 text-primary">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Capital Ledger & Portfolio Sizing</h2>
              <p className="text-xs text-muted-foreground">
                Manage starting capital, deposits, withdrawals, and monthly charges for true NAV returns.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Summary Ribbon */}
          {capitalSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 rounded border border-border bg-card/60">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">Starting Capital</div>
                <div className="text-sm font-bold font-mono text-foreground mt-0.5">
                  {privacyMode ? (
                    "***"
                  ) : (
                    `₹${capitalSummary.allTime.startingCapital.toLocaleString("en-IN")}`
                  )}
                </div>
              </div>

              <div className="p-3 rounded border border-border bg-card/60">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">Net Inflows</div>
                <div className="text-sm font-bold font-mono text-foreground mt-0.5">
                  {privacyMode ? (
                    "***"
                  ) : (
                    `₹${capitalSummary.allTime.netInflows.toLocaleString("en-IN")}`
                  )}
                </div>
              </div>

              <div className="p-3 rounded border border-border bg-card/60">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">Carried-Forward P&L</div>
                <div
                  className={`text-sm font-bold font-mono mt-0.5 ${
                    (capitalSummary.allTime.carriedForwardPnl ?? 0) >= 0
                      ? "text-emerald-500"
                      : "text-rose-500"
                  }`}
                >
                  {privacyMode ? (
                    "***"
                  ) : (
                    `${(capitalSummary.allTime.carriedForwardPnl ?? 0) >= 0 ? "+" : "-"}₹${Math.abs(
                      capitalSummary.allTime.carriedForwardPnl ?? 0,
                    ).toLocaleString("en-IN")}`
                  )}
                </div>
              </div>

              <div className="p-3 rounded border border-border bg-card/60">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">Total Charges</div>
                <div className="text-sm font-bold font-mono text-amber-500 mt-0.5">
                  {privacyMode ? (
                    "***"
                  ) : (
                    `₹${capitalSummary.allTime.totalCharges.toLocaleString("en-IN")}`
                  )}
                </div>
              </div>

              <div className="p-3 rounded border border-border bg-card/60">
                <div className="text-[10px] uppercase font-semibold text-muted-foreground">Current Equity</div>
                <div className="text-sm font-bold font-mono text-primary mt-0.5">
                  {privacyMode ? (
                    "***"
                  ) : (
                    `₹${capitalSummary.allTime.currentCapital.toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Add Entry Form */}
          <div className="rounded border border-border bg-muted/10 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-primary" /> Record Capital Entry
            </h3>

            {error && (
              <div className="flex items-center gap-2 p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">Event Type</label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as CapitalLedgerEventType)}
                    className="w-full h-8 px-2 text-xs rounded border border-border bg-background text-foreground focus:outline-hidden focus:border-primary"
                  >
                    <option value="initial_balance">Initial Starting Balance</option>
                    <option value="deposit">Deposit (+)</option>
                    <option value="withdrawal">Withdrawal (-)</option>
                    <option value="charges">Monthly / Period Charges (-)</option>
                    <option value="carried_forward_pnl">Carried-Forward P&L (Loss - / Profit +)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                    {eventType === "carried_forward_pnl" ? "P&L Amount (₹) (Negative for Loss)" : "Amount (₹)"}
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder={
                      eventType === "carried_forward_pnl"
                        ? "e.g. -135000 (loss) or 50000 (profit)"
                        : "e.g. 500000"
                    }
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs font-mono rounded border border-border bg-background text-foreground focus:outline-hidden focus:border-primary"
                    required
                  />
                  {eventType === "carried_forward_pnl" && (
                    <span className="text-[10px] text-muted-foreground/80 mt-1 block">
                      Use minus sign (e.g. <span className="font-mono text-rose-400">-135000</span>) for past novice losses.
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-8 px-2 text-xs rounded border border-border bg-background text-foreground focus:outline-hidden focus:border-primary"
                    required
                  />
                </div>

                <div>
                  <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                    Linked Account <span className="text-muted-foreground/60">(Optional)</span>
                  </label>
                  <select
                    value={journalAccountId}
                    onChange={(e) => setJournalAccountId(e.target.value)}
                    className="w-full h-8 px-2 text-xs rounded border border-border bg-background text-foreground focus:outline-hidden focus:border-primary"
                  >
                    <option value="">All Accounts / Unspecified</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label} ({acc.broker})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                  Notes <span className="text-muted-foreground/60">(Optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. March 2026 Zerodha Console STT & Brokerage"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs rounded border border-border bg-background text-foreground focus:outline-hidden focus:border-primary"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex items-center gap-1.5 h-8 px-4 text-xs font-medium rounded bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{submitting ? "Adding..." : "Add Entry"}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Ledger Entries Table */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center justify-between">
              <span>Capital Ledger History</span>
              <span className="text-[11px] font-normal text-muted-foreground">
                {capitalLedger.length} {capitalLedger.length === 1 ? "entry" : "entries"}
              </span>
            </h3>

            {capitalLedger.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded">
                No capital events recorded yet. Add your initial starting balance above to start tracking portfolio sizing and NAV.
              </div>
            ) : (
              <div className="rounded border border-border overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/40 border-b border-border text-[11px] text-muted-foreground">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3 text-right">Amount (₹)</th>
                      <th className="py-2 px-3">Notes</th>
                      <th className="py-2 px-2 text-center w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {capitalLedger.map((entry) => {
                      const acc = accounts.find((a) => a.id === entry.journalAccountId);
                      const isDeleting = deletingId === entry.id;

                      return (
                        <tr key={entry.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-2 px-3 font-mono whitespace-nowrap text-muted-foreground">
                            {new Date(entry.timestamp).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">{getEventBadge(entry.eventType, entry.amount)}</td>
                          <td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
                            {acc ? acc.label : "—"}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                              entry.eventType === "carried_forward_pnl"
                                ? entry.amount >= 0
                                  ? "text-emerald-500"
                                  : "text-rose-500"
                                : ""
                            }`}
                          >
                            {entry.eventType === "carried_forward_pnl"
                              ? `${entry.amount >= 0 ? "+" : "-"}₹${Math.abs(entry.amount).toLocaleString("en-IN")}`
                              : `₹${entry.amount.toLocaleString("en-IN")}`}
                          </td>
                          <td className="py-2 px-3 text-muted-foreground text-[11px] truncate max-w-[180px]">
                            {entry.notes || "—"}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              onClick={() => void handleDelete(entry.id)}
                              disabled={isDeleting}
                              title="Delete entry"
                              className="p-1 rounded text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
