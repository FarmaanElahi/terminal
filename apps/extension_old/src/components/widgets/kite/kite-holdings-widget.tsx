import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import { KiteColumnPicker } from "./kite-column-picker.js";
import { RefreshIntervalPicker } from "./refresh-interval-picker.js";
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
import { KiteStatusBanner } from "./kite-status.js";
import { LastRefreshed } from "./last-refreshed.js";
import { useHoldings, type KiteHolding } from "./use-kite-data.js";

interface HoldingsSettings {
  accountId?: string | null;
  columns?: string[];
  refreshSeconds?: number;
}

export function KiteHoldingsWidget(props: WidgetProps): React.ReactElement {
  const settings = props.settings as HoldingsSettings;
  const defaultAccount = usePrefsStore((s) => s.settings.kiteDefaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);
  const accountId =
    settings.accountId ?? defaultAccount ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const columns = useMemo(
    () => resolveColumns(HOLDING_COLUMNS, settings.columns, DEFAULT_HOLDING_COLUMNS),
    [settings.columns],
  );
  const setColumns = (ids: string[]) => props.onSettingsChange({ columns: ids });

  const refreshSeconds = settings.refreshSeconds ?? 30;
  const setRefreshSeconds = (s: number) =>
    props.onSettingsChange({ refreshSeconds: s });

  const { data, loading, error, refresh, lastFetchedAt } = useHoldings(
    accountId,
    refreshSeconds * 1000,
  );
  const holdings = data ?? [];
  const liveLtps = useTvLtps(holdings);
  const enriched = useMemo(
    () => holdings.map((h) => enrichHolding(h, liveLtps.get(tvSymbol(h)))),
    [holdings, liveLtps],
  );
  const showOrderDialog = useKiteOrderDialog((s) => s.show);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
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

      {error !== null ? (
        <div className="px-2 py-2 text-[11px] text-destructive">{error}</div>
      ) : null}

      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="whitespace-nowrap px-2 py-1 text-left font-medium">Symbol</th>
              {columns.map((c) => (
                <th
                  key={c.id}
                  className={`whitespace-nowrap px-2 py-1 font-medium ${
                    c.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {holdings.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No holdings.
                </td>
              </tr>
            ) : null}
            {enriched.map((h) => (
              <HoldingRow
                key={`${h.exchange}:${h.tradingsymbol}`}
                holding={h}
                columns={columns}
                onAction={(side) => {
                  if (accountId === null) return;
                  showOrderDialog({
                    accountId,
                    symbol: `${h.exchange}:${h.tradingsymbol}`,
                    transactionType: side,
                    ...(side === "SELL" ? { quantity: h.quantity } : {}),
                    lastPrice: h.last_price,
                  });
                }}
              />
            ))}
          </tbody>
        </table>
      </div>

      <LastRefreshed
        lastFetchedAt={lastFetchedAt}
        refreshing={loading}
        onRefresh={refresh}
        pollSeconds={refreshSeconds}
        countSlot={`${holdings.length} holding${holdings.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

function HoldingRow({
  holding,
  columns,
  onAction,
}: {
  holding: KiteHolding;
  columns: KiteColumn<KiteHolding>[];
  onAction: (side: "BUY" | "SELL") => void;
}): React.ReactElement {
  const onRowClick = (): void => {
    getBusClient().publishTvSymbol(`${holding.exchange}:${holding.tradingsymbol}`);
  };

  return (
    <tr
      className="group relative cursor-pointer border-b border-border/60 hover:bg-muted/40"
      onClick={onRowClick}
      title={`Open ${holding.exchange}:${holding.tradingsymbol} on TradingView`}
    >
      <td className="whitespace-nowrap px-2 py-1 text-left">
        <div className="flex flex-col leading-tight">
          <span className="font-medium text-foreground">
            {holding.tradingsymbol}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {holding.exchange}
          </span>
        </div>
        {/* Floating Buy / Sell on hover — positioned absolute against the
            <tr>, so the row stays clean by default. Stops click
            propagation so the buttons don't also fire the row's chart
            click. */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-none absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded-sm bg-popover/95 p-0.5 opacity-0 shadow-md ring-1 ring-border transition-opacity group-hover:pointer-events-auto group-hover:opacity-100"
        >
          <button
            type="button"
            onClick={() => onAction("BUY")}
            className="rounded-sm bg-success px-1.5 py-0.5 text-[10px] font-medium text-success-foreground hover:opacity-90"
          >
            Buy
          </button>
          <button
            type="button"
            onClick={() => onAction("SELL")}
            className="rounded-sm bg-destructive px-1.5 py-0.5 text-[10px] font-medium text-destructive-foreground hover:opacity-90"
          >
            Sell
          </button>
        </div>
      </td>
      {columns.map((c) => (
        <td
          key={c.id}
          className={`whitespace-nowrap px-2 py-1 ${
            c.align === "right" ? "text-right font-tabular" : "text-left"
          } ${c.pnlSign === true ? pnlClass(asNumber(c.pick(holding))) : ""}`}
        >
          {formatCell(c, c.pick(holding))}
        </td>
      ))}
    </tr>
  );
}

/** Live LTP subscription via tv-realtime (mirrors the positions widget). */
function useTvLtps(holdings: KiteHolding[]): Map<string, number> {
  const [ltps, setLtps] = useState<Map<string, number>>(new Map());
  const key = holdings.map(tvSymbol).sort().join(",");
  useEffect(() => {
    if (key === "") return;
    const symbols = key.split(",");
    const unsub = getBusClient().subscribe(symbols, (symbol, data) => {
      const lp = typeof data.lp === "number" ? data.lp : undefined;
      if (lp === undefined) return;
      setLtps((prev) => {
        if (prev.get(symbol) === lp) return prev;
        const next = new Map(prev);
        next.set(symbol, lp);
        return next;
      });
    });
    return () => {
      unsub();
    };
  }, [key]);
  return ltps;
}

function tvSymbol(h: KiteHolding): string {
  return `${h.exchange}:${h.tradingsymbol}`;
}

/**
 * Overlay live LTP onto the snapshot. P&L and day change use the
 * combined long + T+1 holding (`quantity + t1_quantity`) — T+1 shares
 * are the user's, just one settlement away, and their value moves with
 * the market every tick. Without this, anything bought today shows a
 * flat zero P&L because Kite's `quantity` field hasn't picked it up
 * yet.
 *
 *   - last_price            ← live ltp
 *   - pnl                   ← (ltp − avg) · (qty + t1_qty)
 *   - day_change            ← (ltp − close_price) · (qty + t1_qty)
 *   - day_change_percentage ← (ltp − close_price) / close_price · 100
 */
function enrichHolding(
  h: KiteHolding,
  liveLtp: number | undefined,
): KiteHolding {
  const ltp = liveLtp ?? h.last_price;
  const dayChangeAbsolute = ltp - h.close_price;
  const totalQty = (h.quantity ?? 0) + (h.t1_quantity ?? 0);
  return {
    ...h,
    last_price: ltp,
    pnl: (ltp - h.average_price) * totalQty,
    day_change: dayChangeAbsolute * totalQty,
    day_change_percentage:
      h.close_price > 0 ? (dayChangeAbsolute / h.close_price) * 100 : 0,
  };
}

function asNumber(v: number | string | null | undefined): number | undefined {
  return typeof v === "number" ? v : undefined;
}

function formatCell<R>(
  c: KiteColumn<R>,
  v: number | string | null | undefined,
): React.ReactNode {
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
