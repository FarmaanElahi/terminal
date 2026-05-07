import { RefreshCw } from "lucide-react";
import type React from "react";
import { useEffect, useMemo } from "react";

import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import { KiteColumnPicker } from "./kite-column-picker.js";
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

  const { data, loading, error, refresh, lastFetchedAt } = usePositions(accountId);
  const positions = useMemo(() => data?.net ?? [], [data]);

  const showOrderDialog = useKiteOrderDialog((s) => s.show);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
        <span className="ml-auto" />
        <KiteColumnPicker
          registry={POSITION_COLUMNS}
          defaults={DEFAULT_POSITION_COLUMNS}
          value={columns.map((c) => c.id)}
          onChange={setColumns}
        />
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          title="Refresh"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>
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
              <th className="whitespace-nowrap px-2 py-1 text-right" />
            </tr>
          </thead>
          <tbody>
            {positions.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={columns.length + 2}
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
                onSquareOff={() => {
                  if (accountId === null) return;
                  showOrderDialog({
                    accountId,
                    symbol: `${p.exchange}:${p.tradingsymbol}`,
                    transactionType: p.quantity > 0 ? "SELL" : "BUY",
                    lockTransactionType: true,
                    quantity: Math.abs(p.quantity),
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
        rightSlot={`${positions.length} position${positions.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

function PositionRow({
  position,
  columns,
  onSquareOff,
}: {
  position: KitePosition;
  columns: KiteColumn<KitePosition>[];
  onSquareOff: () => void;
}): React.ReactElement {
  return (
    <tr className="border-b border-border/60 hover:bg-muted/40">
      <td className="whitespace-nowrap px-2 py-1 text-left">
        <span className="font-medium text-foreground">{position.tradingsymbol}</span>
        <span className="ml-1 text-[10px] text-muted-foreground">
          {position.exchange}
        </span>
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
      <td className="whitespace-nowrap px-2 py-1 text-right">
        {position.quantity !== 0 ? (
          <button
            type="button"
            title={position.quantity > 0 ? "Square off (SELL)" : "Cover (BUY)"}
            onClick={onSquareOff}
            className="rounded-sm bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground hover:opacity-90"
          >
            {position.quantity > 0 ? "Exit" : "Cover"}
          </button>
        ) : null}
      </td>
    </tr>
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
