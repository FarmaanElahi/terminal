/**
 * KiteHoldingsWidget — Demat Portfolio Holdings widget for Zerodha Kite.
 * Calculates total investment, portfolio valuation, total P&L, and day's change.
 * Zero non-null assertions (!).
 */

import React, { useMemo } from "react";
import { Landmark } from "lucide-react";
import type { WidgetProps } from "../../../types/layout.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import { AccountPicker } from "./account-picker.js";
import { RefreshIntervalPicker } from "./refresh-interval-picker.js";
import { KiteColumnPicker } from "./kite-column-picker.js";
import { KiteStatusBanner } from "./kite-status.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { LastRefreshed } from "./last-refreshed.js";
import {
  DEFAULT_HOLDING_COLUMNS,
  HOLDING_COLUMNS,
  resolveColumns,
  type KiteColumn,
} from "./kite-columns.js";
import {
  formatInt,
  formatPct,
  formatPnl,
  formatPrice,
  pnlClass,
} from "./kite-formatting.js";
import { useHoldings } from "./use-kite-data.js";
import type { KiteHolding } from "../../../lib/kite/kite-client.js";
import { EmptyState } from "../../ui/empty-state.js";

interface HoldingsSettings {
  accountId?: string | null;
  columns?: string[];
  refreshSeconds?: number;
}

export interface KiteHoldingsWidgetProps extends WidgetProps {
  mainTabsSlot?: React.ReactNode;
}

export function KiteHoldingsWidget(props: KiteHoldingsWidgetProps): React.ReactElement {
  const settings = props.settings as HoldingsSettings;
  const defaultAccountId = useKiteStore((s) => s.defaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);

  const accountId = settings.accountId ?? defaultAccountId ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const columns = useMemo(
    () => resolveColumns(HOLDING_COLUMNS, settings.columns, DEFAULT_HOLDING_COLUMNS),
    [settings.columns],
  );
  const setColumns = (ids: string[]) => props.onSettingsChange({ columns: ids });

  const refreshSeconds = settings.refreshSeconds ?? 30;
  const setRefreshSeconds = (s: number) => props.onSettingsChange({ refreshSeconds: s });

  const { data, loading, error, refresh, lastFetchedAt } = useHoldings(
    accountId,
    refreshSeconds * 1000,
  );

  const holdings = data ?? [];

  // Compute portfolio metrics
  const { totalInvested, totalCurrent, totalPnl, dayChange } = useMemo(() => {
    let invested = 0;
    let current = 0;
    let pnl = 0;
    let day = 0;

    for (const h of holdings) {
      const qty = (h.quantity ?? 0) + (h.t1_quantity ?? 0);
      const inv = qty * (h.average_price ?? 0);
      const cur = qty * (h.last_price ?? 0);
      invested += inv;
      current += cur;
      pnl += h.pnl ?? (cur - inv);
      day += h.day_change ?? 0;
    }
    return {
      totalInvested: invested,
      totalCurrent: current,
      totalPnl: pnl,
      dayChange: day,
    };
  }, [holdings]);

  const totalPnlPct = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;

  const handleRowClick = (h: KiteHolding) => {
    const symbol = `${h.exchange}:${h.tradingsymbol}`;
    useLayoutStore.getState().updateGlobalContext({ symbol });
  };

  return (
    <div className="flex h-full flex-col bg-card select-none">
      {/* Top Toolbar */}
      <div className="flex items-center gap-1.5 border-b border-border bg-topbar px-2 py-1 shrink-0 text-xs">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
        {props.mainTabsSlot}
        <span className="ml-auto" />
        <RefreshIntervalPicker
          value={refreshSeconds}
          onChange={setRefreshSeconds}
        />
        <KiteColumnPicker
          registry={HOLDING_COLUMNS}
          defaults={DEFAULT_HOLDING_COLUMNS}
          value={columns.map((c) => c.id)}
          onChange={setColumns}
        />
      </div>

      <KiteStatusBanner accountId={accountId} />

      {/* Portfolio Summary Header */}
      <div className="grid grid-cols-4 gap-2 border-b border-border bg-muted/20 px-3 py-1.5 text-xs shrink-0">
        <div>
          <span className="text-[10px] text-muted-foreground block">Invested</span>
          <span className="font-mono font-medium text-foreground">
            ₹{formatPrice(totalInvested)}
          </span>
        </div>
        <div>
          <span className="text-[10px] text-muted-foreground block">Current Value</span>
          <span className="font-mono font-medium text-foreground">
            ₹{formatPrice(totalCurrent)}
          </span>
        </div>
        <div>
          <span className="text-[10px] text-muted-foreground block">Total P&L</span>
          <span className={`font-mono font-medium ${pnlClass(totalPnl)}`}>
            {formatPnl(totalPnl)} ({formatPct(totalPnlPct)})
          </span>
        </div>
        <div>
          <span className="text-[10px] text-muted-foreground block">Day's Change</span>
          <span className={`font-mono font-medium ${pnlClass(dayChange)}`}>
            {formatPnl(dayChange)}
          </span>
        </div>
      </div>

      {error && (
        <div className="p-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20 shrink-0">
          {error}
        </div>
      )}

      {/* Table Body */}
      <div className="flex-1 overflow-auto">
        {holdings.length === 0 && !loading ? (
          <EmptyState
            icon={<Landmark className="h-6 w-6" />}
            title="No demat holdings"
            body={
              accountId
                ? "No long-term holdings found in your Zerodha Demat account."
                : "Select or add a Kite account to view your Demat holdings."
            }
          />
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-card border-b border-border">
              <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium">Instrument</th>
                {columns.map((c) => (
                  <th
                    key={c.id}
                    className={`whitespace-nowrap px-2.5 py-1.5 font-medium ${
                      c.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr
                  key={`${h.exchange}:${h.tradingsymbol}`}
                  onClick={() => handleRowClick(h)}
                  className="group relative cursor-pointer border-b border-border/50 hover:bg-muted/40 transition-colors"
                  title="Click to view chart"
                >
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-left">
                    <div className="flex flex-col leading-tight">
                      <span className="font-semibold text-foreground">
                        {h.tradingsymbol}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {h.exchange}
                      </span>
                    </div>
                  </td>
                  {columns.map((c, idx) => {
                    const rawVal = c.pick(h);
                    const isPnl = c.pnlSign;
                    const numVal = typeof rawVal === "number" ? rawVal : undefined;
                    const isLast = idx === columns.length - 1;

                    return (
                      <td
                        key={c.id}
                        className={`whitespace-nowrap px-2.5 py-1.5 ${
                          c.align === "right" ? "text-right font-mono" : "text-left"
                        } ${isPnl ? pnlClass(numVal) : "text-foreground"} ${isLast ? "relative" : ""}`}
                      >
                        {formatCellValue(c, rawVal)}
                        {isLast && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="pointer-events-none absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded bg-popover/95 p-0.5 opacity-0 shadow-md ring-1 ring-border transition-opacity group-hover:pointer-events-auto group-hover:opacity-100"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                useKiteOrderDialog.getState().show({
                                  accountId,
                                  symbol: `${h.exchange}:${h.tradingsymbol}`,
                                  transactionType: "BUY",
                                  lastPrice: h.last_price,
                                });
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
                              title="Add to holding"
                            >
                              Add
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const totalQty = (h.quantity ?? 0) + (h.t1_quantity ?? 0);
                                useKiteOrderDialog.getState().show({
                                  accountId,
                                  symbol: `${h.exchange}:${h.tradingsymbol}`,
                                  transactionType: "SELL",
                                  lockTransactionType: true,
                                  quantity: totalQty > 0 ? totalQty : 1,
                                  lastPrice: h.last_price,
                                });
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              title="Exit holding"
                            >
                              Exit
                            </button>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <LastRefreshed
        lastFetchedAt={lastFetchedAt}
        refreshing={loading}
        onRefresh={refresh}
        pollSeconds={refreshSeconds}
        countSlot={`${holdings.length} ${holdings.length === 1 ? "holding" : "holdings"}`}
      />
    </div>
  );
}

function formatCellValue<R>(
  c: KiteColumn<R>,
  v: number | string | null | undefined,
): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  switch (c.format) {
    case "price":
      return formatPrice(v);
    case "int":
      return formatInt(v);
    case "pct":
      return formatPct(v);
    case "pnl":
      return formatPnl(v);
    case "raw":
    default:
      return String(v);
  }
}
