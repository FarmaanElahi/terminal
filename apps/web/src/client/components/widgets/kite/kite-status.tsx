/**
 * KiteStatusBanner — Banner shown in Kite widgets when login or account selection is required.
 * Zero non-null assertions (!).
 */

import React from "react";
import { AlertTriangle, KeyRound, LogIn } from "lucide-react";
import { isTokenStale } from "../../../lib/kite/kite-accounts.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import { useSettingsDialogStore } from "../../../stores/settings-dialog-store.js";

interface Props {
  accountId: string | null;
}

export function KiteStatusBanner({ accountId }: Props): React.ReactElement | null {
  const account = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const openSettings = () => {
    useSettingsDialogStore.getState().show("trading");
  };

  if (!accountId || !account) {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-border bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-500">
        <div className="flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 shrink-0" />
          <span>No Kite account selected.</span>
        </div>
        <button
          type="button"
          onClick={openSettings}
          className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          Select / Add Account
        </button>
      </div>
    );
  }

  const hasSession = Boolean(account.lastVerifiedAt || account.loginTime || account.accessToken);
  const stale = hasSession && isTokenStale(account);

  if (!hasSession) {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-border bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-500">
        <div className="flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 shrink-0" />
          <span>{account.label} is not logged in.</span>
        </div>
        <button
          type="button"
          onClick={openSettings}
          className="flex items-center gap-1 rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <LogIn className="h-3 w-3" />
          Log in
        </button>
      </div>
    );
  }

  if (stale || account.expired) {
    return (
      <div className="flex items-center justify-between gap-2 border-b border-border bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-500">
        <div className="flex items-center gap-1.5">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Session expired (Zerodha invalidates tokens daily at 06:00 IST).</span>
        </div>
        <button
          type="button"
          onClick={openSettings}
          className="flex items-center gap-1 rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <LogIn className="h-3 w-3" />
          Re-login
        </button>
      </div>
    );
  }

  return null;
}
