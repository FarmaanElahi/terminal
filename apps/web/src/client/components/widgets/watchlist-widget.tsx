import React, { useState, useMemo } from "react";
import type { WidgetProps } from "../../types/layout.js";
import { useWidgetChannel } from "../../lib/widget-channel.js";
import { useSymbolStore } from "../../stores/symbol-store.js";
import { useKiteOrderDialog } from "../../stores/kite-order-dialog-store.js";
import { useAlertDialog } from "../../stores/alert-dialog-store.js";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu.js";
import { Search } from "lucide-react";

export function WatchlistWidget({ instanceId }: WidgetProps): React.ReactElement {
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);
  const showOrderDialog = useKiteOrderDialog((s) => s.show);
  const symbols = useSymbolStore((s) => s.symbols);
  const search = useSymbolStore((s) => s.search);
  const isLoaded = useSymbolStore((s) => s.isLoaded);
  const [query, setQuery] = useState("");

  const filteredSymbols = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return symbols.slice(0, 100);
    }
    return search(trimmed, undefined, undefined, 100);
  }, [symbols, query, search]);

  return (
    <div className="flex h-full w-full flex-col bg-background text-foreground text-xs select-none">
      {/* Search Header */}
      <div className="p-2 border-b border-border/50">
        <div className="relative flex items-center">
          <Search className="absolute left-2.5 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search symbols..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full h-7 pl-8 pr-2 bg-muted/40 rounded border border-border/60 text-xs focus:outline-none focus:border-primary/80 transition-colors"
          />
        </div>
      </div>

      {/* Symbol List */}
      <div className="flex-1 overflow-y-auto">
        {!isLoaded ? (
          <div className="p-4 text-center text-muted-foreground">Loading symbols...</div>
        ) : filteredSymbols.length === 0 ? (
          <div className="p-4 text-center text-muted-foreground">No symbols found</div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-muted/70 backdrop-blur-xs text-[10px] uppercase font-semibold text-muted-foreground border-b border-border/40">
              <tr>
                <th className="py-1.5 px-3">Symbol</th>
                <th className="py-1.5 px-3">Description</th>
                <th className="py-1.5 px-3 text-right">Exch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/20">
              {filteredSymbols.map((item) => {
                const isSelected = selectedSymbol === item.s;
                const tickerOnly = item.n || (item.s.includes(":") ? item.s.split(":")[1] : item.s);
                return (
                  <ContextMenu key={item.s}>
                    <ContextMenuTrigger asChild>
                      <tr
                        onClick={() => setSelectedSymbol(item.s)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-primary/20 hover:bg-primary/25 font-medium"
                            : "hover:bg-muted/40"
                        }`}
                      >
                        <td className="py-1.5 px-3 font-semibold text-foreground">
                          {item.n}
                        </td>
                        <td className="py-1.5 px-3 text-muted-foreground truncate max-w-[180px]">
                          {item.d}
                        </td>
                        <td className="py-1.5 px-3 text-right text-[10px] text-muted-foreground font-mono">
                          {item.exch}
                        </td>
                      </tr>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="min-w-[180px]">
                      <ContextMenuLabel className="font-mono text-[10px] text-muted-foreground">
                        {item.s}
                      </ContextMenuLabel>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onSelect={() =>
                          showOrderDialog({
                            symbol: item.s,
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
                            symbol: item.s,
                            transactionType: "SELL",
                          })
                        }
                        className="text-destructive focus:text-destructive"
                      >
                        Sell on Kite…
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onSelect={() =>
                          useAlertDialog.getState().openCreate({ symbol: item.s })
                        }
                      >
                        Add alert…
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        onSelect={() => {
                          void navigator.clipboard?.writeText(tickerOnly ?? "");
                        }}
                      >
                        Copy ticker
                      </ContextMenuItem>
                      <ContextMenuItem
                        onSelect={() => {
                          void navigator.clipboard?.writeText(item.s);
                        }}
                      >
                        Copy full symbol
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
