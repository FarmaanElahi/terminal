/**
 * Depth of Market (DOM) Widget for apps/web.
 * Top-down bid/ask order book ladder, buy/sell volume pressure indicator,
 * and live quote statistics.
 * Connects to workspace channel linking and streams real-time updates via WsChartTransport.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, TrendingDown, TrendingUp, Layers } from "lucide-react";
import { useWidgetChannel } from "../../lib/widget-channel";
import type { WidgetProps } from "../../types/layout";
import {
  WsChartTransport,
  type DomUpdateMsg,
  type DomDepthLevel,
} from "../../chart/ws-chart-transport";

interface DomSettings {
  symbol?: string;
  levels?: number;
}

export function DomWidget({
  instanceId,
  settings,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as DomSettings;
  const { selectedSymbol } = useWidgetChannel(instanceId);
  const symbol = selectedSymbol ?? s.symbol ?? "NSE:RELIANCE";

  const [domData, setDomData] = useState<DomUpdateMsg | null>(null);
  const [connecting, setConnecting] = useState(true);

  useEffect(() => {
    if (!symbol) {
      setDomData(null);
      setConnecting(false);
      return;
    }

    setConnecting(true);
    const transport = WsChartTransport.getInstance();

    const unsub = transport.subscribeDom(symbol, (update) => {
      setDomData(update);
      setConnecting(false);
    });

    return () => {
      unsub();
    };
  }, [symbol]);

  // Derived stats
  const {
    bids,
    asks,
    maxQty,
    totalBidQty,
    totalAskQty,
    buyRatio,
    sellRatio,
    spread,
    spreadPct,
  } = useMemo(() => {
    const rawBids = domData?.bids ?? [];
    const rawAsks = domData?.asks ?? [];

    const bList = [...rawBids].filter((b) => b.price > 0 && b.quantity > 0);
    const aList = [...rawAsks].filter((a) => a.price > 0 && a.quantity > 0);

    bList.sort((a, b) => b.price - a.price);
    aList.sort((a, b) => a.price - b.price);

    let maxQ = 1;
    let sumBid = 0;
    let sumAsk = 0;

    for (const b of bList) {
      if (b.quantity > maxQ) maxQ = b.quantity;
      sumBid += b.quantity;
    }
    for (const a of aList) {
      if (a.quantity > maxQ) maxQ = a.quantity;
      sumAsk += a.quantity;
    }

    const totalQty = sumBid + sumAsk;
    const bRatio = totalQty > 0 ? (sumBid / totalQty) * 100 : 50;
    const sRatio = totalQty > 0 ? (sumAsk / totalQty) * 100 : 50;

    const bestBid = bList[0]?.price ?? 0;
    const bestAsk = aList[0]?.price ?? 0;
    const sp = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : 0;
    const spPct = bestBid > 0 ? (sp / bestBid) * 100 : 0;

    return {
      bids: bList,
      asks: aList,
      maxQty: maxQ,
      totalBidQty: sumBid,
      totalAskQty: sumAsk,
      buyRatio: bRatio,
      sellRatio: sRatio,
      spread: sp,
      spreadPct: spPct,
    };
  }, [domData]);

  const ltp = domData?.ltp ?? 0;
  const cp = domData?.cp ?? 0;
  const change = ltp > 0 && cp > 0 ? ltp - cp : 0;
  const changePct = cp > 0 ? (change / cp) * 100 : 0;
  const isUp = change >= 0;

  if (!symbol) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center text-muted-foreground">
        <Layers className="mb-2 h-8 w-8 opacity-40" />
        <p className="text-sm font-medium">No Symbol Selected</p>
        <p className="text-xs">Pick a symbol from the watchlist or channel to view Depth of Market.</p>
      </div>
    );
  }

  const maxRows = Math.max(bids.length, asks.length, 5);
  const rows: Array<{
    bid?: DomDepthLevel;
    ask?: DomDepthLevel;
  }> = [];

  for (let i = 0; i < maxRows; i++) {
    rows.push({
      bid: bids[i],
      ask: asks[i],
    });
  }

  return (
    <div className="flex h-full w-full select-none flex-col overflow-hidden bg-background text-xs text-foreground">
      {/* ── Top Header: Symbol, Price, Change ── */}
      <div className="flex shrink-0 items-center justify-between border-b border-border/60 bg-muted/20 px-3 py-2">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-sm font-bold tracking-tight">
            {symbol}
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase">
            DOM
          </span>
        </div>

        <div className="flex items-baseline gap-2 font-mono">
          <span className="text-base font-bold tabular-nums">
            {ltp > 0 ? ltp.toFixed(2) : "—"}
          </span>
          {cp > 0 && (
            <span
              className={`flex items-center text-xs font-semibold tabular-nums ${
                isUp ? "text-emerald-500" : "text-rose-500"
              }`}
            >
              {isUp ? (
                <TrendingUp className="mr-0.5 h-3 w-3 inline" />
              ) : (
                <TrendingDown className="mr-0.5 h-3 w-3 inline" />
              )}
              {isUp ? "+" : ""}
              {change.toFixed(2)} ({isUp ? "+" : ""}
              {changePct.toFixed(2)}%)
            </span>
          )}
        </div>
      </div>

      {/* ── Buy / Sell Volume Pressure Bar ── */}
      <div className="shrink-0 border-b border-border/40 bg-muted/10 px-3 py-1.5">
        <div className="mb-1 flex justify-between font-mono text-[10px] font-medium">
          <span className="text-emerald-500">
            BUY {buyRatio.toFixed(1)}% ({totalBidQty.toLocaleString()})
          </span>
          <span className="text-rose-500">
            {sellRatio.toFixed(1)}% SELL ({totalAskQty.toLocaleString()})
          </span>
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${buyRatio}%` }}
          />
          <div
            className="h-full bg-rose-500 transition-all duration-300"
            style={{ width: `${sellRatio}%` }}
          />
        </div>
      </div>

      {/* ── Spread Ribbon ── */}
      <div className="flex shrink-0 items-center justify-between border-b border-border/30 bg-muted/5 px-3 py-1 font-mono text-[11px] text-muted-foreground">
        <span>Spread</span>
        <span className="tabular-nums font-semibold">
          {spread > 0 ? `${spread.toFixed(2)} (${spreadPct.toFixed(3)}%)` : "—"}
        </span>
      </div>

      {/* ── Depth Ladder Table ── */}
      <div className="flex-1 overflow-y-auto">
        <table className="w-full border-collapse font-mono text-xs">
          <thead className="sticky top-0 z-10 border-b border-border/60 bg-muted/40 text-[10px] text-muted-foreground uppercase">
            <tr>
              <th className="py-1 pl-3 pr-2 text-left font-semibold">Bid Size</th>
              <th className="py-1 px-2 text-right font-semibold text-emerald-500">
                Bid
              </th>
              <th className="py-1 px-2 text-left font-semibold text-rose-500">
                Ask
              </th>
              <th className="py-1 pl-2 pr-3 text-right font-semibold">Ask Size</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/20">
            {rows.map((row, idx) => {
              const bQty = row.bid?.quantity ?? 0;
              const bPrice = row.bid?.price ?? 0;
              const aQty = row.ask?.quantity ?? 0;
              const aPrice = row.ask?.price ?? 0;

              const bidWidth = maxQty > 0 && bQty > 0 ? (bQty / maxQty) * 100 : 0;
              const askWidth = maxQty > 0 && aQty > 0 ? (aQty / maxQty) * 100 : 0;

              return (
                <tr key={idx} className="h-6 hover:bg-muted/30">
                  {/* Bid Size with relative bar */}
                  <td className="relative py-0.5 pl-3 pr-2 text-left tabular-nums text-muted-foreground">
                    <div
                      className="absolute inset-y-0 right-0 bg-emerald-500/15 pointer-events-none"
                      style={{ width: `${bidWidth}%` }}
                    />
                    <span className="relative z-1">
                      {bQty > 0 ? bQty.toLocaleString() : "—"}
                    </span>
                  </td>

                  {/* Bid Price */}
                  <td className="py-0.5 px-2 text-right font-semibold tabular-nums text-emerald-500">
                    {bPrice > 0 ? bPrice.toFixed(2) : "—"}
                  </td>

                  {/* Ask Price */}
                  <td className="py-0.5 px-2 text-left font-semibold tabular-nums text-rose-500">
                    {aPrice > 0 ? aPrice.toFixed(2) : "—"}
                  </td>

                  {/* Ask Size with relative bar */}
                  <td className="relative py-0.5 pl-2 pr-3 text-right tabular-nums text-muted-foreground">
                    <div
                      className="absolute inset-y-0 left-0 bg-rose-500/15 pointer-events-none"
                      style={{ width: `${askWidth}%` }}
                    />
                    <span className="relative z-1">
                      {aQty > 0 ? aQty.toLocaleString() : "—"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {connecting && !domData && (
          <div className="flex h-32 items-center justify-center p-4 text-xs text-muted-foreground">
            <BarChart3 className="mr-2 h-4 w-4 animate-pulse" />
            Connecting to live market depth…
          </div>
        )}
      </div>
    </div>
  );
}
