import { RefreshCw } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import {
  formatInt,
  formatPnl,
  formatPrice,
  pnlClass,
} from "./kite-formatting.js";
import { KiteStatusBanner } from "./kite-status.js";
import { usePositions, type KitePosition } from "./use-kite-data.js";

interface PositionsSettings {
  accountId?: string | null;
}

export function KitePositionsWidget(props: WidgetProps): React.ReactElement {
  const settings = props.settings as PositionsSettings;
  const defaultAccount = usePrefsStore(
    (s) => s.settings.kiteDefaultAccountId,
  );
  const accounts = useKiteStore((s) => s.accounts);

  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  const accountId =
    settings.accountId ??
    defaultAccount ??
    accounts[0]?.id ??
    null;
  const setAccountId = (id: string) => props.onSettingsChange({ accountId: id });

  const { data, loading, error, refresh } = usePositions(accountId);
  const positions = useMemo(() => data?.net ?? [], [data]);

  // Live LTP via direct kite-sub-ticks for every instrument in the table.
  const liveLtp = useLivePositionLtps(accountId, positions);

  const showOrderDialog = useKiteOrderDialog((s) => s.show);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
        <AccountPicker
          accountId={accountId}
          onChange={setAccountId}
        />
        <span className="ml-auto" />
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
              <Th align="left">Symbol</Th>
              <Th align="left">Product</Th>
              <Th align="right">Qty</Th>
              <Th align="right">Avg</Th>
              <Th align="right">LTP</Th>
              <Th align="right">P&amp;L</Th>
              <Th align="right">Day chg</Th>
              <Th align="right" />
            </tr>
          </thead>
          <tbody>
            {positions.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No open positions.
                </td>
              </tr>
            ) : null}
            {positions.map((p) => {
              const ltp = liveLtp.get(p.instrument_token) ?? p.last_price;
              const livePnl =
                ltp > 0
                  ? (ltp - p.average_price) * p.quantity * (p.multiplier ?? 1)
                  : p.pnl;
              const dayChg = ltp - p.close_price;
              const dayChgPct =
                p.close_price > 0 ? (dayChg / p.close_price) * 100 : 0;
              return (
                <tr
                  key={`${p.exchange}:${p.tradingsymbol}:${p.product}`}
                  className="border-b border-border/60 hover:bg-muted/40"
                >
                  <Td align="left">
                    <span className="font-medium text-foreground">
                      {p.tradingsymbol}
                    </span>
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      {p.exchange}
                    </span>
                  </Td>
                  <Td align="left" className="text-muted-foreground">
                    {p.product}
                  </Td>
                  <Td align="right" className={p.quantity < 0 ? "text-destructive" : ""}>
                    {formatInt(p.quantity)}
                  </Td>
                  <Td align="right">{formatPrice(p.average_price)}</Td>
                  <Td align="right">{formatPrice(ltp)}</Td>
                  <Td align="right" className={pnlClass(livePnl)}>
                    {formatPnl(livePnl)}
                  </Td>
                  <Td align="right" className={pnlClass(dayChg)}>
                    {formatPnl(dayChg * p.quantity * (p.multiplier ?? 1))}
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      ({dayChgPct >= 0 ? "+" : ""}
                      {dayChgPct.toFixed(2)}%)
                    </span>
                  </Td>
                  <Td align="right">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        title={p.quantity > 0 ? "Square off (SELL)" : "Cover (BUY)"}
                        onClick={() => {
                          if (accountId === null) return;
                          showOrderDialog({
                            accountId,
                            symbol: `${p.exchange}:${p.tradingsymbol}`,
                            transactionType: p.quantity > 0 ? "SELL" : "BUY",
                            lockTransactionType: true,
                            quantity: Math.abs(p.quantity),
                            lastPrice: ltp,
                          });
                        }}
                        className="rounded-sm bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground hover:opacity-90"
                      >
                        {p.quantity > 0 ? "Exit" : "Cover"}
                      </button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Live LTPs come from the existing tv-realtime quote stream — Kite's
 * own WebSocket requires the streaming subscription, so we re-use the
 * TradingView ticker we already have. `EXCHANGE:TRADINGSYMBOL` is the
 * shared format.
 *
 * Returned map is keyed by `instrument_token` so the table renderer can
 * stay agnostic.
 */
function useLivePositionLtps(
  accountId: string | null,
  positions: KitePosition[],
): Map<number, number> {
  const [ltps, setLtps] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    if (accountId === null || positions.length === 0) return;
    const symbolToToken = new Map<string, number>();
    for (const p of positions) {
      symbolToToken.set(`${p.exchange}:${p.tradingsymbol}`, p.instrument_token);
    }
    const symbols = [...symbolToToken.keys()];
    const unsub = getBusClient().subscribe(symbols, (symbol, data) => {
      const token = symbolToToken.get(symbol);
      if (token === undefined) return;
      const lp = typeof data.lp === "number" ? data.lp : undefined;
      if (lp === undefined) return;
      setLtps((prev) => {
        if (prev.get(token) === lp) return prev;
        const next = new Map(prev);
        next.set(token, lp);
        return next;
      });
    });
    return () => {
      unsub();
    };
  }, [accountId, positions]);
  return ltps;
}

function Th({
  align,
  children,
}: {
  align: "left" | "right";
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <th
      className={`whitespace-nowrap px-2 py-1 font-medium ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

function Td({
  align,
  className,
  children,
}: {
  align: "left" | "right";
  className?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <td
      className={`whitespace-nowrap px-2 py-1 ${
        align === "right" ? "text-right font-tabular" : "text-left"
      } ${className ?? ""}`}
    >
      {children}
    </td>
  );
}
