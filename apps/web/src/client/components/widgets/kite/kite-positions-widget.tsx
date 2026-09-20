/**
 * KitePositionsWidget — Open & Day Trading Positions widget for Zerodha Kite.
 * Real-time P&L calculations, column customization, auto-refresh, and symbol linking.
 * Zero non-null assertions (!).
 */

import React, { useMemo, useState } from "react";
import { Briefcase, TrendingDown, TrendingUp } from "lucide-react";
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
  DEFAULT_POSITION_COLUMNS,
  POSITION_COLUMNS,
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
import { usePositions } from "./use-kite-data.js";
import type { KitePosition } from "../../../lib/kite/kite-client.js";
import { EmptyState } from "../../ui/empty-state.js";

interface PositionsSettings {
  accountId?: string | null;
  columns?: string[];
  refreshSeconds?: number;
  tab?: "net" | "day";
}

export interface KitePositionsWidgetProps extends WidgetProps {
  mainTabsSlot?: React.ReactNode;
}

export function KitePositionsWidget(props: KitePositionsWidgetProps): React.ReactElement {
  const settings = props.settings as PositionsSettings;
  const defaultAccountId = useKiteStore((s) => s.defaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);

  const accountId = settings.accountId ?? defaultAccountId ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const columns = useMemo(
    () => resolveColumns(POSITION_COLUMNS, settings.columns, DEFAULT_POSITION_COLUMNS),
    [settings.columns],
  );
  const setColumns = (ids: string[]) => props.onSettingsChange({ columns: ids });

  const refreshSeconds = settings.refreshSeconds ?? 10;
  const setRefreshSeconds = (s: number) => props.onSettingsChange({ refreshSeconds: s });

  const [tab, setTab] = useState<"net" | "day">(settings.tab ?? "net");
  const handleTabChange = (t: "net" | "day") => {
    setTab(t);
    props.onSettingsChange({ tab: t });
  };

  const { data, loading, error, refresh, lastFetchedAt } = usePositions(
    accountId,
    refreshSeconds * 1000,
  );

  const rawPositions = tab === "net" ? (data?.net ?? []) : (data?.day ?? []);

  // Compute totals
  const { totalPnl, totalMtm } = useMemo(() => {
    let pnl = 0;
    let mtm = 0;
    for (const p of rawPositions) {
      pnl += p.pnl ?? 0;
      mtm += p.m2m ?? 0;
    }
    return { totalPnl: pnl, totalMtm: mtm };
  }, [rawPositions]);

  const handleRowClick = (pos: KitePosition) => {
    const symbol = `${pos.exchange}:${pos.tradingsymbol}`;
    useLayoutStore.getState().updateGlobalContext({ symbol });
  };

  return (
    <div className="flex h-full flex-col bg-card select-none">
      {/* Top Toolbar */}
      <div className="flex items-center gap-1.5 border-b border-border bg-topbar px-2 py-1 shrink-0 text-xs">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
        {props.mainTabsSlot}

        {/* Tab Net vs Day */}
        <div className="flex rounded border border-border bg-input p-0.5 ml-1">
          <button
            type="button"
            onClick={() => handleTabChange("net")}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              tab === "net"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Net
          </button>
          <button
            type="button"
            onClick={() => handleTabChange("day")}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              tab === "day"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Day
          </button>
        </div>

        <span className="ml-auto" />

        <RefreshIntervalPicker
          value={refreshSeconds}
          onChange={setRefreshSeconds}
        />
        <KiteColumnPicker
          registry={POSITION_COLUMNS}
          defaults={DEFAULT_POSITION_COLUMNS}
          value={columns.map((c) => c.id)}
          onChange={setColumns}
        />
      </div>

      <KiteStatusBanner accountId={accountId} />

      {/* Subheader / Summary bar */}
      <div className="flex items-center justify-between border-b border-border bg-muted/20 px-3 py-1 text-xs shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-muted-foreground">
            Total P&L:{" "}
            <strong className={`font-mono ${pnlClass(totalPnl)}`}>
              {formatPnl(totalPnl)}
            </strong>
          </span>
          <span className="text-muted-foreground">
            M2M:{" "}
            <strong className={`font-mono ${pnlClass(totalMtm)}`}>
              {formatPnl(totalMtm)}
            </strong>
          </span>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {rawPositions.length} {rawPositions.length === 1 ? "position" : "positions"}
        </span>
      </div>

      {error && (
        <div className="p-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20 shrink-0">
          {error}
        </div>
      )}

      {/* Table Body */}
      <div className="flex-1 overflow-auto">
        {rawPositions.length === 0 && !loading ? (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="No open positions"
            body={
              accountId
                ? "No active positions found in your Kite account for today."
                : "Select or add a Kite account to view your portfolio positions."
            }
          />
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-card border-b border-border">
              <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium">Symbol</th>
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
              {rawPositions.map((pos) => (
                <tr
                  key={`${pos.exchange}:${pos.tradingsymbol}:${pos.product}`}
                  onClick={() => handleRowClick(pos)}
                  className="group relative cursor-pointer border-b border-border/50 hover:bg-muted/40 transition-colors"
                  title="Click to view chart"
                >
                  <td className="whitespace-nowrap px-2.5 py-1.5 text-left">
                    <div className="flex flex-col leading-tight">
                      <span className="font-semibold text-foreground">
                        {pos.tradingsymbol}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {pos.exchange} • {pos.product}
                      </span>
                    </div>
                  </td>
                  {columns.map((c, idx) => {
                    const rawVal = c.pick(pos);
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
                                  symbol: `${pos.exchange}:${pos.tradingsymbol}`,
                                  transactionType: "BUY",
                                  lastPrice: pos.last_price,
                                });
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
                              title="Buy more"
                            >
                              B
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                useKiteOrderDialog.getState().show({
                                  accountId,
                                  symbol: `${pos.exchange}:${pos.tradingsymbol}`,
                                  transactionType: "SELL",
                                  lastPrice: pos.last_price,
                                });
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              title="Sell"
                            >
                              S
                            </button>
                            {pos.quantity !== 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const isLong = pos.quantity > 0;
                                  useKiteOrderDialog.getState().show({
                                    accountId,
                                    symbol: `${pos.exchange}:${pos.tradingsymbol}`,
                                    transactionType: isLong ? "SELL" : "BUY",
                                    lockTransactionType: true,
                                    quantity: Math.abs(pos.quantity),
                                    lastPrice: pos.last_price,
                                  });
                                }}
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-muted text-foreground hover:bg-muted/80 border border-border/80"
                                title="Square off position"
                              >
                                {pos.quantity > 0 ? "Exit" : "Cover"}
                              </button>
                            )}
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
        countSlot={`${rawPositions.length} pos`}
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
