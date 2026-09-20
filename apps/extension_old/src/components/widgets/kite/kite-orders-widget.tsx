import { Edit2, Plus, Trash2, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { KiteOrder } from "../../../lib/protocol.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import {
  formatInt,
  formatPrice,
} from "./kite-formatting.js";
import { KiteStatusBanner } from "./kite-status.js";
import { LastRefreshed } from "./last-refreshed.js";
import { useGtts, useOrders, type KiteGtt } from "./use-kite-data.js";

interface OrdersSettings {
  accountId?: string | null;
  tab?: Tab;
}

type Tab = "orders" | "gtt";

const OPEN_STATUSES = new Set([
  "OPEN",
  "OPEN PENDING",
  "TRIGGER PENDING",
  "MODIFY PENDING",
  "PUT ORDER REQ RECEIVED",
  "VALIDATION PENDING",
]);

const STATUS_PILL: Record<string, string> = {
  COMPLETE: "bg-success/15 text-success",
  REJECTED: "bg-destructive/15 text-destructive",
  CANCELLED: "bg-muted text-muted-foreground",
  OPEN: "bg-primary/15 text-primary",
  "TRIGGER PENDING": "bg-warning/15 text-warning",
};

export function KiteOrdersWidget(props: WidgetProps): React.ReactElement {
  const settings = props.settings as OrdersSettings;
  const defaultAccount = usePrefsStore((s) => s.settings.kiteDefaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);
  const accountId =
    settings.accountId ?? defaultAccount ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });
  const tab: Tab = settings.tab ?? "orders";
  const setTab = (t: Tab) => props.onSettingsChange({ tab: t });

  const showOrderDialog = useKiteOrderDialog((s) => s.show);
  const orders = useOrders(accountId);
  const gtts = useGtts(accountId);

  // Subscribe to live order updates so the SW knows we want them (the hub
  // only opens the WS when a client is interested).
  useEffect(() => {
    if (accountId === null) return;
    return getBusClient().subscribeKiteOrders(accountId, () => {
      // The order hooks refresh themselves on every event.
    });
  }, [accountId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
        <div className="flex rounded-sm border border-border bg-input p-0.5">
          <TabButton active={tab === "orders"} onClick={() => setTab("orders")}>
            Orders
          </TabButton>
          <TabButton active={tab === "gtt"} onClick={() => setTab("gtt")}>
            GTT
          </TabButton>
        </div>
        <span className="ml-auto" />
        <button
          type="button"
          onClick={() => {
            if (accountId === null) return;
            showOrderDialog({ accountId, mode: tab === "gtt" ? "gtt" : "regular" });
          }}
          className="flex items-center gap-1 rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
        >
          <Plus className="h-3 w-3" />
          New
        </button>
      </div>

      <KiteStatusBanner accountId={accountId} />

      {tab === "orders" ? (
        <OrdersTable
          accountId={accountId}
          rows={orders.data ?? []}
          loading={orders.loading}
          error={orders.error}
          onModify={(order) => {
            if (accountId === null) return;
            showOrderDialog({
              accountId,
              symbol: `${order.exchange}:${order.tradingsymbol}`,
              transactionType: order.transaction_type,
              lockTransactionType: true,
              quantity: order.quantity,
              lastPrice: order.average_price > 0 ? order.average_price : order.price,
              variety:
                order.variety === "regular" || order.variety === "amo" || order.variety === "co"
                  ? order.variety
                  : "regular",
            });
          }}
          onCancel={async (order) => {
            if (accountId === null) return;
            try {
              await getBusClient().callKiteRest(accountId, "orders.cancel", {
                variety: order.variety,
                order_id: order.order_id,
              });
              orders.refresh();
            } catch (err) {
              console.warn("[kite] cancel failed:", err);
            }
          }}
        />
      ) : (
        <GttTable
          accountId={accountId}
          rows={gtts.data ?? []}
          loading={gtts.loading}
          error={gtts.error}
          onEdit={(g) => {
            if (accountId === null) return;
            const product =
              g.orders[0]?.product === "CNC" ||
              g.orders[0]?.product === "NRML" ||
              g.orders[0]?.product === "MIS"
                ? (g.orders[0].product as "CNC" | "NRML" | "MIS")
                : "CNC";
            const leg0 = g.orders[0];
            showOrderDialog({
              accountId,
              symbol: `${g.condition.exchange}:${g.condition.tradingsymbol}`,
              mode: "gtt",
              transactionType: leg0?.transaction_type ?? "BUY",
              quantity: leg0?.quantity ?? 1,
              gttEdit: {
                triggerId: g.id,
                type: g.type,
                lastPrice: g.condition.last_price,
                triggerValues: g.condition.trigger_values,
                legs: g.orders.map((o) => ({
                  transactionType: o.transaction_type,
                  quantity: o.quantity,
                  product:
                    o.product === "CNC" ||
                    o.product === "NRML" ||
                    o.product === "MIS"
                      ? (o.product as "CNC" | "NRML" | "MIS")
                      : product,
                  price: o.price,
                })),
              },
            });
          }}
          onCancel={async (id) => {
            if (accountId === null) return;
            try {
              await getBusClient().callKiteRest(accountId, "gtt.cancel", {
                trigger_id: id,
              });
              gtts.refresh();
            } catch (err) {
              console.warn("[kite] gtt cancel failed:", err);
            }
          }}
        />
      )}

      <LastRefreshed
        lastFetchedAt={tab === "orders" ? orders.lastFetchedAt : gtts.lastFetchedAt}
        refreshing={tab === "orders" ? orders.loading : gtts.loading}
        onRefresh={tab === "orders" ? orders.refresh : gtts.refresh}
        pollSeconds={tab === "gtt" ? 30 : 0}
        countSlot={
          tab === "orders"
            ? `${(orders.data ?? []).length} order${(orders.data ?? []).length === 1 ? "" : "s"}`
            : `${(gtts.data ?? []).length} GTT${(gtts.data ?? []).length === 1 ? "" : "s"}`
        }
      />
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-[3px] px-2 py-0.5 text-[11px] transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function OrdersTable({
  accountId,
  rows,
  loading,
  error,
  onModify,
  onCancel,
}: {
  accountId: string | null;
  rows: KiteOrder[];
  loading: boolean;
  error: string | null;
  onModify: (order: KiteOrder) => void;
  onCancel: (order: KiteOrder) => void;
}): React.ReactElement {
  const [filter, setFilter] = useState<"all" | "open" | "complete">("all");
  const filtered = useMemo(() => {
    return rows
      .filter((r) => {
        if (filter === "open") return OPEN_STATUSES.has(r.status as string);
        if (filter === "complete") return r.status === "COMPLETE";
        return true;
      })
      .sort((a, b) =>
        (b.order_timestamp ?? "").localeCompare(a.order_timestamp ?? ""),
      );
  }, [rows, filter]);

  return (
    <>
      <div className="flex items-center gap-1.5 border-b border-border bg-card px-2 py-1 text-[10px]">
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")}>
          All
        </FilterChip>
        <FilterChip active={filter === "open"} onClick={() => setFilter("open")}>
          Open
        </FilterChip>
        <FilterChip
          active={filter === "complete"}
          onClick={() => setFilter("complete")}
        >
          Complete
        </FilterChip>
      </div>

      {error !== null ? (
        <div className="px-2 py-2 text-[11px] text-destructive">{error}</div>
      ) : null}

      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-2 py-1 text-left font-medium">Status</th>
              <th className="px-2 py-1 text-left font-medium">Side</th>
              <th className="px-2 py-1 text-left font-medium">Symbol</th>
              <th className="px-2 py-1 text-right font-medium">Qty</th>
              <th className="px-2 py-1 text-right font-medium">Avg</th>
              <th className="px-2 py-1 text-left font-medium">Type</th>
              <th className="px-2 py-1 text-left font-medium">Time</th>
              <th className="px-2 py-1 text-right" />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No orders.
                </td>
              </tr>
            ) : null}
            {filtered.map((o) => {
              const isOpen = OPEN_STATUSES.has(o.status as string);
              return (
                <tr
                  key={o.order_id}
                  className="border-b border-border/60 hover:bg-muted/40"
                >
                  <td className="whitespace-nowrap px-2 py-1">
                    <span
                      className={`inline-block rounded-sm px-1.5 py-0.5 text-[10px] font-medium ${
                        STATUS_PILL[o.status as string] ?? "bg-muted text-muted-foreground"
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td
                    className={`whitespace-nowrap px-2 py-1 text-[11px] font-medium ${
                      o.transaction_type === "BUY"
                        ? "text-success"
                        : "text-destructive"
                    }`}
                  >
                    {o.transaction_type}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1">
                    <span className="font-medium">{o.tradingsymbol}</span>
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      {o.exchange}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                    {formatInt(o.filled_quantity)}/{formatInt(o.quantity)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                    {formatPrice(o.average_price > 0 ? o.average_price : o.price)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-[11px] text-muted-foreground">
                    {o.order_type}
                    {o.product !== undefined ? (
                      <span className="ml-1 text-[10px]">/ {o.product}</span>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-[11px] text-muted-foreground">
                    {(o.order_timestamp ?? "").slice(11, 19)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right">
                    {isOpen ? (
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          title="Modify"
                          onClick={() => onModify(o)}
                          className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <Edit2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Cancel"
                          onClick={() => onCancel(o)}
                          className="rounded-sm p-0.5 text-destructive hover:text-destructive/80"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {accountId === null ? (
          <div className="px-2 py-2 text-[11px] text-muted-foreground">
            Pick an account to load orders.
          </div>
        ) : null}
      </div>
    </>
  );
}

function GttTable({
  accountId,
  rows,
  loading,
  error,
  onEdit,
  onCancel,
}: {
  accountId: string | null;
  rows: KiteGtt[];
  loading: boolean;
  error: string | null;
  onEdit: (g: KiteGtt) => void;
  onCancel: (id: number) => void;
}): React.ReactElement {
  return (
    <>
      {error !== null ? (
        <div className="px-2 py-2 text-[11px] text-destructive">{error}</div>
      ) : null}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="whitespace-nowrap px-2 py-1 text-left font-medium">Symbol</th>
              <th className="whitespace-nowrap px-2 py-1 text-left font-medium">Status</th>
              <th className="whitespace-nowrap px-2 py-1 text-left font-medium">Type</th>
              <th className="whitespace-nowrap px-2 py-1 text-right font-medium">Trigger</th>
              <th className="whitespace-nowrap px-2 py-1 text-right font-medium">LTP</th>
              <th className="whitespace-nowrap px-2 py-1 text-left font-medium">Orders</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No GTT triggers.
                </td>
              </tr>
            ) : null}
            {rows.map((g) => (
              <tr
                key={g.id}
                className="group relative border-b border-border/60 hover:bg-muted/40"
              >
                <td className="whitespace-nowrap px-2 py-1 text-left">
                  <div className="flex flex-col leading-tight">
                    <span className="font-medium text-foreground">
                      {g.condition.tradingsymbol}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {g.condition.exchange}
                    </span>
                  </div>
                  {g.status === "active" ? (
                    <div className="pointer-events-none absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded-sm bg-popover/95 p-0.5 opacity-0 shadow-md ring-1 ring-border transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => onEdit(g)}
                        className="flex items-center gap-1 rounded-sm bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground hover:opacity-90"
                      >
                        <Edit2 className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancel(g.id)}
                        className="flex items-center gap-1 rounded-sm bg-destructive px-1.5 py-0.5 text-[10px] font-medium text-destructive-foreground hover:opacity-90"
                      >
                        <Trash2 className="h-3 w-3" />
                        Cancel
                      </button>
                    </div>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-2 py-1">
                  <span
                    className={`inline-block rounded-sm px-1.5 py-0.5 text-[10px] font-medium ${
                      STATUS_PILL[g.status.toUpperCase()] ?? "bg-muted text-muted-foreground"
                    }`}
                  >
                    {g.status}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-[11px] text-muted-foreground">
                  {g.type}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                  {g.condition.trigger_values.map((v) => formatPrice(v)).join(" / ")}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                  {formatPrice(g.condition.last_price)}
                </td>
                <td className="whitespace-nowrap px-2 py-1 text-[11px] text-muted-foreground">
                  {g.orders
                    .map(
                      (o) =>
                        `${o.transaction_type} ${o.quantity} @ ${formatPrice(o.price)}`,
                    )
                    .join(" · ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {accountId === null ? (
          <div className="px-2 py-2 text-[11px] text-muted-foreground">
            Pick an account to load GTTs.
          </div>
        ) : null}
      </div>
    </>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-sm px-2 py-0.5 transition-colors ${
        active
          ? "bg-primary text-primary-foreground"
          : "bg-muted/40 text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
