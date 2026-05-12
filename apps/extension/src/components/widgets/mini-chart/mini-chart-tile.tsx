/**
 * Single mini-chart tile — one symbol, one timeframe, drawn directly
 * from `bus.subscribeBars(...)` without going through the screener's
 * in-memory ring buffer cache.
 *
 * Why direct? The cache is bounded (5 000 bars), tuned for formula
 * evaluation, and keyed `(symbol, timeframe)` from the screener's point
 * of view. The chart wants:
 *   - Arbitrary historical depth in any timeframe (intraday, weekly).
 *   - Bar-update updates that hit `series.update()` straight, no detour.
 *   - Independence from the screener's lifecycle (close the screener,
 *     the chart should keep streaming).
 *
 * So the tile owns its own `bus.subscribeBars` lifecycle. The bus client
 * still ref-counts identical `(symbol, resolution)` pairs, so multiple
 * tiles on the same symbol+TF share one upstream `chart_create` —
 * efficient without leaking the cache abstraction in here.
 *
 * Per-tile flow:
 *
 *   1. Mount   → createChart + 4 series (candles / volume / EMAs).
 *   2. Effect  → bus.subscribeBars(...) — `onInitial` fills `bars` state,
 *                `onUpdate` merges incoming bars by timestamp.
 *   3. Effect  → `bars` change → setData on candles + volume, recompute
 *                MAs and setData on each line series.
 *   4. Effect  → live `bus.subscribe([symbol])` for the header readouts.
 *   5. Unmount → chart.remove() + dispose all subscriptions.
 */

import type { Alert } from "@terminal/shared";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import type { Bar, QuoteData } from "../../../lib/protocol.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";

import { computeMA, type MAConfig } from "./moving-averages.js";

interface MiniChartTileProps {
  symbol: string;
  /** TV resolution string — "1", "5", "15", "60", "240", "1D", "1W", "1M". */
  timeframe: string;
  /** Lookback in bars (initial fetch). Default 500. */
  lookback: number;
  maConfigs: ReadonlyArray<MAConfig>;
  /** "linear" (default) or "log" price scale. */
  scaleMode?: "linear" | "log";
  /** Click on the tile body sets the active chart symbol. */
  onSelect?: (symbol: string) => void;
  /**
   * Callback when the user clicks the bell icon in the tile header.
   * Receives `(symbol, suggestedPrice, timeframe)` so the parent can pop
   * the create-alert dialog seeded with `C > <suggestedPrice>` (or `<`,
   * caller's choice). Suggested price is the most recent close.
   */
  onCreateAlert?: (
    symbol: string,
    suggestedPrice: number | undefined,
    timeframe: string,
  ) => void;
}

const HEADER_HEIGHT = 28;

/**
 * Default visible bar count on first paint. The bus subscription fetches
 * `lookback` bars (default 500), but the chart zooms in to show only the
 * most recent slice — ~4 months on 1D, ~2 yr on 1W, ~14 trading days on
 * 1h, etc. The user can scroll back / zoom out for more history without
 * a refetch (the data is already loaded).
 */
const DEFAULT_VISIBLE_BARS = 100;

export function MiniChartTile({
  symbol,
  timeframe,
  lookback,
  maConfigs,
  scaleMode = "linear",
  onSelect,
  onCreateAlert,
}: MiniChartTileProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const maSeriesRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  // Active price-lines (one per parseable threshold alert), keyed by alert id.
  const priceLineRef = useRef<Map<string, IPriceLine>>(new Map());

  const [bars, setBars] = useState<Bar[]>([]);
  const [quote, setQuote] = useState<QuoteData>({});

  // Tracks whether the initial-zoom ("show the last DEFAULT_VISIBLE_BARS")
  // has been applied for the current symbol/timeframe pair. Reset on
  // symbol/timeframe change so the next subscription's first frame
  // re-applies the zoom; subsequent live updates don't disturb the
  // user's scroll/zoom position.
  const initialZoomAppliedRef = useRef(false);

  // Pull every alert from the store and filter inside `useMemo` against
  // the tile's symbol. We deliberately don't `.filter()` *inside* the
  // selector — that would return a fresh array on every store update
  // (Object.is fails) and force the tile to re-render on unrelated
  // alerts. With a plain selector the tile only re-renders when the
  // alerts array reference itself changes.
  const allAlerts = usePrefsStore((s) => s.alerts);
  const priceLines = useMemo(
    () =>
      extractPriceLineMarkers(
        allAlerts.filter((a) => a.symbol === symbol),
      ),
    [allAlerts, symbol],
  );

  // Mount chart once per tile lifetime.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#9ca3af",
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(120,120,120,0.06)" },
        horzLines: { color: "rgba(120,120,120,0.06)" },
      },
      crosshair: {
        vertLine: { color: "rgba(150,150,150,0.4)" },
        horzLine: { color: "rgba(150,150,150,0.4)" },
      },
      rightPriceScale: {
        borderColor: "rgba(120,120,120,0.15)",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "rgba(120,120,120,0.15)",
        timeVisible: true,
        secondsVisible: false,
        // Reserve a few empty bars between the last candle and the
        // right-axis price scale so the latest candle and its price
        // labels don't crowd the edge.
        rightOffset: 4,
      },
      handleScroll: { vertTouchDrag: false },
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderVisible: false,
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
      priceLineVisible: false,
      lastValueVisible: true,
    });

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleRef.current = candle;
    volumeRef.current = volume;

    return () => {
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      maSeriesRef.current.clear();
    };
  }, []);

  // Bar subscription — direct via bus.subscribeBars, no cache layer.
  useEffect(() => {
    setBars([]);
    initialZoomAppliedRef.current = false;
    const bus = getBusClient();
    const dispose = bus.subscribeBars(symbol, timeframe, lookback, {
      onInitial: (initial) => setBars(initial),
      onUpdate: (updates) =>
        setBars((prev) => mergeBars(prev, updates)),
    });
    return dispose;
  }, [symbol, timeframe, lookback]);

  // Live quote — drives header readouts.
  useEffect(() => {
    setQuote({});
    const bus = getBusClient();
    return bus.subscribe([symbol], (_s, data) => {
      setQuote((p) => ({ ...p, ...data }));
    });
  }, [symbol]);

  // Sync candles + volume to chart whenever bars change.
  useEffect(() => {
    const candle = candleRef.current;
    const volume = volumeRef.current;
    if (candle === null || volume === null) return;
    if (bars.length === 0) {
      candle.setData([]);
      volume.setData([]);
      return;
    }
    const candleData = new Array<{
      time: UTCTimestamp;
      open: number;
      high: number;
      low: number;
      close: number;
    }>(bars.length);
    const volumeData = new Array<{
      time: UTCTimestamp;
      value: number;
      color: string;
    }>(bars.length);
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i]!;
      const t = b[0] as UTCTimestamp;
      candleData[i] = {
        time: t,
        open: b[1],
        high: b[2],
        low: b[3],
        close: b[4],
      };
      volumeData[i] = {
        time: t,
        value: b[5],
        color:
          b[4] >= b[1] ? "rgba(34,197,94,0.45)" : "rgba(239,68,68,0.45)",
      };
    }
    candle.setData(candleData);
    volume.setData(volumeData);

    // Once the first batch of bars lands for a (symbol, timeframe), zoom
    // in so only the most recent `DEFAULT_VISIBLE_BARS` are visible. We
    // do this by logical range so it works the same regardless of
    // timeframe — for a 1D chart that's ~4 months; for 1W it's ~2 years;
    // etc. Subsequent live updates skip this branch so the user's
    // scroll/zoom doesn't snap back on every tick.
    if (!initialZoomAppliedRef.current) {
      applyDefaultZoom(chartRef.current, bars.length);
      if (bars.length > 0) initialZoomAppliedRef.current = true;
    }
  }, [bars]);

  // Imperative "reset view" — snaps the visible window back to the most
  // recent `DEFAULT_VISIBLE_BARS`, regardless of where the user has
  // scrolled / zoomed to. Bound to the header button.
  const handleResetView = (): void => {
    applyDefaultZoom(chartRef.current, bars.length);
  };

  // Apply linear / log scale mode whenever it changes. The right price
  // scale is the candle series's; the volume series has its own scale
  // (`"volume"`) that we leave on the default linear mode.
  useEffect(() => {
    const chart = chartRef.current;
    if (chart === null) return;
    chart.priceScale("right").applyOptions({
      mode:
        scaleMode === "log"
          ? PriceScaleMode.Logarithmic
          : PriceScaleMode.Normal,
    });
  }, [scaleMode]);

  // Sync alert price-lines with the candle series. Reconciles by id —
  // adds new ones, updates changed ones, removes the rest. Skipped when
  // the candle series isn't ready yet.
  useEffect(() => {
    const candle = candleRef.current;
    if (candle === null) return;
    const map = priceLineRef.current;
    const incoming = new Set(priceLines.map((p) => p.id));

    // Drop stale lines.
    for (const [id, line] of map) {
      if (!incoming.has(id)) {
        try {
          candle.removePriceLine(line);
        } catch {
          // Series might already be gone; safe to ignore.
        }
        map.delete(id);
      }
    }

    // Add or update.
    for (const p of priceLines) {
      const existing = map.get(p.id);
      if (existing === undefined) {
        const line = candle.createPriceLine({
          price: p.price,
          color: p.color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: p.title,
        });
        map.set(p.id, line);
      } else {
        existing.applyOptions({
          price: p.price,
          color: p.color,
          title: p.title,
        });
      }
    }
  }, [priceLines]);

  // Sync EMA overlays. Compute on every bars change (cheap at 500 bars × 4 MAs).
  useEffect(() => {
    const chart = chartRef.current;
    if (chart === null) return;
    const enabledIds = new Set(
      maConfigs.filter((m) => m.enabled).map((m) => m.id),
    );
    const map = maSeriesRef.current;

    // Drop disabled MAs from the chart.
    for (const [id, series] of map) {
      if (!enabledIds.has(id)) {
        try {
          chart.removeSeries(series);
        } catch {
          // Series might already be gone if the chart was torn down.
        }
        map.delete(id);
      }
    }

    if (bars.length === 0) return;

    // Add / refresh enabled ones.
    for (const ma of maConfigs) {
      if (!ma.enabled) continue;
      let series = map.get(ma.id);
      if (series === undefined) {
        series = chart.addSeries(LineSeries, {
          color: ma.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        map.set(ma.id, series);
      } else {
        series.applyOptions({ color: ma.color });
      }
      series.setData(computeMA(bars, ma.length, ma.maType));
    }
  }, [bars, maConfigs]);

  // Header values
  const { ticker, lastPrice, chgPct } = useMemo(() => {
    const i = symbol.indexOf(":");
    return {
      ticker: i === -1 ? symbol : symbol.slice(i + 1),
      lastPrice: typeof quote.lp === "number" ? quote.lp : null,
      chgPct: typeof quote.chp === "number" ? quote.chp : null,
    };
  }, [symbol, quote]);

  const chgClass =
    chgPct === null
      ? "text-muted-foreground"
      : chgPct > 0
        ? "text-success"
        : chgPct < 0
          ? "text-destructive"
          : "text-muted-foreground";

  // Bell icon → onCreateAlert. We pass last close (or live `lp`) as
  // the suggested threshold so the create-alert dialog opens pre-seeded
  // with `C > <last>` and the user just adjusts and submits.
  const lastClose =
    bars.length > 0 ? bars[bars.length - 1]![4] : undefined;
  const suggestedPrice =
    typeof quote.lp === "number" ? quote.lp : lastClose;

  return (
    <div
      onClick={() => onSelect?.(symbol)}
      className="group relative h-full w-full cursor-pointer overflow-hidden rounded-sm border border-border/60 bg-card hover:border-primary/40"
    >
      {/* Header — symbol, last, change. Hover-highlighted via group class. */}
      <div
        className="absolute left-0 right-0 top-0 z-10 flex items-center gap-2 border-b border-border/60 bg-card/90 px-2 backdrop-blur"
        style={{ height: HEADER_HEIGHT }}
      >
        <span className="truncate font-mono text-xs font-semibold text-foreground">
          {ticker}
        </span>
        <span className="flex-1" />
        <span className="font-tabular text-[11px] tabular-nums text-foreground">
          {lastPrice !== null ? lastPrice.toFixed(2) : "—"}
        </span>
        <span className={`font-tabular text-[11px] tabular-nums ${chgClass}`}>
          {chgPct !== null
            ? `${chgPct > 0 ? "+" : ""}${chgPct.toFixed(2)}%`
            : ""}
        </span>
        <button
          type="button"
          title="Reset view (last 100 bars)"
          onClick={(e) => {
            e.stopPropagation();
            handleResetView();
          }}
          className="ml-1 rounded-sm p-0.5 text-muted-foreground/0 opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:text-muted-foreground group-hover:opacity-100"
        >
          <ResetIcon />
        </button>
        {onCreateAlert !== undefined ? (
          <button
            type="button"
            title="Create alert at last price"
            onClick={(e) => {
              e.stopPropagation();
              onCreateAlert(symbol, suggestedPrice, timeframe);
            }}
            className="ml-0.5 rounded-sm p-0.5 text-muted-foreground/0 opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:text-muted-foreground group-hover:opacity-100"
          >
            <BellIcon />
          </button>
        ) : null}
      </div>
      {/* Chart canvas */}
      <div
        ref={containerRef}
        className="absolute inset-0"
        style={{ paddingTop: HEADER_HEIGHT }}
      />
    </div>
  );
}

// Tiny inline bell icon — keeps the bundle from pulling another lucide
// import just for one button.
function BellIcon(): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

/** Reset / "fit recent" glyph — circular arrow over a small frame. */
function ResetIcon(): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width={12}
      height={12}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <polyline points="3 4 3 9 8 9" />
    </svg>
  );
}

/**
 * Snap the chart's visible window to the most recent
 * `DEFAULT_VISIBLE_BARS`. No-op when the chart isn't mounted yet or
 * there's no data to anchor to.
 */
function applyDefaultZoom(chart: IChartApi | null, barCount: number): void {
  if (chart === null || barCount === 0) return;
  const to = barCount - 1;
  const from = Math.max(0, barCount - DEFAULT_VISIBLE_BARS);
  chart.timeScale().setVisibleLogicalRange({ from, to });
}

// ─── Alert → price-line projection ────────────────────────────────────

interface PriceLineMarker {
  id: string;
  price: number;
  color: string;
  title: string;
}

/**
 * Pluck a price threshold out of an alert's formula. We only render
 * lines for the simple `C/CLOSE/LAST <op> <number>` shape — any more
 * complex expression (RSI, MIN, EMA crossings) doesn't have a single
 * line that meaningfully represents the trigger, so we skip it. The
 * alert still fires; the chart just won't draw a marker for it.
 */
const PRICE_LINE_RE =
  /^\s*(?:C|CLOSE|LAST)\s*([><]=?)\s*(-?\d+(?:\.\d+)?)\s*$/i;

function extractPriceLineMarkers(
  alerts: ReadonlyArray<Alert>,
): PriceLineMarker[] {
  const out: PriceLineMarker[] = [];
  for (const a of alerts) {
    if (a.status !== "active") continue;
    // Drawing alerts have no `formula`; their on-chart visual is the
    // TV drawing itself, not a synthesised mini-chart price line.
    if (a.formula === undefined || a.formula === "") continue;
    const m = PRICE_LINE_RE.exec(a.formula);
    if (m === null) continue;
    const op = m[1]!;
    const price = Number(m[2]);
    if (!Number.isFinite(price)) continue;
    out.push({
      id: a.id,
      price,
      color: op.startsWith(">") ? "#10b981" : "#ef4444",
      title: a.name !== "" ? a.name : `${a.symbol} ${a.formula}`,
    });
  }
  return out;
}

/**
 * Merge a batch of bar updates into the existing array.
 *
 * `bars-update` from the proxy is almost always one of two cases:
 *   - **Tick into the current bar** — `update[0] === last[0]`. Replace
 *     the last entry in place.
 *   - **New bar boundary** — `update[0] > last[0]`. Append.
 *
 * The third (rare) case is a bar in the middle of the array changing —
 * happens after a TV intraday correction. Falls through to a `findIndex`
 * search; O(n) but extremely rare so it's not worth a Map.
 */
function mergeBars(existing: Bar[], updates: ReadonlyArray<Bar>): Bar[] {
  if (updates.length === 0) return existing;
  if (existing.length === 0) return [...updates];
  const out = existing.slice();
  for (const u of updates) {
    const last = out[out.length - 1]!;
    if (u[0] === last[0]) {
      out[out.length - 1] = u;
    } else if (u[0] > last[0]) {
      out.push(u);
    } else {
      const idx = out.findIndex((b) => b[0] === u[0]);
      if (idx !== -1) out[idx] = u;
      else out.push(u); // shouldn't happen for sorted input
    }
  }
  return out;
}
