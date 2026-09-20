/**
 * KiteOrdersWidget — Live Orders Book & GTT Triggers widget for Zerodha Kite.
 * Real-time order status tracking, open order cancellation, and GTT trigger monitoring.
 * Zero non-null assertions (!).
 */

import React, { useMemo, useState } from "react";
import { ListChecks, Pencil, Plus, Trash2, X } from "lucide-react";
import type { WidgetProps } from "../../../types/layout.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useKiteStore } from "../../../stores/kite-store.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { kiteClient, type KiteGtt, type KiteOrder } from "../../../lib/kite/kite-client.js";
import { AccountPicker } from "./account-picker.js";
import { RefreshIntervalPicker } from "./refresh-interval-picker.js";
import { KiteStatusBanner } from "./kite-status.js";
import { LastRefreshed } from "./last-refreshed.js";
import { formatInt, formatPrice } from "./kite-formatting.js";
import { useGtts, useOrders } from "./use-kite-data.js";
import { EmptyState } from "../../ui/empty-state.js";

interface OrdersSettings {
  accountId?: string | null;
  tab?: "orders" | "gtt";
  refreshSeconds?: number;
}

const OPEN_STATUSES = new Set([
  "OPEN",
  "OPEN PENDING",
  "TRIGGER PENDING",
  "MODIFY PENDING",
  "PUT ORDER REQ RECEIVED",
  "VALIDATION PENDING",
]);

const STATUS_PILL: Record<string, string> = {
  COMPLETE: "bg-emerald-500/15 text-emerald-500",
  REJECTED: "bg-rose-500/15 text-rose-500",
  CANCELLED: "bg-muted text-muted-foreground",
  OPEN: "bg-primary/15 text-primary",
  "TRIGGER PENDING": "bg-amber-500/15 text-amber-500",
  ACTIVE: "bg-primary/15 text-primary",
  TRIGGERED: "bg-emerald-500/15 text-emerald-500",
  DISABLED: "bg-muted text-muted-foreground",
  EXPIRED: "bg-muted text-muted-foreground",
};

export interface KiteOrdersWidgetProps extends WidgetProps {
  mainTabsSlot?: React.ReactNode;
}

export function KiteOrdersWidget(props: KiteOrdersWidgetProps): React.ReactElement {
  const settings = props.settings as OrdersSettings;
  const defaultAccountId = useKiteStore((s) => s.defaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);

  const accountId = settings.accountId ?? defaultAccountId ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const tab = settings.tab ?? "orders";
  const setTab = (t: "orders" | "gtt") => props.onSettingsChange({ tab: t });

  const refreshSeconds = settings.refreshSeconds ?? 15;
  const setRefreshSeconds = (s: number) => props.onSettingsChange({ refreshSeconds: s });

  const [orderFilter, setOrderFilter] = useState<"all" | "open" | "complete">("all");

  const orders = useOrders(accountId, tab === "orders" ? refreshSeconds * 1000 : 0);
  const gtts = useGtts(accountId, tab === "gtt" ? refreshSeconds * 1000 : 0);

  const activeAccount = useKiteStore((s) =>
    accountId ? (s.accounts.find((a) => a.id === accountId) ?? null) : null,
  );

  const handleCancelOrder = async (o: KiteOrder) => {
    if (!activeAccount) return;
    if (window.confirm(`Cancel order ${o.tradingsymbol} ${o.transaction_type} ${o.quantity}?`)) {
      await kiteClient.cancelOrder(activeAccount, o.variety, o.order_id);
      orders.refresh();
    }
  };

  const handleCancelGtt = async (g: KiteGtt) => {
    if (!activeAccount) return;
    if (window.confirm(`Delete GTT trigger for ${g.condition.tradingsymbol}?`)) {
      await kiteClient.cancelGtt(activeAccount, g.id);
      gtts.refresh();
    }
  };

  const handleRowClick = (symbol: string) => {
    useLayoutStore.getState().updateGlobalContext({ symbol });
  };

  const filteredOrders = useMemo(() => {
    const list = orders.data ?? [];
    return list
      .filter((r) => {
        if (orderFilter === "open") return OPEN_STATUSES.has(r.status);
        if (orderFilter === "complete") return r.status === "COMPLETE";
        return true;
      })
      .sort((a, b) =>
        (b.order_timestamp ?? "").localeCompare(a.order_timestamp ?? ""),
      );
  }, [orders.data, orderFilter]);

  const rawGtts = gtts.data ?? [];

  return (
    <div className="flex h-full flex-col bg-card select-none">
      {/* Top Toolbar */}
      <div className="flex items-center gap-1.5 border-b border-border bg-topbar px-2 py-1 shrink-0 text-xs">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
        {props.mainTabsSlot}

        <div className="flex rounded border border-border bg-input p-0.5 ml-1">
          <button
            type="button"
            onClick={() => setTab("orders")}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              tab === "orders"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => setTab("gtt")}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              tab === "gtt"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            GTT
          </button>
        </div>

        {tab === "orders" && (
          <div className="flex items-center gap-1 ml-2 text-[10px]">
            <button
              type="button"
              onClick={() => setOrderFilter("all")}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                orderFilter === "all"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setOrderFilter("open")}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                orderFilter === "open"
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => setOrderFilter("complete")}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                orderFilter === "complete"
                  ? "bg-emerald-500/10 text-emerald-500"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Complete
            </button>
          </div>
        )}

        <span className="ml-auto" />
        <RefreshIntervalPicker
          value={refreshSeconds}
          onChange={setRefreshSeconds}
        />
      </div>

      <KiteStatusBanner accountId={accountId} />

      {/* Errors */}
      {tab === "orders" && orders.error && (
        <div className="p-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20 shrink-0">
          {orders.error}
        </div>
      )}
      {tab === "gtt" && gtts.error && (
        <div className="p-2 text-xs text-destructive bg-destructive/10 border-b border-destructive/20 shrink-0">
          {gtts.error}
        </div>
      )}

      {/* Table Body */}
      <div className="flex-1 overflow-auto">
        {tab === "orders" ? (
          filteredOrders.length === 0 && !orders.loading ? (
            <EmptyState
              icon={<ListChecks className="h-6 w-6" />}
              title="No orders found"
              body={
                accountId
                  ? "No orders match the selected filter in your Zerodha account."
                  : "Select or add a Kite account to view your live orders."
              }
            />
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-card border-b border-border">
                <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-2.5 py-1.5 text-left font-medium">Status</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Side</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Instrument</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Qty</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Price</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Type</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Time</th>
                  <th className="px-2.5 py-1.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((o) => {
                  const isOpen = OPEN_STATUSES.has(o.status);
                  return (
                    <tr
                      key={o.order_id}
                      onClick={() => handleRowClick(`${o.exchange}:${o.tradingsymbol}`)}
                      className="cursor-pointer border-b border-border/50 hover:bg-muted/40 transition-colors"
                      title="Click to view chart"
                    >
                      <td className="whitespace-nowrap px-2.5 py-1.5">
                        <span
                          className={`inline-block rounded-sm px-1.5 py-0.5 text-[10px] font-medium ${
                            STATUS_PILL[o.status] ?? "bg-muted text-muted-foreground"
                          }`}
                        >
                          {o.status}
                        </span>
                      </td>
                      <td
                        className={`whitespace-nowrap px-2.5 py-1.5 font-medium ${
                          o.transaction_type === "BUY"
                            ? "text-emerald-500"
                            : "text-rose-500"
                        }`}
                      >
                        {o.transaction_type}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5">
                        <div className="flex flex-col leading-tight">
                          <span className="font-semibold text-foreground">
                            {o.tradingsymbol}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {o.exchange} • {o.product}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono">
                        {formatInt(o.filled_quantity)}/{formatInt(o.quantity)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono">
                        {formatPrice(o.average_price > 0 ? o.average_price : o.price)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-muted-foreground text-[11px]">
                        {o.order_type}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-muted-foreground text-[11px]">
                        {(o.order_timestamp ?? "").slice(11, 19)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right">
                        {isOpen && (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title="Modify Order"
                              onClick={(e) => {
                                e.stopPropagation();
                                useKiteOrderDialog.getState().show({
                                  accountId: accountId ?? undefined,
                                  symbol: `${o.exchange}:${o.tradingsymbol}`,
                                  transactionType: o.transaction_type,
                                  quantity: o.quantity,
                                  lastPrice: o.price > 0 ? o.price : undefined,
                                  variety: o.variety as any,
                                });
                              }}
                              className="rounded p-1 text-primary hover:bg-primary/10 transition-colors"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              title="Cancel Order"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCancelOrder(o);
                              }}
                              className="rounded p-1 text-rose-500 hover:bg-rose-500/10 transition-colors"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : (
          rawGtts.length === 0 && !gtts.loading ? (
            <EmptyState
              icon={<ListChecks className="h-6 w-6" />}
              title="No GTT triggers"
              body={
                accountId
                  ? "No active Good-Till-Triggered (GTT) orders found in your Zerodha account."
                  : "Select or add a Kite account to view your GTT triggers."
              }
            />
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-card border-b border-border">
                <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-2.5 py-1.5 text-left font-medium">Instrument</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Status</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Type</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Trigger</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">LTP</th>
                  <th className="px-2.5 py-1.5 text-left font-medium">Legs</th>
                  <th className="px-2.5 py-1.5 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {rawGtts.map((g) => (
                  <tr
                    key={g.id}
                    onClick={() =>
                      handleRowClick(`${g.condition.exchange}:${g.condition.tradingsymbol}`)
                    }
                    className="cursor-pointer border-b border-border/50 hover:bg-muted/40 transition-colors"
                    title="Click to view chart"
                  >
                    <td className="whitespace-nowrap px-2.5 py-1.5">
                      <div className="flex flex-col leading-tight">
                        <span className="font-semibold text-foreground">
                          {g.condition.tradingsymbol}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {g.condition.exchange}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5">
                      <span
                        className={`inline-block rounded-sm px-1.5 py-0.5 text-[10px] font-medium ${
                          STATUS_PILL[g.status.toUpperCase()] ?? "bg-muted text-muted-foreground"
                        }`}
                      >
                        {g.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-muted-foreground text-[11px]">
                      {g.type}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono">
                      {g.condition.trigger_values.map((v: number) => formatPrice(v)).join(" / ")}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-mono">
                      {formatPrice(g.condition.last_price)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-muted-foreground text-[11px]">
                      {g.orders
                        .map(
                          (o: { transaction_type: string; quantity: number; price: number }) =>
                            `${o.transaction_type} ${o.quantity} @ ${formatPrice(o.price)}`,
                        )
                        .join(" • ")}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right">
                      {g.status === "active" && (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Edit GTT Trigger"
                            onClick={(e) => {
                              e.stopPropagation();
                              useKiteOrderDialog.getState().show({
                                accountId: accountId ?? undefined,
                                mode: "gtt",
                                symbol: `${g.condition.exchange}:${g.condition.tradingsymbol}`,
                                gttEdit: {
                                  triggerId: g.id,
                                  type: g.type,
                                  lastPrice: g.condition.last_price,
                                  triggerValues: g.condition.trigger_values,
                                  legs: g.orders.map((ord: any) => ({
                                    transactionType: ord.transaction_type,
                                    quantity: ord.quantity,
                                    product: ord.product ?? "CNC",
                                    price: ord.price,
                                  })),
                                },
                              });
                            }}
                            className="rounded p-1 text-primary hover:bg-primary/10 transition-colors"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            title="Delete GTT Trigger"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCancelGtt(g);
                            }}
                            className="rounded p-1 text-rose-500 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      <LastRefreshed
        lastFetchedAt={tab === "orders" ? orders.lastFetchedAt : gtts.lastFetchedAt}
        refreshing={tab === "orders" ? orders.loading : gtts.loading}
        onRefresh={tab === "orders" ? orders.refresh : gtts.refresh}
        pollSeconds={refreshSeconds}
        countSlot={
          tab === "orders"
            ? `${filteredOrders.length} orders`
            : `${rawGtts.length} GTT triggers`
        }
      />
    </div>
  );
}
