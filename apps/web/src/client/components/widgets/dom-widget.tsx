/**
 * Depth of Market (DOM) Widget for apps/web.
 * Top-down bid/ask ladder with pinned top-by-quantity levels, circuit limits,
 * spread, and total volume metrics.
 * 100% consistent with the extension DOM widget UI and design tokens.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, Layers } from "lucide-react";
import { useWidgetChannel } from "../../lib/widget-channel";
import type { WidgetProps } from "../../types/layout";
import {
  WsChartTransport,
  type DomUpdateMsg,
} from "../../chart/ws-chart-transport";

interface DomSettings {
  symbol?: string | null;
}

const TOP_N = 3;

export function DomWidget({
  instanceId,
  settings,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as DomSettings;
  const { selectedSymbol } = useWidgetChannel(instanceId);
  const symbol = selectedSymbol ?? s.symbol ?? null;

  const [snapshot, setSnapshot] = useState<DomUpdateMsg | null>(null);

  useEffect(() => {
    setSnapshot(null);
    if (symbol === null || symbol === "") return;

    const transport = WsChartTransport.getInstance();
    const unsub = transport.subscribeDom(symbol, (snap) => {
      setSnapshot(snap);
    });

    return () => {
      unsub();
    };
  }, [symbol]);

  // Compute totals and pinned top-by-quantity levels from the depth ladder
  const {
    bids,
    asks,
    pinnedBids,
    pinnedAsks,
    maxQty,
    totalBidQty,
    totalAskQty,
  } = useMemo(() => {
    const rawBids = snapshot?.bids ?? [];
    const rawAsks = snapshot?.asks ?? [];

    const bs = rawBids
      .filter((l) => l.price > 0 && l.quantity > 0)
      .map((l) => ({ price: l.price, qty: l.quantity }))
      .sort((a, b) => b.price - a.price);

    const as = rawAsks
      .filter((l) => l.price > 0 && l.quantity > 0)
      .map((l) => ({ price: l.price, qty: l.quantity }))
      .sort((a, b) => a.price - b.price);

    let mx = 0;
    let tb = 0;
    let ta = 0;

    for (const l of bs) {
      if (l.qty > mx) mx = l.qty;
      tb += l.qty;
    }
    for (const l of as) {
      if (l.qty > mx) mx = l.qty;
      ta += l.qty;
    }

    if (snapshot?.totalBidQty && snapshot.totalBidQty > tb) {
      tb = snapshot.totalBidQty;
    }
    if (snapshot?.totalAskQty && snapshot.totalAskQty > ta) {
      ta = snapshot.totalAskQty;
    }

    const pb = [...bs].sort((a, b) => b.qty - a.qty).slice(0, TOP_N);
    const pa = [...as].sort((a, b) => b.qty - a.qty).slice(0, TOP_N);

    return {
      bids: bs,
      asks: as,
      pinnedBids: pb,
      pinnedAsks: pa,
      maxQty: mx,
      totalBidQty: tb,
      totalAskQty: ta,
    };
  }, [snapshot]);

  // ── Empty / loading states ──
  if (symbol === null || symbol === "") {
    return (
      <Empty
        icon={<Layers className="h-4 w-4 text-muted-foreground" />}
        title="No symbol"
        body="Pick an NSE / BSE symbol from the watchlist (or set one on this widget) to see depth."
      />
    );
  }

  if (snapshot === null) {
    return (
      <Empty
        icon={<BarChart3 className="h-4 w-4 text-muted-foreground animate-pulse" />}
        title={`Loading depth for ${symbol}…`}
        body="Waiting for the first frame from the Upstox feed. If this takes more than a few seconds, the market may be closed."
      />
    );
  }

  const ltp = snapshot.ltp ?? 0;
  const cp = snapshot.cp ?? 0;
  const ch = ltp > 0 && cp > 0 ? ltp - cp : 0;
  const chp = cp > 0 ? (ch / cp) * 100 : 0;
  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const spread = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : 0;

  const ucl = snapshot.ucl ?? 0;
  const lcl = snapshot.lcl ?? 0;
  const prevClose = cp > 0 ? cp : 0;
  const uclPct =
    ucl > 0 && prevClose > 0 ? ((ucl - prevClose) / prevClose) * 100 : null;
  const lclPct =
    lcl > 0 && prevClose > 0 ? ((lcl - prevClose) / prevClose) * 100 : null;

  return (
    <div className="flex h-full w-full select-none flex-col overflow-hidden text-xs">
      {/* ── Header: symbol + LTP + change ── */}
      <div className="flex shrink-0 items-baseline justify-between gap-2 border-b border-border px-2 py-1">
        <span className="font-mono text-[11px] font-semibold">{symbol}</span>
        <div className="flex items-baseline gap-2 font-tabular">
          <span className="text-sm font-semibold">{fmt(ltp)}</span>
          <span
            className={
              ch > 0
                ? "text-success"
                : ch < 0
                  ? "text-destructive"
                  : "text-muted-foreground"
            }
          >
            {ch > 0 ? "+" : ""}
            {fmt(ch)} ({chp >= 0 ? "+" : ""}
            {chp.toFixed(2)}%)
          </span>
        </div>
      </div>

      {/* ── Best bid / ask + spread ── */}
      <div className="grid shrink-0 grid-cols-3 border-b border-border text-center text-[10px] uppercase tracking-wide text-muted-foreground">
        <div className="border-r border-border py-1">
          <div>Best Bid</div>
          <div className="font-tabular text-[11px] text-success">
            {fmt(bestBid)}
          </div>
        </div>
        <div className="border-r border-border py-1">
          <div>Spread</div>
          <div className="font-tabular text-[11px] text-foreground">
            {fmt(spread)}
          </div>
        </div>
        <div className="py-1">
          <div>Best Ask</div>
          <div className="font-tabular text-[11px] text-destructive">
            {fmt(bestAsk)}
          </div>
        </div>
      </div>

      {/* ── Upper / Lower circuit headroom (% of prev close) ── */}
      <div className="grid shrink-0 grid-cols-2 border-b border-border text-center text-[10px] uppercase tracking-wide text-muted-foreground">
        <div className="border-r border-border py-1">
          <div>Upper Circuit</div>
          <div className="font-tabular text-[11px] text-success">
            {uclPct !== null ? `+${uclPct.toFixed(2)}%` : "—"}
          </div>
        </div>
        <div className="py-1">
          <div>Lower Circuit</div>
          <div className="font-tabular text-[11px] text-destructive">
            {lclPct !== null ? `${lclPct.toFixed(2)}%` : "—"}
          </div>
        </div>
      </div>

      {/* ── Ladder: bids on left, asks on right. Top-N pinned above scrollable book ── */}
      <div className="grid min-h-0 flex-1 grid-cols-2 overflow-hidden">
        <Side
          pinned={pinnedBids}
          rows={bids}
          maxQty={maxQty}
          side="bid"
        />
        <Side
          pinned={pinnedAsks}
          rows={asks}
          maxQty={maxQty}
          side="ask"
        />
      </div>

      {/* ── Footer: totals ── */}
      <div className="grid shrink-0 grid-cols-2 border-t border-border text-[10px] uppercase tracking-wide text-muted-foreground">
        <div className="border-r border-border py-1 text-center">
          Total bid{" "}
          <span className="font-tabular text-success">
            {fmtInt(totalBidQty)}
          </span>
        </div>
        <div className="py-1 text-center">
          Total ask{" "}
          <span className="font-tabular text-destructive">
            {fmtInt(totalAskQty)}
          </span>
        </div>
      </div>
    </div>
  );
}

interface SideProps {
  pinned: { price: number; qty: number }[];
  rows: { price: number; qty: number }[];
  maxQty: number;
  side: "bid" | "ask";
}

function Side({
  pinned,
  rows,
  maxQty,
  side,
}: SideProps): React.ReactElement {
  const isBid = side === "bid";
  return (
    <div
      className={`flex min-h-0 flex-col font-tabular ${
        isBid ? "border-r border-border" : ""
      }`}
    >
      <div
        className={`flex shrink-0 items-center px-2 py-1 text-[10px] uppercase tracking-wide ${
          isBid ? "justify-start text-success" : "justify-end text-destructive"
        }`}
      >
        {isBid ? "Bid" : "Ask"}
      </div>
      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-2 text-[10px] text-muted-foreground">
          —
        </div>
      ) : (
        <>
          {/* Pinned section: top-N levels by quantity */}
          {pinned.length > 0 ? (
            <div className="shrink-0 border-b border-border/70 bg-muted/30">
              {pinned.map((r, i) => (
                <Row
                  key={`${side}-pin-${i}-${r.price}`}
                  row={r}
                  maxQty={maxQty}
                  isBid={isBid}
                />
              ))}
            </div>
          ) : null}

          {/* Scrollable price ladder: full book in display order */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {rows.map((r, i) => (
              <Row
                key={`${side}-${i}-${r.price}`}
                row={r}
                maxQty={maxQty}
                isBid={isBid}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Row({
  row,
  maxQty,
  isBid,
}: {
  row: { price: number; qty: number };
  maxQty: number;
  isBid: boolean;
}): React.ReactElement {
  const pct = maxQty > 0 ? (row.qty / maxQty) * 100 : 0;
  return (
    <div className="relative flex items-center justify-between px-2 py-0.5 text-[11px]">
      {/* Volume bar — fades from edge inward */}
      <div
        className={`pointer-events-none absolute inset-y-0 ${
          isBid ? "left-0 bg-success/15" : "right-0 bg-destructive/15"
        }`}
        style={{ width: `${pct}%` }}
      />
      {isBid ? (
        <>
          <span className="relative z-10">{fmtInt(row.qty)}</span>
          <span className="relative z-10 text-success">{fmt(row.price)}</span>
        </>
      ) : (
        <>
          <span className="relative z-10 text-destructive">{fmt(row.price)}</span>
          <span className="relative z-10">{fmtInt(row.qty)}</span>
        </>
      )}
    </div>
  );
}

function Empty({
  icon,
  title,
  body,
}: {
  icon?: React.ReactNode;
  title: string;
  body: string;
}): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center justify-center p-4 text-center">
      <div className="max-w-sm">
        <div className="mb-1 flex items-center justify-center gap-1.5 text-sm font-semibold">
          {icon ?? <BarChart3 className="h-4 w-4 text-muted-foreground" />}
          {title}
        </div>
        <p className="text-[11px] text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(2);
}

function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-IN");
}
