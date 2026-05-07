import { ChevronDown, UserCircle2 } from "lucide-react";
import type React from "react";
import { useEffect } from "react";

import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

interface Props {
  accountId: string | null;
  onChange: (id: string) => void;
}

/**
 * Compact dropdown the Kite widgets use to pick which account to show.
 * Falls back to "No accounts" when none configured — points the user at the
 * accounts dialog.
 */
export function AccountPicker({ accountId, onChange }: Props): React.ReactElement {
  const accounts = useKiteStore((s) => s.accounts);
  const hydrated = useKiteStore((s) => s.hydrated);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  const selected = accounts.find((a) => a.id === accountId);
  const label = selected?.label ?? selected?.userName ?? "Select account";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-7 items-center gap-1.5 rounded-sm border border-border bg-input px-2 text-xs text-foreground transition-colors hover:bg-muted"
          title="Active Kite account"
        >
          <UserCircle2 className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="max-w-[140px] truncate">{label}</span>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      {/*
        z-[200] keeps the menu above the order dialog (z-100) and the
        sync dialog (z-100) — the base DropdownMenuContent ships with z-50
        which would otherwise leave the menu stacked below the dialog
        backdrop and effectively invisible.
      */}
      <DropdownMenuContent align="start" className="z-[200]">
        {hydrated && accounts.length === 0 ? (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">
            No Kite accounts configured.
          </div>
        ) : (
          accounts.map((a) => (
            <DropdownMenuItem
              key={a.id}
              onClick={() => onChange(a.id)}
              className="text-xs"
            >
              <span className="flex-1 truncate">
                {a.label}
                {a.userId !== undefined && a.userId !== "" ? (
                  <span className="ml-1.5 text-muted-foreground">
                    {a.userId}
                  </span>
                ) : null}
              </span>
              {a.id === accountId ? (
                <span className="ml-2 text-[10px] text-primary">●</span>
              ) : null}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
