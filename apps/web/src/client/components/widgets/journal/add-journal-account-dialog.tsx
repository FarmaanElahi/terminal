/**
 * AddJournalAccountDialog — Dialog to add a new Journal Account linked to an existing broker account.
 * Currently supports Zerodha (Kite) with EOD auto-refresh support.
 * Zero non-null assertions (!).
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  RefreshCw,
  Building2,
  Link as LinkIcon,
} from "lucide-react";
import { useJournalStore } from "../../../stores/journal-store.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import { useSettingsDialogStore } from "../../../stores/settings-dialog-store.js";
import { isAccountConnected } from "../../../lib/kite/kite-accounts.js";

interface Props {
  open: boolean;
  onClose: () => void;
}

const SUPPORTED_BROKERS = [
  { id: "zerodha", name: "Zerodha", desc: "Kite Connect API", active: true },
  { id: "groww", name: "Groww", desc: "Coming Soon", active: false },
  { id: "angel", name: "Angel One", desc: "Coming Soon", active: false },
  { id: "dhan", name: "Dhan", desc: "Coming Soon", active: false },
  { id: "upstox", name: "Upstox", desc: "Coming Soon", active: false },
] as const;

export function AddJournalAccountDialog({ open, onClose }: Props): React.ReactElement | null {
  const { accounts: journalAccounts, createAccount } = useJournalStore();
  const { accounts: kiteAccounts, fetchAccounts } = useKiteStore();

  const [selectedBroker, setSelectedBroker] = useState<string>("zerodha");
  const [selectedKiteId, setSelectedKiteId] = useState<string>("");
  const [accountLabel, setAccountLabel] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch broker accounts when dialog opens
  useEffect(() => {
    if (open) {
      void fetchAccounts();
      setError(null);
    }
  }, [open, fetchAccounts]);

  // Zerodha broker accounts from Kite store
  const zerodhaAccounts = useMemo(() => {
    return kiteAccounts.filter((a) => !a.broker || a.broker === "kite");
  }, [kiteAccounts]);

  // Map of already linked broker account IDs in the journal
  const linkedBrokerAccountIds = useMemo(() => {
    const set = new Set<string>();
    for (const jAcc of journalAccounts) {
      if (jAcc.brokerAccountId) {
        set.add(jAcc.brokerAccountId);
      }
    }
    return set;
  }, [journalAccounts]);

  // Find the selected broker account object
  const selectedBrokerAcc = useMemo(() => {
    return zerodhaAccounts.find((a) => a.id === selectedKiteId) ?? null;
  }, [zerodhaAccounts, selectedKiteId]);

  // Auto-select first unlinked or first broker account if none selected
  useEffect(() => {
    if (!open || zerodhaAccounts.length === 0) {
      setSelectedKiteId("");
      return;
    }

    // Default to the first account that isn't already linked, if any
    const firstAvailable = zerodhaAccounts.find((a) => !linkedBrokerAccountIds.has(a.id));
    const target = firstAvailable ?? zerodhaAccounts[0];
    if (target && (!selectedKiteId || !zerodhaAccounts.some((a) => a.id === selectedKiteId))) {
      setSelectedKiteId(target.id);
      setAccountLabel(target.label || "Zerodha Trading");
    }
  }, [open, zerodhaAccounts, linkedBrokerAccountIds, selectedKiteId]);

  // Update default label when broker account selection changes
  const handleSelectKiteAccount = (id: string) => {
    setSelectedKiteId(id);
    const acc = zerodhaAccounts.find((a) => a.id === id);
    if (acc) {
      setAccountLabel(acc.label || "Zerodha Trading");
    }
    setError(null);
  };

  const handleOpenSettings = () => {
    useSettingsDialogStore.getState().show("trading");
    onClose();
  };

  const handleLinkAccount = async () => {
    if (!selectedBrokerAcc) return;
    if (!accountLabel.trim()) {
      setError("Please enter a valid journal account label.");
      return;
    }
    if (linkedBrokerAccountIds.has(selectedBrokerAcc.id)) {
      setError("This broker account is already linked to your trading journal.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await createAccount(accountLabel.trim(), "zerodha", selectedBrokerAcc.id);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to link account to journal");
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const isSelectedAlreadyLinked = selectedBrokerAcc ? linkedBrokerAccountIds.has(selectedBrokerAcc.id) : false;
  const isSessionActive = selectedBrokerAcc ? isAccountConnected(selectedBrokerAcc) : false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-lg flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-primary/10 text-primary">
              <LinkIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-semibold text-sm text-foreground">Add Journal Account</h3>
              <p className="text-[11px] text-muted-foreground">
                Link a broker account to enable automated EOD trade synchronization
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto max-h-[75vh]">
          {/* Step 1: Broker Selection */}
          <div>
            <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              1. Select Broker
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SUPPORTED_BROKERS.map((broker) => {
                const isSelected = selectedBroker === broker.id;
                return (
                  <button
                    key={broker.id}
                    type="button"
                    disabled={!broker.active}
                    onClick={() => {
                      if (broker.active) setSelectedBroker(broker.id);
                    }}
                    className={`flex flex-col items-start p-2.5 rounded-lg border text-left transition-all ${
                      isSelected
                        ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                        : broker.active
                        ? "border-border bg-card/60 hover:bg-muted text-foreground cursor-pointer"
                        : "border-border/40 bg-muted/20 opacity-50 cursor-not-allowed text-muted-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-semibold text-xs">{broker.name}</span>
                      {broker.active ? (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      ) : (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-muted text-muted-foreground">Soon</span>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground mt-0.5">{broker.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Linked Broker Account Picker */}
          <div>
            <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              2. Connected Broker Account
            </label>

            {zerodhaAccounts.length === 0 ? (
              <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <div>
                    <h4 className="font-semibold text-xs text-foreground">No Zerodha accounts found</h4>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      You haven&apos;t connected any Zerodha (Kite) accounts in your terminal yet. To automatically sync trades,
                      connect your Kite credentials in Settings first.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleOpenSettings}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-primary text-primary-foreground font-medium text-xs hover:bg-primary/90 transition-colors shadow-sm"
                  >
                    <span>Connect Zerodha in Settings</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <select
                    value={selectedKiteId}
                    onChange={(e) => handleSelectKiteAccount(e.target.value)}
                    className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
                  >
                    {zerodhaAccounts.map((acc) => {
                      const isLinked = linkedBrokerAccountIds.has(acc.id);
                      const uId = acc.userId ?? acc.brokerUserId;
                      return (
                        <option key={acc.id} value={acc.id} disabled={isLinked}>
                          {acc.label} {uId ? `(${uId})` : ""} {isLinked ? "— [Already Linked]" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Account Details Card */}
                {selectedBrokerAcc && (
                  <div className="p-3 rounded-lg border border-border bg-card/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-muted-foreground" />
                        <span className="font-semibold text-foreground text-xs">{selectedBrokerAcc.label}</span>
                      </div>
                      <div>
                        {isSessionActive ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-500">
                            <CheckCircle2 className="w-3 h-3" />
                            Session Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-500">
                            <AlertCircle className="w-3 h-3" />
                            Session Inactive
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-border/50 text-muted-foreground font-mono">
                      <div>
                        <span className="text-[10px] block font-sans uppercase text-muted-foreground">Broker User ID</span>
                        <span className="text-foreground font-medium">
                          {selectedBrokerAcc.userId ?? selectedBrokerAcc.brokerUserId ?? "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] block font-sans uppercase text-muted-foreground">EOD Auto-Refresh</span>
                        <span className="text-foreground font-medium">4:05 PM IST Daily</span>
                      </div>
                    </div>

                    {!isSessionActive && (
                      <p className="text-[10px] text-amber-500/90 pt-1">
                        Note: Active login token is required during the 4:05 PM IST cron for automatic trade refresh. You can re-login anytime in Settings.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Step 3: Journal Account Label */}
          {zerodhaAccounts.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                3. Journal Account Label
              </label>
              <input
                type="text"
                placeholder="e.g. Zerodha Primary, F&O Trading"
                value={accountLabel}
                onChange={(e) => setAccountLabel(e.target.value)}
                disabled={isSelectedAlreadyLinked || loading}
                className="w-full h-8 px-2.5 bg-muted/60 border border-border rounded text-xs focus:ring-1 focus:ring-primary"
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                This journal account maintains its own independent record, referencing the linked broker for synchronization.
              </p>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-2.5 rounded border border-rose-500/20 bg-rose-500/10 text-rose-500 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border bg-muted/20">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded border border-border hover:bg-muted text-xs font-medium text-foreground transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={() => void handleLinkAccount()}
            disabled={
              loading ||
              zerodhaAccounts.length === 0 ||
              !selectedBrokerAcc ||
              isSelectedAlreadyLinked ||
              !accountLabel.trim()
            }
            className="flex items-center gap-1.5 px-4 py-1.5 bg-primary text-primary-foreground rounded text-xs font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors shadow-sm"
          >
            {loading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>
              {isSelectedAlreadyLinked ? "Already Linked" : "Link to Journal"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
