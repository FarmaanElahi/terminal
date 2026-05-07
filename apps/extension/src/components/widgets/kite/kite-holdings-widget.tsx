import { RefreshCw } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";
import { useKiteStore, hydrateKiteStore } from "../../../stores/kite-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";

import { AccountPicker } from "./account-picker.js";
import {
  formatInt,
  formatPnl,
  formatPct,
  formatPrice,
  pnlClass,
} from "./kite-formatting.js";
import { KiteStatusBanner } from "./kite-status.js";
import { useHoldings, type KiteHolding } from "./use-kite-data.js";

interface HoldingsSettings {
  accountId?: string | null;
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

  const { data, loading, error, refresh } = useHoldings(accountId);
  const holdings = data ?? [];
  const liveLtp = useHoldingsLtps(accountId, holdings);
  const showOrderDialog = useKiteOrderDialog((s) => s.show);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
        <AccountPicker accountId={accountId} onChange={setAccountId} />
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
              <th className="px-2 py-1 text-left font-medium">Symbol</th>
              <th className="px-2 py-1 text-right font-medium">Qty</th>
              <th className="px-2 py-1 text-right font-medium">Avg</th>
              <th className="px-2 py-1 text-right font-medium">LTP</th>
              <th className="px-2 py-1 text-right font-medium">P&amp;L</th>
              <th className="px-2 py-1 text-right font-medium">Day %</th>
              <th className="px-2 py-1 text-right" />
            </tr>
          </thead>
          <tbody>
            {holdings.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  No holdings.
                </td>
              </tr>
            ) : null}
            {holdings.map((h) => {
              const ltp = liveLtp.get(h.instrument_token) ?? h.last_price;
              const pnl = (ltp - h.average_price) * h.quantity;
              const dayPct =
                h.close_price > 0
                  ? ((ltp - h.close_price) / h.close_price) * 100
                  : 0;
              return (
                <tr
                  key={`${h.exchange}:${h.tradingsymbol}`}
                  className="border-b border-border/60 hover:bg-muted/40"
                >
                  <td className="whitespace-nowrap px-2 py-1 text-left">
                    <span className="font-medium text-foreground">
                      {h.tradingsymbol}
                    </span>
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      {h.exchange}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                    {formatInt(h.quantity)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                    {formatPrice(h.average_price)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-tabular">
                    {formatPrice(ltp)}
                  </td>
                  <td className={`whitespace-nowrap px-2 py-1 text-right font-tabular ${pnlClass(pnl)}`}>
                    {formatPnl(pnl)}
                  </td>
                  <td className={`whitespace-nowrap px-2 py-1 text-right font-tabular ${pnlClass(dayPct)}`}>
                    {formatPct(dayPct)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right">
                    <button
                      type="button"
                      title="Sell"
                      onClick={() => {
                        if (accountId === null) return;
                        showOrderDialog({
                          accountId,
                          symbol: `${h.exchange}:${h.tradingsymbol}`,
                          transactionType: "SELL",
                          quantity: h.quantity,
                          lastPrice: ltp,
                        });
                      }}
                      className="rounded-sm bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground hover:opacity-90"
                    >
                      Sell
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Live LTPs via the tv-realtime quote stream (see positions widget for why). */
function useHoldingsLtps(
  accountId: string | null,
  holdings: KiteHolding[],
): Map<number, number> {
  const [ltps, setLtps] = useState<Map<number, number>>(new Map());
  useEffect(() => {
    if (accountId === null || holdings.length === 0) return;
    const symbolToToken = new Map<string, number>();
    for (const h of holdings) {
      symbolToToken.set(`${h.exchange}:${h.tradingsymbol}`, h.instrument_token);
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
  }, [accountId, holdings]);
  return ltps;
}
