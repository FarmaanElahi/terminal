/**
 * MiniChartTile — a single candlestick chart tile for one symbol.
 *
 * Uses lightweight-charts for rendering and TvRealtimeTransport for data.
 * Shows a compact header (ticker + last price + % change) and candlestick
 * chart with optional EMA/SMA overlays.
 */
import type React from "react";
import { useEffect, useRef, useCallback, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { TvRealtimeTransport, type TvBar } from "../../../chart/tv-realtime-transport.js";
import {
  computeMA,
  mergeBar,
  type MAConfig,
} from "./moving-averages.js";

const HEADER_HEIGHT = 28;
const DEFAULT_VISIBLE_BARS = 100;
const DEFAULT_BAR_COUNT = 4500;

interface Quote {
  lp?: number;
  chp?: number;
}

export interface MiniChartTileProps {
  symbol: string;
  resolution: string;
  maConfigs?: ReadonlyArray<MAConfig>;
  theme?: "dark" | "light";
  onSelect?: (symbol: string) => void;
}

export function MiniChartTile({
  symbol,
  resolution,
  maConfigs = [],
  theme = "dark",
  onSelect,
}: MiniChartTileProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const maSeriesRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  const barsRef = useRef<TvBar[]>([]);
  const [quote, setQuote] = useState<Quote>({});

  // Reset chart view to last DEFAULT_VISIBLE_BARS
  const handleResetView = useCallback(() => {
    const chart = chartRef.current;
    const len = barsRef.current.length;
    if (!chart || len === 0) return;
    const to = len - 1;
    const from = Math.max(0, len - DEFAULT_VISIBLE_BARS);
    chart.timeScale().setVisibleLogicalRange({ from, to });
  }, []);

  // ── Chart init + data load ────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current) return;
    const isDark = theme === "dark";

    const chart = createChart(containerRef.current, {
      width: 0,
      height: 0,
      autoSize: true,
      layout: {
        background: { color: isDark ? "#0a0a0a" : "#ffffff" },
        textColor: isDark ? "#d1d5db" : "#374151",
        fontSize: 10,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: isDark ? "#1f2937" : "#f3f4f6" },
      },
      crosshair: { mode: 1 },
      rightPriceScale: {
        borderVisible: false,
        textColor: isDark ? "#6b7280" : "#9ca3af",
        scaleMargins: { top: 0.05, bottom: 0.05 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (time: UTCTimestamp) => {
          const d = new Date(time * 1000);
          return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
        },
      },
      handleScroll: true,
      handleScale: true,
    });

    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderUpColor: "#22c55e",
      borderDownColor: "#ef4444",
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
    });
    candleSeriesRef.current = candleSeries;

    const transport = TvRealtimeTransport.getInstance();
    let unmounted = false;

    // Load historical bars
    transport
      .getBars(symbol, resolution, DEFAULT_BAR_COUNT)
      .then((bars) => {
        if (unmounted) return;
        barsRef.current = bars;

        candleSeries.setData(
          bars.map(([t, o, h, l, c]) => ({
            time: t as UTCTimestamp,
            open: o,
            high: h,
            low: l,
            close: c,
          })),
        );

        // Set last known quote
        const last = bars[bars.length - 1];
        if (last) setQuote((q) => ({ ...q, lp: last[4] }));

        // Default zoom to last DEFAULT_VISIBLE_BARS
        const to = bars.length - 1;
        const from = Math.max(0, bars.length - DEFAULT_VISIBLE_BARS);
        chart.timeScale().setVisibleLogicalRange({ from, to });
      })
      .catch((err: unknown) => {
        console.warn(`[MiniChartTile] getBars error for ${symbol}:`, err);
      });

    // Subscribe to realtime bar updates
    const unsub = transport.subscribeBars(symbol, resolution, (bar) => {
      if (unmounted) return;
      barsRef.current = mergeBar(barsRef.current, bar);
      const [t, o, h, l, c] = bar;
      candleSeriesRef.current?.update({
        time: t as UTCTimestamp,
        open: o,
        high: h,
        low: l,
        close: c,
      });
      setQuote((q) => ({ ...q, lp: c }));
    });

    return () => {
      unmounted = true;
      unsub();
      try {
        chart.remove();
      } catch {}
      chartRef.current = null;
      candleSeriesRef.current = null;
      maSeriesRef.current.clear();
    };
  }, [symbol, resolution, theme]);

  // ── MA overlay sync ───────────────────────────────────────────────
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const bars = barsRef.current;
    const map = maSeriesRef.current;
    const enabledIds = new Set(maConfigs.filter((m) => m.enabled).map((m) => m.id));

    // Remove disabled MAs
    for (const [id, series] of map) {
      if (!enabledIds.has(id)) {
        try {
          chart.removeSeries(series);
        } catch {}
        map.delete(id);
      }
    }

    if (bars.length === 0) return;

    // Add / refresh enabled ones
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
  }, [maConfigs, barsRef.current.length]);

  // ── Derived header values ─────────────────────────────────────────
  const colonIdx = symbol.indexOf(":");
  const ticker = colonIdx === -1 ? symbol : symbol.slice(colonIdx + 1);
  const lastPrice = typeof quote.lp === "number" ? quote.lp : null;
  const chgPct = typeof quote.chp === "number" ? quote.chp : null;
  const chgClass =
    chgPct === null
      ? "text-muted-foreground"
      : chgPct > 0
        ? "text-green-500"
        : chgPct < 0
          ? "text-red-500"
          : "text-muted-foreground";

  return (
    <div
      onClick={() => onSelect?.(symbol)}
      className="group relative h-full w-full cursor-pointer overflow-hidden rounded-sm border border-border/60 bg-card hover:border-primary/40"
    >
      {/* Header */}
      <div
        className="absolute left-0 right-0 top-0 z-10 flex items-center gap-1.5 border-b border-border/60 bg-card/90 px-2 backdrop-blur"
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
          title="Reset view"
          onClick={(e) => {
            e.stopPropagation();
            handleResetView();
          }}
          className="ml-1 rounded-sm p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100"
        >
          <ResetIcon />
        </button>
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
