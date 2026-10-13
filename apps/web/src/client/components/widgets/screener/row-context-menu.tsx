import type { List } from "@terminal/shared";
import { Check } from "lucide-react";
import type React from "react";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useAlertDialog } from "../../../stores/alert-dialog-store.js";
import {
  addSymbolsToList,
  removeSymbolsFromList,
} from "../../../lib/list-actions.js";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "../../ui/context-menu.js";

export interface RowContextMenuContentProps {
  symbols: ReadonlyArray<string>;
  targetLists: ReadonlyArray<List>;
  onCreateAlert?: (symbol: string) => void;
}

type MembershipTriState = "all" | "partial" | "none";

/**
 * Context menu for screener rows providing multi-symbol watchlist membership toggles,
 * alert creation triggers, and clipboard copy shortcuts.
 */
export function RowContextMenuContent({
  symbols,
  targetLists,
  onCreateAlert,
}: RowContextMenuContentProps): React.ReactElement {
  const updateList = usePrefsStore((s) => s.updateList);
  const allLists = usePrefsStore((s) => s.lists);
  const showOrderDialog = useKiteOrderDialog((s) => s.show);
  const openAlertDialog = useAlertDialog((s) => s.openCreate);

  const handleCreateAlert = (symbol: string): void => {
    if (onCreateAlert) {
      onCreateAlert(symbol);
    } else {
      openAlertDialog({ symbol });
    }
  };

  const isMulti = symbols.length > 1;
  const single = !isMulti ? (symbols[0] ?? null) : null;
  const tradable =
    single !== null &&
    (single.startsWith("NSE:") || single.startsWith("BSE:") || !single.includes(":"));

  const memberState = (list: List): MembershipTriState => {
    const set = new Set(list.symbols ?? []);
    let hits = 0;
    for (const s of symbols) {
      if (set.has(s)) hits++;
    }
    if (hits === 0) return "none";
    if (hits === symbols.length) return "all";
    return "partial";
  };

  const toggleMembership = (list: List): void => {
    const state = memberState(list);
    if (state === "all") {
      removeSymbolsFromList(list, symbols, updateList);
      return;
    }
    addSymbolsToList(list, symbols, allLists, updateList);
  };

  const ordered = [
    ...targetLists.filter((l) => l.type === "simple"),
    ...targetLists.filter((l) => l.type === "color"),
  ];

  const tickerOnly = ((): string => {
    if (single === null) return "";
    const i = single.indexOf(":");
    return i === -1 ? single : single.slice(i + 1);
  })();

  return (
    <ContextMenuContent className="min-w-[200px]">
      <ContextMenuLabel className="font-mono text-[10px] text-muted-foreground">
        {isMulti ? `${symbols.length} symbols selected` : symbols[0]}
      </ContextMenuLabel>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger>Add to Watchlist</ContextMenuSubTrigger>
        <ContextMenuSubContent className="min-w-[220px]">
          {ordered.length === 0 ? (
            <ContextMenuItem disabled>
              No watchlists — create one from the toolbar
            </ContextMenuItem>
          ) : (
            ordered.map((l) => {
              const state = memberState(l);
              return (
                <ContextMenuItem
                  key={l.id}
                  className="relative pl-8"
                  onSelect={(e) => {
                    e.preventDefault();
                    toggleMembership(l);
                  }}
                >
                  <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
                    {state === "all" ? (
                      <Check className="size-3.5" />
                    ) : state === "partial" ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
                    ) : null}
                  </span>
                  {l.type === "color" &&
                  typeof l.color === "string" &&
                  l.color.length > 0 ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full border border-border/40"
                      style={{ backgroundColor: l.color }}
                    />
                  ) : null}
                  <span className="flex-1 truncate">{l.name}</span>
                  <span className="ml-2 font-tabular text-[10px] text-muted-foreground">
                    {l.symbols.length}
                  </span>
                </ContextMenuItem>
              );
            })
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {!isMulti && tradable && single !== null ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() =>
              showOrderDialog({
                symbol: single,
                transactionType: "BUY",
              })
            }
            className="text-success focus:text-success"
          >
            Buy on Kite…
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() =>
              showOrderDialog({
                symbol: single,
                transactionType: "SELL",
              })
            }
            className="text-destructive focus:text-destructive"
          >
            Sell on Kite…
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      ) : null}
      {!isMulti && single !== null ? (
        <ContextMenuItem onSelect={() => handleCreateAlert(single)}>
          Add alert…
        </ContextMenuItem>
      ) : null}
      {!isMulti && single !== null ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(tickerOnly);
            }}
          >
            Copy ticker
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(single);
            }}
          >
            Copy full symbol
          </ContextMenuItem>
        </>
      ) : null}
    </ContextMenuContent>
  );
}
