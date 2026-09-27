/**
 * AccountPicker — Widget toolbar dropdown for selecting the active Kite account.
 * Provides a direct link to open the Settings Dialog if no accounts exist.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useState } from "react";
import { ChevronDown, Plus, Settings, UserCircle2 } from "lucide-react";
import { isAccountConnected } from "../../../lib/kite/kite-accounts.js";
import { kiteClient } from "../../../lib/kite/kite-client.js";
import { formatPrice } from "./kite-formatting.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import { useSettingsDialogStore } from "../../../stores/settings-dialog-store.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

interface Props {
  accountId: string | null;
  onChange: (id: string) => void;
}

export function AccountPicker({ accountId, onChange }: Props): React.ReactElement {
  const accounts = useKiteStore((s) => s.accounts);
  const marginsCache = useKiteStore((s) => s.marginsCache);
  const setMargins = useKiteStore((s) => s.setMargins);
  const [open, setOpen] = useState(false);

  const fetchingRef = React.useRef(new Set<string>());

  // Fetch margins for connected accounts when dropdown is opened
  useEffect(() => {
    if (!open) return;
    const currentAccounts = useKiteStore.getState().accounts;
    const currentMargins = useKiteStore.getState().marginsCache;

    for (const a of currentAccounts) {
      if (isAccountConnected(a) && !fetchingRef.current.has(a.id)) {
        const cached = currentMargins[a.id];
        // Cache for 60s
        if (!cached || Date.now() - cached.fetchedAt > 60_000) {
          fetchingRef.current.add(a.id);
          kiteClient.getMargins(a).then((res) => {
            if (res.ok && res.data?.equity?.available?.live_balance !== undefined) {
              setMargins(a.id, res.data.equity.available.live_balance);
            }
          }).catch(() => {}).finally(() => {
            fetchingRef.current.delete(a.id);
          });
        }
      }
    }
  }, [open, setMargins]);

  const selected = accounts.find((a) => a.id === accountId);
  const label = selected?.label ?? selected?.userName ?? "Select account";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-6.5 items-center gap-1.5 rounded-sm border border-border bg-input px-2 text-xs text-foreground transition-colors hover:bg-muted"
          title="Active Kite account"
        >
          <UserCircle2 className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="max-w-[130px] truncate">{label}</span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-56 z-[200]">
        {accounts.length === 0 ? (
          <div className="p-2 text-center text-xs text-muted-foreground">
            <p className="mb-2">No Kite accounts configured.</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                useSettingsDialogStore.getState().show("trading");
              }}
              className="flex items-center justify-center gap-1 w-full rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-3 w-3" />
              Add in Settings
            </button>
          </div>
        ) : (
          <>
            <div className="px-2 py-1 text-[10px] uppercase tracking-wide text-muted-foreground">
              Kite Accounts
            </div>
            {accounts.map((a) => {
              const cached = marginsCache[a.id];
              const isSelected = a.id === accountId;

              return (
                <DropdownMenuItem
                  key={a.id}
                  onClick={() => onChange(a.id)}
                  className="flex flex-col items-start gap-0 py-1 text-xs"
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="font-medium truncate text-foreground">{a.label}</span>
                    {isSelected && <span className="text-[10px] text-primary">●</span>}
                  </div>
                  <div className="flex w-full items-center justify-between text-[10px] text-muted-foreground">
                    <span>{a.userId ?? a.brokerUserId ?? "—"}</span>
                    <span>
                      {cached
                        ? `₹${formatPrice(cached.available)}`
                        : !isAccountConnected(a)
                          ? "Logged out"
                          : "Ready"}
                    </span>
                  </div>
                </DropdownMenuItem>
              );
            })}

            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setOpen(false);
                useSettingsDialogStore.getState().show("trading");
              }}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Settings className="h-3.5 w-3.5" />
              Manage Accounts…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
