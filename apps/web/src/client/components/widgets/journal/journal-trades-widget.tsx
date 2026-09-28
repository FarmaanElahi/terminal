/**
 * JournalTradesWidget — Tradervue / LuxAlgo style Matched Trades Widget.
 * Shows flat-to-flat trades, order-level consolidated legs, net P&L, stats, and chart linking.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useState, useMemo } from "react";
import {
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Search,
  Plus,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Tag,
  FileText,
  X,
  Layers,
  Percent,
  CheckCircle2,
  Calendar,
  Clock,
  Eye,
  EyeOff,
  Wallet,
} from "lucide-react";
import type { WidgetProps } from "../../../types/layout.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useJournalStore, type Trade, type TradeLeg } from "../../../stores/journal-store.js";
import { JournalSymbolCell } from "./journal-symbol-cell";
import { AddJournalAccountDialog } from "./add-journal-account-dialog";
import { ManageCapitalDialog } from "./manage-capital-dialog";

function formatIST(date: Date | string | null | undefined): string {
  if (!date) return "—";
  try {
    const d = typeof date === "string" ? new Date(date) : date;
    return d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return String(date);
  }
}

function formatDuration(ms?: number | null): string {
  if (!ms || ms <= 0) return "—";
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

export function JournalTradesWidget(_props: WidgetProps): React.ReactElement {
  const {
    accounts,
    trades,
    totalTrades,
    loading,
    tradeSymbolFilter,
    tradeStatusFilter,
    setTradeSymbolFilter,
    setTradeStatusFilter,
    loadJournal,
    fetchTrades,
    recomputeTrades,
    updateAnnotation,
    capitalSummary,
    tradeMetricsMap,
    selectedPeriod,
    setSelectedPeriod,
  } = useJournalStore();

  const privacyMode = usePrefsStore((s) => s.settings.journalPrivacyMode ?? false);
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  const [selectedTradeAccountId, setSelectedTradeAccountId] = useState<string>("");
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [showManageCapitalModal, setShowManageCapitalModal] = useState(false);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // Annotation Modal
  const [annotatingTrade, setAnnotatingTrade] = useState<Trade | null>(null);
  const [customName, setCustomName] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [notes, setNotes] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [profitTarget, setProfitTarget] = useState("");
  const [savingAnno, setSavingAnno] = useState(false);

  useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  const handleSymbolClick = (symbol: string) => {
    useLayoutStore.getState().updateGlobalContext({ symbol });
  };

  // Filtered trades by account & active period bounds
  const periodBounds = useMemo(() => {
    if (capitalSummary?.period && selectedPeriod !== "all") {
      return {
        start: new Date(capitalSummary.period.periodStart).getTime(),
        end: new Date(capitalSummary.period.periodEnd).getTime(),
      };
    }
    return null;
  }, [capitalSummary, selectedPeriod]);

  const displayTrades = useMemo(() => {
    let list = trades;
    if (selectedTradeAccountId) {
      list = list.filter((t) => t.journalAccountId === selectedTradeAccountId);
    }
    if (periodBounds) {
      list = list.filter((t) => {
        const time = t.closedAt ? new Date(t.closedAt).getTime() : new Date(t.openedAt).getTime();
        return time >= periodBounds.start && time <= periodBounds.end;
      });
    }
    return list;
  }, [trades, selectedTradeAccountId, periodBounds]);

  // Summary Metrics computed over displayTrades
  const metrics = useMemo(() => {
    let closedTrades = 0;
    let winningTrades = 0;
    let netPnlTotal = 0;
    let openTrades = 0;

    for (const t of displayTrades) {
      if (t.status === "open") {
        openTrades++;
      } else {
        closedTrades++;
        netPnlTotal += t.netPnl;
        if (t.netPnl > 0.01) winningTrades++;
      }
    }

    const winRate = closedTrades > 0 ? (winningTrades / closedTrades) * 100 : 0;
    return {
      closedTrades,
      winningTrades,
      winRate,
      netPnlTotal,
      openTrades,
      totalCount: displayTrades.length,
    };
  }, [displayTrades]);

  const toggleRow = (tradeKey: string) => {
    setExpandedRow((prev) => (prev === tradeKey ? null : tradeKey));
  };

  const handleOpenAnnotation = (trade: Trade) => {
    setAnnotatingTrade(trade);
    setCustomName(trade.customName || "");
    setTagsInput(trade.tags ? trade.tags.join(", ") : "");
    setNotes(trade.notes || "");
    setStopLoss(trade.stopLoss ? trade.stopLoss.toString() : "");
    setProfitTarget(trade.profitTarget ? trade.profitTarget.toString() : "");
  };

  const handleSaveAnnotation = async () => {
    if (!annotatingTrade) return;
    setSavingAnno(true);
    try {
      const tags = tagsInput
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      await updateAnnotation(annotatingTrade.tradeKey, {
        customName: customName.trim() || undefined,
        tags: tags.length > 0 ? tags : undefined,
        notes: notes.trim() || undefined,
        stopLoss: stopLoss ? parseFloat(stopLoss) : undefined,
        profitTarget: profitTarget ? parseFloat(profitTarget) : undefined,
      });
      setAnnotatingTrade(null);
    } finally {
      setSavingAnno(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background text-foreground text-xs select-none">
      {/* ─── Metric Ribbon ───────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2 border-b border-border bg-card/60">
        {/* Card 1: Gross P&L (Trades) */}
        {(() => {
          const cfPnl = capitalSummary?.period.carriedForwardPnl ?? 0;
          const grossPnl =
            (selectedPeriod === "all" || cfPnl !== 0) && capitalSummary
              ? capitalSummary.period.periodNetPnl
              : metrics.netPnlTotal;

          const baseCap =
            (capitalSummary && capitalSummary.period.startingCapital > 0
              ? capitalSummary.period.startingCapital
              : capitalSummary?.allTime.startingCapital) ?? 0;

          const grossReturn =
            capitalSummary?.period.grossReturnPct !== undefined &&
            Math.abs(capitalSummary.period.grossReturnPct) > 0.0001
              ? capitalSummary.period.grossReturnPct
              : baseCap > 0
              ? (grossPnl / baseCap) * 100
              : 0;

          return (
            <div className="p-2 rounded bg-muted/40 border border-border flex items-center justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between pr-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">
                    Gross P&L (Trades)
                  </span>
                  <span
                    className={`text-[11px] font-bold font-mono px-1.5 py-0.5 rounded ${
                      privacyMode
                        ? "text-muted-foreground bg-muted"
                        : grossReturn >= 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {privacyMode ? "***" : `${grossReturn >= 0 ? "+" : ""}${grossReturn.toFixed(1)}%`}
                  </span>
                </div>
                <div
                  className={`text-sm font-bold font-mono mt-0.5 ${
                    privacyMode
                      ? "text-muted-foreground tracking-wider"
                      : grossPnl >= 0
                      ? "text-emerald-500"
                      : "text-rose-500"
                  }`}
                >
                  {privacyMode ? (
                    "***"
                  ) : (
                    <>
                      {grossPnl >= 0 ? "+" : "-"}₹
                      {Math.abs(grossPnl).toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground/75 truncate mt-0.5">
                  {cfPnl !== 0
                    ? cfPnl < 0
                      ? `Incl. -₹${Math.abs(cfPnl).toLocaleString("en-IN")} CF Loss`
                      : `Incl. +₹${cfPnl.toLocaleString("en-IN")} CF Profit`
                    : "Pure trade executions"}
                </div>
              </div>
              {grossPnl >= 0 ? (
                <TrendingUp className="w-5 h-5 text-emerald-500/70 shrink-0 ml-1.5" />
              ) : (
                <TrendingDown className="w-5 h-5 text-rose-500/70 shrink-0 ml-1.5" />
              )}
            </div>
          );
        })()}

        {/* Card 2: Net P&L (Post-Brokerage) */}
        {(() => {
          const cfPnl = capitalSummary?.period.carriedForwardPnl ?? 0;
          const grossPnl =
            (selectedPeriod === "all" || cfPnl !== 0) && capitalSummary
              ? capitalSummary.period.periodNetPnl
              : metrics.netPnlTotal;

          const charges = capitalSummary?.period.periodCharges ?? 0;
          const netPnl = capitalSummary?.period.netRealizedPnl ?? (grossPnl - charges);
          const netReturn = capitalSummary?.period.periodReturnPct ?? 0;

          return (
            <div className="p-2 rounded bg-muted/40 border border-border flex items-center justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between pr-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">
                    Net P&L (Post-Fees)
                  </span>
                  <span
                    className={`text-[11px] font-bold font-mono px-1.5 py-0.5 rounded ${
                      privacyMode
                        ? "text-muted-foreground bg-muted"
                        : netReturn >= 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {privacyMode ? "***" : `${netReturn >= 0 ? "+" : ""}${netReturn.toFixed(1)}%`}
                  </span>
                </div>
                <div
                  className={`text-sm font-bold font-mono mt-0.5 ${
                    privacyMode
                      ? "text-muted-foreground tracking-wider"
                      : netPnl >= 0
                      ? "text-emerald-500"
                      : "text-rose-500"
                  }`}
                >
                  {privacyMode ? (
                    "***"
                  ) : (
                    <>
                      {netPnl >= 0 ? "+" : "-"}₹
                      {Math.abs(netPnl).toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </>
                  )}
                </div>
                <div
                  className="text-[10px] text-muted-foreground/75 truncate mt-0.5"
                  title={`Brokerage & charges deducted: ₹${charges.toLocaleString("en-IN")}`}
                >
                  {charges > 0 ? (
                    <span>Incl. -₹{Math.abs(charges).toLocaleString("en-IN", { maximumFractionDigits: 0 })} broker fees</span>
                  ) : (
                    "True TWR Unitization"
                  )}
                </div>
              </div>
              {netPnl >= 0 ? (
                <TrendingUp className="w-5 h-5 text-emerald-500/70 shrink-0 ml-1.5" />
              ) : (
                <TrendingDown className="w-5 h-5 text-rose-500/70 shrink-0 ml-1.5" />
              )}
            </div>
          );
        })()}

        {/* Total Capital */}
        <div className="p-2 rounded bg-muted/40 border border-border flex items-center justify-between">
          <div>
            <div className="text-[10px] text-muted-foreground uppercase font-semibold">Total Portfolio Capital</div>
            <div className="text-sm font-bold font-mono text-primary">
              {privacyMode ? (
                "***"
              ) : capitalSummary?.hasCapitalConfigured ? (
                `₹${capitalSummary.allTime.currentCapital.toLocaleString("en-IN", {
                  maximumFractionDigits: 0,
                })}`
              ) : (
                <button
                  onClick={() => setShowManageCapitalModal(true)}
                  className="text-xs text-primary underline cursor-pointer"
                >
                  Set Capital
                </button>
              )}
            </div>
            <div className="text-[10px] text-muted-foreground/75">Unified All Accounts</div>
          </div>
          <Wallet className="w-5 h-5 text-primary/60" />
        </div>

        {/* Win Rate */}
        <div className="p-2 rounded bg-muted/40 border border-border flex items-center justify-between">
          <div>
            <div className="text-[10px] text-muted-foreground uppercase font-semibold">Win Rate</div>
            <div className="text-sm font-bold font-mono text-foreground">
              {metrics.winRate.toFixed(1)}%
            </div>
            <div className="text-[10px] text-muted-foreground/75">
              ({metrics.winningTrades}/{metrics.closedTrades} closed)
            </div>
          </div>
          <CheckCircle2 className="w-5 h-5 text-muted-foreground/50" />
        </div>

        {/* Max Drawdown */}
        <div className="p-2 rounded bg-muted/40 border border-border flex items-center justify-between">
          <div>
            <div className="text-[10px] text-muted-foreground uppercase font-semibold">Max Drawdown</div>
            <div className="text-sm font-bold font-mono text-amber-500">
              {capitalSummary ? `-${capitalSummary.period.periodDrawdownPct.toFixed(1)}%` : "—"}
            </div>
            <div className="text-[10px] text-muted-foreground/75">
              Open: {metrics.openTrades} position{metrics.openTrades === 1 ? "" : "s"}
            </div>
          </div>
          <Clock className="w-5 h-5 text-amber-500/60" />
        </div>
      </div>

      {/* ─── Filter & Action Toolbar ─────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 border-b border-border bg-card/40">
        <div className="flex items-center gap-2">
          {/* Period Selector */}
          <select
            value={selectedPeriod}
            onChange={(e) => void setSelectedPeriod(e.target.value)}
            className="h-7 px-2 bg-muted/60 border border-border rounded text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer font-medium"
            title="Analysis Period"
          >
            <optgroup label="Rolling Windows">
              <option value="current_year">{new Date().getFullYear()} (Current Year)</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="last_3_months">Last 3 Months (90d)</option>
              <option value="last_6_months">Last 6 Months (180d)</option>
            </optgroup>
            {capitalSummary?.availableYears &&
              capitalSummary.availableYears.filter((y) => y !== new Date().getFullYear()).length > 0 && (
                <optgroup label="Past Calendar Years">
                  {capitalSummary.availableYears
                    .filter((y) => y !== new Date().getFullYear())
                    .map((yr) => (
                      <option key={yr} value={`year:${yr}`}>
                        {yr}
                      </option>
                    ))}
                </optgroup>
              )}
            <optgroup label="Complete History">
              <option value="all">All Time</option>
            </optgroup>
          </select>

          {/* Account Picker */}
          <select
            value={selectedTradeAccountId}
            onChange={(e) => setSelectedTradeAccountId(e.target.value)}
            className="h-7 px-2 bg-muted/60 border border-border rounded text-xs focus:outline-hidden focus:ring-1 focus:ring-primary"
          >
            <option value="">All Accounts (Unified)</option>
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
            className="flex items-center gap-1 h-7 px-2 bg-muted/60 hover:bg-muted border border-border rounded text-xs text-foreground transition-colors font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Add Account</span>
          </button>

          {/* Symbol Search */}
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 absolute left-2 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              placeholder="Search symbol..."
              value={tradeSymbolFilter}
              onChange={(e) => setTradeSymbolFilter(e.target.value)}
              className="h-7 pl-7 pr-2 w-32 md:w-40 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary uppercase"
            />
          </div>

          {/* Status Filter */}
          <div className="flex items-center rounded border border-border bg-muted/40 p-0.5">
            {(["all", "open", "closed"] as const).map((st) => (
              <button
                key={st}
                onClick={() => setTradeStatusFilter(st)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  tradeStatusFilter === st
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground font-mono">
            {displayTrades.length} trades
          </span>

          {/* Capital Ledger Dialog Button */}
          <button
            onClick={() => setShowManageCapitalModal(true)}
            title="Manage Capital Ledger & Portfolio Sizing"
            className="flex items-center gap-1 h-7 px-2.5 rounded bg-muted hover:bg-muted/80 text-foreground transition-colors border border-border cursor-pointer"
          >
            <Wallet className="w-3.5 h-3.5 text-primary" />
            <span className="text-[11px] font-medium hidden sm:inline">Capital</span>
          </button>

          {/* Privacy Mode Toggle */}
          <button
            onClick={() => updateSettings({ journalPrivacyMode: !privacyMode })}
            title={
              privacyMode
                ? "Privacy Mode Active (***) — Click to show trade Qty & P&L"
                : "Privacy Mode Inactive — Click to hide trade Qty & P&L with ***"
            }
            className={`flex items-center gap-1 h-7 px-2 rounded border transition-colors cursor-pointer ${
              privacyMode
                ? "bg-primary/10 border-primary text-primary font-semibold"
                : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground border-border"
            }`}
          >
            {privacyMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span className="text-[11px] font-medium hidden sm:inline">
              {privacyMode ? "Privacy (***)" : "Privacy"}
            </span>
          </button>

          <button
            onClick={() => void recomputeTrades()}
            title="Recompute Trade Matching"
            className="flex items-center gap-1 h-7 px-2.5 rounded bg-muted hover:bg-muted/80 text-foreground transition-colors border border-border cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="text-[11px] font-medium">Recompute</span>
          </button>
        </div>
      </div>

      {/* ─── Trades Table ────────────────────────────────────── */}
      <div className="flex-1 overflow-auto">
        {displayTrades.length === 0 ? (
          accounts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center text-muted-foreground">
              <Layers className="w-10 h-10 mb-2 stroke-[1.2] text-muted-foreground/50" />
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
              <Layers className="w-10 h-10 mb-2 stroke-[1.2] text-muted-foreground/50" />
              <p className="font-medium text-foreground text-sm">No Matched Trades</p>
              <p className="mt-1 max-w-sm text-xs">
                Trades are automatically matched flat-to-flat from your raw executions ledger.
              </p>
            </div>
          )
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur-sm border-b border-border z-10 text-[11px] text-muted-foreground font-semibold">
              <tr>
                <th className="py-2 px-2 text-center w-6"></th>
                <th className="py-2 px-3">Symbol</th>
                <th className="py-2 px-2 text-center">Direction</th>
                <th className="py-2 px-2 text-center">Status</th>
                <th className="py-2 px-3 text-right">Quantity</th>
                <th className="py-2 px-3 text-right">Avg Entry</th>
                <th className="py-2 px-3 text-right">Avg Exit</th>
                <th className="py-2 px-3 text-right">Net P&L</th>
                <th className="py-2 px-3 text-right">Return %</th>
                <th className="py-2 px-2.5 text-right font-medium">Alloc %</th>
                <th className="py-2 px-2.5 text-right font-medium">ROC %</th>
                <th className="py-2 px-3">Opened</th>
                <th className="py-2 px-3">Duration</th>
                <th className="py-2 px-2 text-center">Legs</th>
                <th className="py-2 px-2 text-center">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {displayTrades.map((t) => {
                const isOpen = t.status === "open";
                const isLong = t.direction === "long";
                const isExpanded = expandedRow === t.tradeKey;
                const tMetrics = tradeMetricsMap[t.id];

                let statusBadge = (
                  <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-blue-500/15 text-blue-400">
                    OPEN
                  </span>
                );
                if (t.status === "closed_win") {
                  statusBadge = (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-500">
                      WIN
                    </span>
                  );
                } else if (t.status === "closed_loss") {
                  statusBadge = (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-500/15 text-rose-500">
                      LOSS
                    </span>
                  );
                } else if (t.status === "closed_breakeven") {
                  statusBadge = (
                    <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-muted text-muted-foreground">
                      BE
                    </span>
                  );
                }

                return (
                  <React.Fragment key={t.tradeKey}>
                    <tr
                      onClick={() => toggleRow(t.tradeKey)}
                      className={`hover:bg-muted/40 transition-colors cursor-pointer ${
                        isExpanded ? "bg-muted/30" : ""
                      }`}
                    >
                      <td className="py-2 px-2 text-center text-muted-foreground">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <JournalSymbolCell
                          symbol={t.symbol}
                          onClick={() => handleSymbolClick(t.symbol)}
                          customBadge={t.customName}
                        />
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            isLong ? "bg-emerald-500/15 text-emerald-500" : "bg-rose-500/15 text-rose-500"
                          }`}
                        >
                          {t.direction}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">{statusBadge}</td>
                      <td className="py-2 px-3 text-right font-mono font-medium whitespace-nowrap">
                        {privacyMode ? (
                          <span className="text-muted-foreground font-bold tracking-wider">***</span>
                        ) : (
                          <>
                            {t.quantity.toLocaleString("en-IN")}
                            {isOpen && t.openQuantity > 0 && (
                              <span className="text-muted-foreground text-[10px] block">
                                (Open: {t.openQuantity.toLocaleString("en-IN")})
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                        ₹{t.avgEntryPrice.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                        {t.avgExitPrice
                          ? `₹${t.avgExitPrice.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : "—"}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                        {privacyMode ? (
                          <span className="text-muted-foreground tracking-wider">***</span>
                        ) : isOpen ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className={t.netPnl >= 0 ? "text-emerald-500" : "text-rose-500"}>
                            {t.netPnl >= 0 ? "+" : ""}₹
                            {t.netPnl.toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold whitespace-nowrap">
                        {privacyMode ? (
                          <span className="text-muted-foreground tracking-wider">***</span>
                        ) : isOpen ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className={t.returnPct >= 0 ? "text-emerald-500" : "text-rose-500"}>
                            {t.returnPct >= 0 ? "+" : ""}
                            {t.returnPct.toFixed(2)}%
                          </span>
                        )}
                      </td>
                      {/* Alloc % */}
                      <td className="py-2 px-2.5 text-right font-mono text-[11px] whitespace-nowrap">
                        {privacyMode ? (
                          <span className="text-muted-foreground font-bold tracking-wider">***</span>
                        ) : tMetrics && tMetrics.allocationPct > 0 ? (
                          <span className="text-muted-foreground font-medium">{tMetrics.allocationPct.toFixed(1)}%</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      {/* ROC % */}
                      <td className="py-2 px-2.5 text-right font-mono text-[11px] font-semibold whitespace-nowrap">
                        {privacyMode ? (
                          <span className="text-muted-foreground tracking-wider">***</span>
                        ) : isOpen ? (
                          <span className="text-muted-foreground">—</span>
                        ) : tMetrics && tMetrics.portfolioCapitalAtEntry > 0 ? (
                          <span className={tMetrics.realizedRocPct >= 0 ? "text-emerald-500" : "text-rose-500"}>
                            {tMetrics.realizedRocPct >= 0 ? "+" : ""}
                            {tMetrics.realizedRocPct.toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-muted-foreground text-[11px] whitespace-nowrap">
                        {formatIST(t.openedAt)}
                      </td>
                      <td className="py-2 px-3 font-mono text-muted-foreground text-[11px] whitespace-nowrap">
                        {formatDuration(t.durationMs)}
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap font-mono text-[11px]">
                        <span className="bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
                          {t.legs?.length || 0}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenAnnotation(t);
                          }}
                          className={`p-1 rounded hover:bg-muted transition-colors ${
                            t.notes || t.customName || (t.tags && t.tags.length > 0)
                              ? "text-primary"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                          title="Edit Trade Annotation"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>

                    {/* ─── Expanded Order-Level Legs Drawer ────── */}
                    {isExpanded && (
                      <tr className="bg-muted/20 border-b border-border">
                        <td colSpan={15} className="p-3">
                          <div className="bg-card/80 border border-border rounded-lg p-3 space-y-2">
                            <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground pb-1 border-b border-border">
                              <div className="flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5 text-primary" />
                                <span>Consolidated Order Legs ({t.legs?.length || 0})</span>
                              </div>
                              <span className="text-[11px] font-normal text-muted-foreground">
                                Partial fills sharing the same order ID are aggregated into single legs
                              </span>
                            </div>

                            {tMetrics && tMetrics.portfolioCapitalAtEntry > 0 && (
                              <div className="flex flex-wrap items-center gap-4 p-2 rounded bg-muted/40 border border-border text-[11px]">
                                <div>
                                  <span className="text-muted-foreground">Portfolio at Entry: </span>
                                  <span className="font-mono font-medium">
                                    {privacyMode ? "***" : `₹${tMetrics.portfolioCapitalAtEntry.toLocaleString("en-IN")}`}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Peak Allocation: </span>
                                  <span className="font-mono font-medium">
                                    {privacyMode ? "***" : `${tMetrics.allocationPct.toFixed(1)}%`}
                                  </span>
                                  {tMetrics.peakPositionValue && tMetrics.peakPositionValue > 0 && !privacyMode && (
                                    <span className="text-[10px] text-muted-foreground ml-1">
                                      (₹{Math.round(tMetrics.peakPositionValue).toLocaleString("en-IN")} max)
                                    </span>
                                  )}
                                </div>
                                <div>
                                  <span className="text-muted-foreground">Portfolio ROC: </span>
                                  <span className={`font-mono font-semibold ${tMetrics.realizedRocPct >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                                    {privacyMode ? "***" : `${tMetrics.realizedRocPct >= 0 ? "+" : ""}${tMetrics.realizedRocPct.toFixed(2)}%`}
                                  </span>
                                </div>
                                {t.stopLoss && tMetrics.plannedRiskPct !== undefined && (
                                  <div>
                                    <span className="text-muted-foreground">Planned Risk: </span>
                                    <span className="font-mono font-semibold text-amber-500">
                                      {privacyMode ? "***" : `${tMetrics.plannedRiskPct.toFixed(2)}% R`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="text-[10px] text-muted-foreground font-semibold border-b border-border/60">
                                  <th className="py-1 px-2">Leg #</th>
                                  <th className="py-1 px-2">Side</th>
                                  <th className="py-1 px-2">Order ID</th>
                                  <th className="py-1 px-2 text-right">Quantity</th>
                                  <th className="py-1 px-2 text-right">Avg Price (₹)</th>
                                  <th className="py-1 px-2 text-right">Total Value (₹)</th>
                                  <th className="py-1 px-2 text-center">Fills Consolidated</th>
                                  <th className="py-1 px-2">Execution Time</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/40 font-mono text-[11px]">
                                {t.legs?.map((leg, lIdx) => (
                                  <tr key={leg.id || lIdx} className="hover:bg-muted/40">
                                    <td className="py-1.5 px-2 text-muted-foreground font-sans">
                                      Leg {lIdx + 1}
                                    </td>
                                    <td className="py-1.5 px-2">
                                      <span
                                        className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-bold uppercase ${
                                          leg.side === "buy"
                                            ? "bg-emerald-500/15 text-emerald-500"
                                            : "bg-rose-500/15 text-rose-500"
                                        }`}
                                      >
                                        {leg.side}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-muted-foreground">
                                      {leg.orderId || "—"}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-medium">
                                      {privacyMode ? (
                                        <span className="text-muted-foreground font-bold tracking-wider">***</span>
                                      ) : (
                                        leg.quantity.toLocaleString("en-IN")
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-right">
                                      ₹{leg.avgPrice.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className="py-1.5 px-2 text-right">
                                      {privacyMode ? (
                                        <span className="text-muted-foreground tracking-wider">***</span>
                                      ) : (
                                        `₹${leg.totalValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                      <span className="inline-block bg-muted px-1.5 py-0.2 rounded text-muted-foreground text-[10px]">
                                        {leg.fillCount} fills
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-muted-foreground whitespace-nowrap">
                                      {formatIST(leg.executedAt)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>

                            {/* Annotation notes preview if present */}
                            {t.notes && (
                              <div className="mt-2 p-2 bg-muted/40 rounded border border-border text-xs text-muted-foreground font-sans">
                                <span className="font-semibold text-foreground mr-1">Notes:</span>
                                {t.notes}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ─── Trade Annotation Modal ──────────────────────────── */}
      {annotatingTrade && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-md flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/40">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary" />
                <h3 className="font-semibold text-sm">Annotate Trade —</h3>
                <JournalSymbolCell symbol={annotatingTrade.symbol} showName={true} />
              </div>
              <button
                onClick={() => setAnnotatingTrade(null)}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Custom Trade Name / Setup
                </label>
                <input
                  type="text"
                  placeholder="e.g. Breakout Retest, Gap Fill"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="e.g. breakout, 15m, trend-following"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                    Stop Loss Price (₹)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    placeholder="SL Price"
                    value={stopLoss}
                    onChange={(e) => setStopLoss(e.target.value)}
                    className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded font-mono text-xs focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                    Profit Target Price (₹)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    placeholder="Target Price"
                    value={profitTarget}
                    onChange={(e) => setProfitTarget(e.target.value)}
                    className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded font-mono text-xs focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                  Execution Notes / Post-Trade Review
                </label>
                <textarea
                  rows={4}
                  placeholder="Write your trade review, psychology notes, or mistakes..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-muted/20">
              <button
                onClick={() => setAnnotatingTrade(null)}
                className="px-3 py-1.5 rounded border border-border hover:bg-muted text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSaveAnnotation()}
                disabled={savingAnno}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                {savingAnno && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Annotation</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Add Journal Account Modal ───────────────────────── */}
      <AddJournalAccountDialog
        open={showAddAccountModal}
        onClose={() => setShowAddAccountModal(false)}
      />

      {/* ─── Manage Capital Modal ────────────────────────────── */}
      <ManageCapitalDialog
        open={showManageCapitalModal}
        onClose={() => setShowManageCapitalModal(false)}
      />
    </div>
  );
}
