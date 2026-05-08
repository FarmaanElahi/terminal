import type React from "react";
import { useEffect, useMemo } from "react";

import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import { KiteColumnPicker } from "./kite-column-picker.js";
import { RefreshIntervalPicker } from "./refresh-interval-picker.js";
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
import { KiteStatusBanner } from "./kite-status.js";
import { LastRefreshed } from "./last-refreshed.js";
import { usePositions, type KitePosition } from "./use-kite-data.js";

interface PositionsSettings {
  accountId?: string | null;
  /** Ordered list of column ids selected by the user. */
  columns?: string[];
  /** Auto-refresh interval in seconds; 0 disables. */
  refreshSeconds?: number;
}

export function KitePositionsWidget(props: WidgetProps): React.ReactElement {
  const settings = props.settings as PositionsSettings;
  const defaultAccount = usePrefsStore((s) => s.settings.kiteDefaultAccountId);
  const accounts = useKiteStore((s) => s.accounts);
  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  const accountId =
    settings.accountId ?? defaultAccount ?? accounts[0]?.id ?? null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const columns = useMemo(
    () => resolveColumns(POSITION_COLUMNS, settings.columns, DEFAULT_POSITION_COLUMNS),
    [settings.columns],
  );
  const setColumns = (ids: string[]) => props.onSettingsChange({ columns: ids });

  const refreshSeconds = settings.refreshSeconds ?? 10;
  const setRefreshSeconds = (s: number) =>
    props.onSettingsChange({ refreshSeconds: s });

  const { data, loading, error, refresh, lastFetchedAt } = usePositions(
    accountId,
    refreshSeconds * 1000,
  );
  const positions = useMemo(() => data?.net ?? [], [data]);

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
          registry={POSITION_COLUMNS}
          defaults={DEFAULT_POSITION_COLUMNS}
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
            {positions.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No open positions.
                </td>
              </tr>
            ) : null}
            {positions.map((p) => (
              <PositionRow
                key={`${p.exchange}:${p.tradingsymbol}:${p.product}`}
                position={p}
                columns={columns}
                onAction={(side, opts) => {
                  if (accountId === null) return;
                  showOrderDialog({
                    accountId,
                    symbol: `${p.exchange}:${p.tradingsymbol}`,
                    transactionType: side,
                    lockTransactionType: opts?.lock ?? false,
                    ...(opts?.quantity !== undefined ? { quantity: opts.quantity } : {}),
                    lastPrice: p.last_price,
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
        countSlot={`${positions.length} position${positions.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

interface PositionAction {
  side: "BUY" | "SELL";
  /** When true, the order dialog locks the transaction-type toggle. */
  lock?: boolean;
  /** Pre-fill quantity (used by Exit). */
  quantity?: number;
}

function PositionRow({
  position,
  columns,
  onAction,
}: {
  position: KitePosition;
  columns: KiteColumn<KitePosition>[];
  onAction: (
    side: "BUY" | "SELL",
    opts?: { lock?: boolean; quantity?: number },
  ) => void;
}): React.ReactElement {
  const isLong = position.quantity > 0;
  const isShort = position.quantity < 0;

  return (
    // `relative` here scopes the absolute-positioned action overlay below.
    // The overlay sits inside the symbol cell DOM-wise but resolves its
    // `right` against this <tr>, so it always lands at the row's right
    // edge regardless of which cell is visually last.
    <tr className="group relative border-b border-border/60 hover:bg-muted/40">
      <td className="whitespace-nowrap px-2 py-1 text-left">
        <div className="flex flex-col leading-tight">
          <span className="font-medium text-foreground">
            {position.tradingsymbol}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {position.exchange}
          </span>
        </div>
        <RowActionsOverlay
          isLong={isLong}
          isShort={isShort}
          quantity={position.quantity}
          onAction={onAction}
        />
      </td>
      {columns.map((c) => (
        <td
          key={c.id}
          className={`whitespace-nowrap px-2 py-1 ${
            c.align === "right" ? "text-right font-tabular" : "text-left"
          } ${c.pnlSign === true ? pnlClass(asNumber(c.pick(position))) : ""}`}
        >
          {formatCell(c, c.pick(position))}
        </td>
      ))}
    </tr>
  );
}

/**
 * Floating Buy / Sell / Exit overlay shown on row hover. Positioned
 * absolute against the parent <tr> (which carries `position: relative`)
 * so it lands at the row's right edge, with a small popover-style
 * background to occlude whatever cell content sits beneath it.
 *
 * `pointer-events-none` until the row is hovered prevents the invisible
 * overlay from stealing clicks intended for the row itself.
 */
function RowActionsOverlay({
  isLong,
  isShort,
  quantity,
  onAction,
}: {
  isLong: boolean;
  isShort: boolean;
  quantity: number;
  onAction: (
    side: "BUY" | "SELL",
    opts?: { lock?: boolean; quantity?: number },
  ) => void;
}): React.ReactElement {
  return (
    <div className="pointer-events-none absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded-sm bg-popover/95 p-0.5 opacity-0 shadow-md ring-1 ring-border transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
      <RowActionButton label="Buy" tone="success" onClick={() => onAction("BUY")} />
      <RowActionButton
        label="Sell"
        tone="destructive"
        onClick={() => onAction("SELL")}
      />
      {isLong || isShort ? (
        <RowActionButton
          label={isLong ? "Exit" : "Cover"}
          tone="secondary"
          onClick={() =>
            onAction(isLong ? "SELL" : "BUY", {
              lock: true,
              quantity: Math.abs(quantity),
            })
          }
        />
      ) : null}
    </div>
  );
}

function RowActionButton({
  label,
  tone,
  onClick,
}: {
  label: string;
  tone: "success" | "destructive" | "secondary";
  onClick: () => void;
}): React.ReactElement {
  const cls =
    tone === "success"
      ? "bg-success text-success-foreground"
      : tone === "destructive"
        ? "bg-destructive text-destructive-foreground"
        : "bg-secondary text-secondary-foreground";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium hover:opacity-90 ${cls}`}
    >
      {label}
    </button>
  );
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
