/**
 * Upstox depth-of-market widget — top-down 5-level (or 30-level)
 * bid/ask ladder for the channel-active symbol.
 *
 * Pipeline:
 *   1. Channel hook gives us the active symbol (`NSE:RELIANCE` etc.).
 *   2. `ensureSymbolMeta` resolves the symbol → ISIN-keyed Upstox
 *      instrument key.
 *   3. `bus.subscribeUpstoxDepth(key, cb)` subscribes to the singleton
 *      WS feed-decoder's depth/LTPC stream. The SW hub ref-counts the
 *      upstream subscription so multiple DOM widgets on the same
 *      symbol share one WS sub.
 *
 * Realtime depth requires a valid Upstox analytics token (the WS
 * authorize call needs `Authorization: Bearer …`). When no token is
 * configured the widget shows a "Login to Upstox" placeholder rather
 * than silently empty rows.
 */

import { AlertTriangle, BarChart3, KeyRound } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type {
  UpstoxDepthSnapshot,
  UpstoxQuoteDetails,
} from "../../../lib/bus-client.js";
import { toUpstoxInstrumentKey } from "../../../lib/upstox-instrument-key.js";
import {
  isTokenStale,
  type UpstoxAccount,
} from "../../../lib/upstox-credentials.js";
import { useUpstoxStore } from "../../../stores/upstox-store.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type { WidgetProps } from "../../../types/layout.js";
import { ensureSymbolMeta } from "../upstox-chart/symbol-resolution.js";

interface DomSettings {
  /** Falls back to channel-selected symbol. */
  symbol?: string | null;
}

export function UpstoxDomWidget({
  instanceId,
  settings,
}: WidgetProps): React.ReactElement {
  const s = (settings ?? {}) as DomSettings;
  const { selectedSymbol } = useWidgetChannel(instanceId);
  const symbol = selectedSymbol ?? s.symbol ?? null;

  const upstoxAccounts = useUpstoxStore((st) => st.accounts);
  const account: UpstoxAccount | undefined = upstoxAccounts[0];
  const accountReady =
    account !== undefined &&
    account.accessToken !== undefined &&
    account.accessToken !== "" &&
    !isTokenStale(account);

  const bus = useMemo(() => getBusClient(), []);

  // Hand the SW the access token whenever it changes / first lands.
  // The SW WS feed only spins up on demand, so this is cheap when
  // nothing is subscribed.
  useEffect(() => {
    if (accountReady && account?.accessToken !== undefined) {
      bus.setUpstoxToken(account.accessToken);
    }
  }, [bus, accountReady, account?.accessToken]);

  const [snapshot, setSnapshot] = useState<UpstoxDepthSnapshot | null>(null);
  const [details, setDetails] = useState<UpstoxQuoteDetails | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    setSnapshot(null);
    setDetails(null);
    setUnsupported(false);
    if (symbol === null || symbol === "" || !accountReady) return;
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    void (async () => {
      const meta = await ensureSymbolMeta(symbol);
      if (cancelled) return;
      if (meta === null) {
        setUnsupported(true);
        return;
      }
      const key = toUpstoxInstrumentKey({
        symbol,
        type: meta.t ?? null,
        ticker: meta.n ?? null,
        isin: meta.isin ?? null,
      });
      if (cancelled) return;
      if (key === null) {
        setUnsupported(true);
        return;
      }
      cleanup = bus.subscribeUpstoxDepth(key, (snap) => {
        setSnapshot(snap);
      });
      // Fire-and-forget: circuit limits are day-fixed, the SW caches
      // for an hour, so re-selecting the same symbol is a no-op
      // network-wise. Failures fall back to "—" in the UI.
      bus.fetchUpstoxQuoteDetails(key).then(
        (d) => {
          if (!cancelled) setDetails(d);
        },
        (err) => {
          console.warn(
            "[upstox-dom] fetchUpstoxQuoteDetails failed:",
            err instanceof Error ? err.message : err,
          );
        },
      );
    })();
    return () => {
      cancelled = true;
      if (cleanup !== null) cleanup();
    };
  }, [bus, symbol, accountReady]);

  // Compute totals from the depth ladder. Used for the bar
  // visualisation — each row's bar width is `qty / max(qty across
  // both sides)`.
  //
  // Upstox's `full_d30` mode ships up to 30 levels per side. We
  // render the full price ladder in a scrollable section AND pin
  // the **top 3 by quantity** in a sticky header above it — those
  // are the heaviest levels in the book, the ones worth keeping
  // an eye on regardless of where they sit on the price axis.
  // Pinned rows are sorted by quantity descending (heaviest first)
  // to read at a glance; scrollable rows keep the natural price
  // order (bids descending, asks ascending).
  const TOP_N = 3;
  const {
    bids,
    asks,
    pinnedBids,
    pinnedAsks,
    maxQty,
    totalBidQty,
    totalAskQty,
  } = useMemo(() => {
    const depth = snapshot?.depth ?? [];
    const bs = depth
      .filter((l) => l.bidP > 0)
      .sort((a, b) => b.bidP - a.bidP);
    const as = depth
      .filter((l) => l.askP > 0)
      .sort((a, b) => a.askP - b.askP);
    let mx = 0;
    let tb = 0;
    let ta = 0;
    for (const l of bs) {
      if (l.bidQ > mx) mx = l.bidQ;
      tb += l.bidQ;
    }
    for (const l of as) {
      if (l.askQ > mx) mx = l.askQ;
      ta += l.askQ;
    }
    const pb = [...bs]
      .sort((a, b) => b.bidQ - a.bidQ)
      .slice(0, TOP_N);
    const pa = [...as]
      .sort((a, b) => b.askQ - a.askQ)
      .slice(0, TOP_N);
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

  // ── Empty / loading / error states ─────────────────────────────────
  if (symbol === null || symbol === "") {
    return (
      <Empty
        title="No symbol"
        body="Pick an NSE / BSE symbol from the screener (or set one on this widget) to see depth."
      />
    );
  }
  if (account === undefined) {
    return (
      <Empty
        icon={<KeyRound className="h-4 w-4 text-warning" />}
        title="Upstox login required"
        body="Add an Upstox analytics token in Settings → Upstox accounts to receive realtime depth. Bars and intraday work without a login; depth needs the WS feed."
      />
    );
  }
  if (!accountReady) {
    return (
      <Empty
        icon={<AlertTriangle className="h-4 w-4 text-warning" />}
        title="Upstox token expired"
        body={`The analytics token for "${account.label}" has expired. Replace it in Settings → Upstox accounts.`}
      />
    );
  }
  if (unsupported) {
    return (
      <Empty
        title={`${symbol} not supported`}
        body="Upstox keys instruments by ISIN and only covers NSE / BSE equities. Indices, futures, and non-Indian symbols cannot be quoted here."
      />
    );
  }
  if (snapshot === null) {
    return (
      <Empty
        title={`Loading depth for ${symbol}…`}
        body="Waiting for the first frame from the Upstox feed. If this takes more than a few seconds, your token may have expired or the symbol's market may be closed."
      />
    );
  }

  const ltp = snapshot.ltp ?? 0;
  const cp = snapshot.cp ?? 0;
  const ch = ltp > 0 && cp > 0 ? ltp - cp : 0;
  const chp = cp > 0 ? (ch / cp) * 100 : 0;
  const bestBid = bids[0]?.bidP ?? 0;
  const bestAsk = asks[0]?.askP ?? 0;
  const spread = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : 0;
  // UC / LC headroom as a % of previous close. Prefer the WS `cp`
  // (always fresh), fall back to the REST-fetched prevClose when the
  // first depth frame hasn't landed yet.
  const prevClose = cp > 0 ? cp : (details?.prevClose ?? 0);
  const ucl = details?.ucl ?? 0;
  const lcl = details?.lcl ?? 0;
  const uclPct =
    ucl > 0 && prevClose > 0 ? ((ucl - prevClose) / prevClose) * 100 : null;
  const lclPct =
    lcl > 0 && prevClose > 0 ? ((lcl - prevClose) / prevClose) * 100 : null;

  return (
    <div className="flex h-full w-full flex-col text-xs">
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

      {/* ── Ladder: bids on left, asks on right. Each side has its
           top-N-by-qty levels pinned above an independently
           scrollable full price ladder. ── */}
      <div className="grid min-h-0 flex-1 grid-cols-2 overflow-hidden">
        <Side
          pinned={pinnedBids.map((l) => ({ price: l.bidP, qty: l.bidQ }))}
          rows={bids.map((l) => ({ price: l.bidP, qty: l.bidQ }))}
          maxQty={maxQty}
          side="bid"
        />
        <Side
          pinned={pinnedAsks.map((l) => ({ price: l.askP, qty: l.askQ }))}
          rows={asks.map((l) => ({ price: l.askP, qty: l.askQ }))}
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
  /** Rows to render in the non-scrolling pinned section above the
   *  ladder — typically the top-N-by-quantity levels. Their order
   *  is preserved (the parent chooses how to sort them). */
  pinned: { price: number; qty: number }[];
  /** Full price ladder, sorted in natural display order (bids
   *  descending, asks ascending). Rendered in the scrollable
   *  section. Pinned rows MAY appear here again — the pinned
   *  section is a "heaviest levels" summary, the scrollable
   *  section is the complete book in price order. */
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
      className={`flex min-h-0 flex-col font-tabular ${isBid ? "border-r border-border" : ""}`}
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
          {/* Pinned section: top-N levels by quantity. Stays above
              the price ladder so the heaviest levels are always
              one glance away. Subtle background + bottom border
              demarcate it from the scrollable rest. */}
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
          {/* Scrollable price ladder: full book in display order. */}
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
      {/* Volume bar — fades from edge inward. */}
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
  if (!isFinite(n)) return "—";
  return n.toFixed(2);
}

function fmtInt(n: number): string {
  if (!isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-IN");
}
