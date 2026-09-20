import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../lib/bus-client.js";
import type { QuoteData, WsStatus } from "../lib/protocol.js";

/**
 * Milestone 2 smoke screen: symbol input → live quotes + a round-trip to
 * GET /bars to prove HTTP search/bars works too.
 *
 * Exercises the full M2 pipeline:
 *   - BusClient → SW Port → WsClient → trading-ws-proxy → back again.
 *   - Ref-counted subscribe/unsubscribe on unmount.
 *   - WS status reflected live.
 */
export function LiveQuoteDemo(): React.ReactElement {
  const bus = useMemo(() => getBusClient(), []);
  const [status, setStatus] = useState<WsStatus>(bus.getStatus());
  const [symbolInput, setSymbolInput] = useState("NSE:RELIANCE");
  const [activeSymbol, setActiveSymbol] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [lastTickAt, setLastTickAt] = useState<number | null>(null);
  const [barsInfo, setBarsInfo] = useState<string>("—");
  const [busy, setBusy] = useState(false);

  useEffect(() => bus.onStatus(setStatus), [bus]);

  // Clean up subscription on symbol change / unmount.
  const unsubRef = useRef<null | (() => void)>(null);
  useEffect(() => {
    if (activeSymbol === null) return;
    setQuote(null);
    setLastTickAt(null);
    const unsubscribe = bus.subscribe([activeSymbol], (_sym, data) => {
      setQuote(data);
      setLastTickAt(Date.now());
    });
    unsubRef.current = unsubscribe;
    return () => {
      unsubscribe();
      unsubRef.current = null;
    };
  }, [bus, activeSymbol]);

  const watch = useCallback(() => {
    const trimmed = symbolInput.trim().toUpperCase();
    if (trimmed.length === 0) return;
    setActiveSymbol(trimmed);
  }, [symbolInput]);

  const fetchBars = useCallback(async () => {
    if (activeSymbol === null) return;
    setBusy(true);
    setBarsInfo("loading…");
    try {
      const result = await bus.getBars(activeSymbol, "1D", 30);
      const lastBar = result.bars[result.bars.length - 1];
      setBarsInfo(
        `${result.bars.length} bars, last close ${lastBar?.[4] ?? "?"}`,
      );
      bus.closeChart(result.chartId);
    } catch (err) {
      setBarsInfo(`error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }, [bus, activeSymbol]);

  return (
    <div className="space-y-3">
      <section className="rounded-md border border-border bg-card p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium text-muted-foreground">ws</div>
          <StatusPill status={status} />
        </div>
      </section>

      <section className="space-y-2 rounded-md border border-border bg-card p-3">
        <div className="text-xs font-medium text-muted-foreground">
          live quote
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            watch();
          }}
          className="flex gap-2"
        >
          <input
            value={symbolInput}
            onChange={(e) => setSymbolInput(e.target.value)}
            placeholder="NSE:RELIANCE"
            className="flex-1 rounded-md border border-border bg-input px-2 py-1 font-mono text-xs text-foreground outline-none focus:ring-1 focus:ring-ring"
          />
          <button
            type="submit"
            className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            watch
          </button>
        </form>

        {activeSymbol !== null ? (
          <div className="space-y-1 border-t border-border pt-2">
            <div className="flex items-baseline justify-between">
              <div className="font-mono text-xs text-muted-foreground">
                {activeSymbol}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {lastTickAt !== null
                  ? `tick ${(Date.now() - lastTickAt) / 1000 | 0}s ago`
                  : "waiting…"}
              </div>
            </div>
            <div className="font-tabular text-xl">
              {quote?.lp ?? "—"}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {quote?.short_name ?? ""}{" "}
              {quote?.exchange ? `· ${quote.exchange}` : ""}{" "}
              {quote?.currency_code ? `· ${quote.currency_code}` : ""}
            </div>
            <div className="flex gap-3 pt-1 text-[10px] text-muted-foreground">
              <span>
                chg{" "}
                <span
                  className={
                    quote?.chp !== undefined && quote.chp < 0
                      ? "text-destructive"
                      : "text-success"
                  }
                >
                  {quote?.chp?.toFixed(2) ?? "—"}%
                </span>
              </span>
              <span>O {quote?.open_price ?? "—"}</span>
              <span>H {quote?.high_price ?? "—"}</span>
              <span>L {quote?.low_price ?? "—"}</span>
              <span>V {quote?.volume ?? "—"}</span>
            </div>
          </div>
        ) : null}
      </section>

      <section className="rounded-md border border-border bg-card p-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium text-muted-foreground">bars</div>
          <button
            type="button"
            onClick={fetchBars}
            disabled={activeSymbol === null || busy}
            className="rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground hover:opacity-90 disabled:opacity-40"
          >
            fetch 30×1D
          </button>
        </div>
        <div className="mt-1 font-tabular text-xs text-foreground/80">
          {barsInfo}
        </div>
      </section>
    </div>
  );
}

function StatusPill({ status }: { status: WsStatus }): React.ReactElement {
  const color =
    status === "connected"
      ? "bg-success"
      : status === "connecting"
        ? "bg-warning"
        : "bg-destructive";
  return (
    <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${color}`} />
      {status}
    </span>
  );
}
